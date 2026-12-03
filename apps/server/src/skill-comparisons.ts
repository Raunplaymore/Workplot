import { createHash, randomUUID } from 'node:crypto';
import {
  lstat,
  mkdir,
  mkdtemp,
  opendir,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import type Database from 'better-sqlite3';
import {
  comparisonFileSchema,
  type SkillComparison,
  type SkillComparisonLeg,
  type SkillComparisonRequest,
  type SkillSubject,
} from '@studio/contracts';
import { z } from 'zod';
import {
  codexCallContext,
  RunnerError,
  type runCodexJson,
} from './codex-runner.js';
import { inspectGit } from './git-target.js';
import { git } from './git-worktree.js';
import type { CommandCheck } from './timeout-history.js';

export const skillHash = (text: string) =>
  createHash('sha256').update(text).digest('hex');
const reportSchema = z.strictObject({
  report: z.string().trim().min(1).max(12000),
});
const byteLimit = 96 * 1024;
const subjectKey = ({ serviceId, checkoutId, folderKey, id }: SkillSubject) =>
  [serviceId, checkoutId, folderKey, id].join(':');

export class SkillComparisonError extends Error {
  constructor(readonly reason = 'skill_comparison_snapshot') {
    super(reason);
  }
}

type Seed = { text: string; executable: boolean };
async function snapshot(cwd: string, checkoutId: string, paths: string[]) {
  const project = await inspectGit(cwd);
  if (!project || project.checkoutId !== checkoutId)
    throw new SkillComparisonError();
  const files = new Map<string, Seed>();
  let bytes = 0;
  for (const path of paths) {
    const name = posix.join(project.subpath, path);
    const tree = await git(
      project.root,
      'ls-tree',
      '-z',
      project.sha,
      '--',
      name,
    );
    const match = /^(100644|100755) blob ([a-f0-9]{40,64})\t/.exec(tree);
    if (!match) throw new SkillComparisonError();
    const object = match[2]!;
    bytes += Number((await git(project.root, 'cat-file', '-s', object)).trim());
    if (!Number.isSafeInteger(bytes) || bytes > byteLimit)
      throw new SkillComparisonError();
    const text = await git(project.root, 'cat-file', 'blob', object);
    if (text.includes('\u0000') || text.includes('\ufffd'))
      throw new SkillComparisonError();
    files.set(path, { text, executable: match[1] === '100755' });
  }
  return { revision: project.sha, root: project.root, files };
}

async function compareFiles(workspace: string, baseline: Map<string, Seed>) {
  const result = new Map<string, string>();
  let entries = 0;
  let bytes = 0;
  async function visit(directory: string, prefix = '') {
    for await (const entry of await opendir(directory)) {
      if (++entries > 200) throw new SkillComparisonError();
      const path = prefix + entry.name;
      if (!comparisonFileSchema.safeParse(path).success) continue;
      const filename = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') await visit(filename, path + '/');
      } else if (entry.isFile()) {
        const info = await lstat(filename);
        if (!info.isFile() || (bytes += info.size) > byteLimit)
          throw new SkillComparisonError();
        const text = await readFile(filename, 'utf8');
        if (text.includes('\u0000') || text.includes('\ufffd'))
          throw new SkillComparisonError();
        result.set(path, text);
      } else {
        throw new SkillComparisonError();
      }
    }
  }
  await visit(workspace);
  const changes = [...new Set([...baseline.keys(), ...result.keys()])]
    .sort()
    .flatMap((path) => {
      const before = baseline.get(path)?.text;
      const after = result.get(path);
      return before === after ? [] : [{ path, before, after }];
    });
  return { changes, result };
}

export function createSkillComparisons(
  db: Database.Database,
  infer: typeof runCodexJson,
) {
  db.exec(`CREATE TABLE IF NOT EXISTS skill_comparisons (
    id TEXT PRIMARY KEY, subject TEXT NOT NULL, request_id TEXT NOT NULL,
    payload_digest TEXT NOT NULL, record TEXT NOT NULL, UNIQUE(subject, request_id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS skill_comparisons_subject ON skill_comparisons(subject);
  CREATE TABLE IF NOT EXISTS skill_revision_evidence (
    subject TEXT NOT NULL, backup TEXT NOT NULL, comparison_id TEXT NOT NULL,
    PRIMARY KEY (subject, backup)
  ) STRICT;
  UPDATE skill_comparisons SET record=json_set(record,'$.status','interrupted')
    WHERE json_extract(record,'$.status')='running';`);
  let closing = false;
  const active = new Map<
    string,
    {
      id: string;
      fingerprint: string;
      controller: AbortController;
      promise: Promise<void>;
    }
  >();
  const create = db.prepare('INSERT INTO skill_comparisons VALUES(?,?,?,?,?)');
  const request = db.prepare(
    'SELECT id, payload_digest AS digest FROM skill_comparisons WHERE subject=? AND request_id=?',
  );
  const write = db.prepare('UPDATE skill_comparisons SET record=? WHERE id=?');
  const lookup = db.prepare('SELECT record FROM skill_comparisons WHERE id=?');
  const history = db.prepare(
    'SELECT record FROM skill_comparisons WHERE subject=? ORDER BY rowid DESC LIMIT 12',
  );
  const scopedComparison = db.prepare(
    'SELECT record FROM skill_comparisons WHERE id=? AND subject=?',
  );
  const link = db.prepare('INSERT INTO skill_revision_evidence VALUES(?,?,?)');
  const links = db.prepare(
    'SELECT backup, comparison_id AS comparisonId FROM skill_revision_evidence WHERE subject=?',
  );
  const save = (record: SkillComparison) =>
    write.run(JSON.stringify(record), record.id);
  function read(id: string) {
    const row = lookup.get(id) as { record: string } | undefined;
    return row ? (JSON.parse(row.record) as SkillComparison) : undefined;
  }

  async function start(
    cwd: string,
    skill: string,
    source: string,
    draft: string,
    input: SkillComparisonRequest,
  ) {
    const key = subjectKey(input);
    const { requestId, ...conditions } = input;
    const payloadDigest = skillHash(JSON.stringify(conditions));
    function repeated() {
      const previous = request.get(key, requestId) as
        { id: string; digest: string } | undefined;
      if (!previous) return;
      if (previous.digest !== payloadDigest)
        throw new SkillComparisonError('skill_comparison_changed');
      return read(previous.id)!;
    }
    const previous = repeated();
    if (previous) return previous;
    const base = await snapshot(cwd, input.checkoutId, input.files);
    if (closing) throw new SkillComparisonError();
    const raced = repeated();
    if (raced) return raced;
    const fingerprint = skillHash(
      JSON.stringify([base.revision, payloadDigest]),
    );
    const existing = active.get(key);
    if (existing) {
      if (existing.fingerprint !== fingerprint)
        throw new SkillComparisonError('skill_comparison_busy');
      return read(existing.id)!;
    }
    const record: SkillComparison = {
      id: randomUUID(),
      skill,
      digest: input.digest,
      draftDigest: skillHash(input.body),
      revision: base.revision,
      files: input.files,
      settings: input.settings,
      cases: input.cases,
      permission: input.permission,
      createdAt: new Date().toISOString(),
      status: 'running',
    };
    const controller = new AbortController();
    const signal = controller.signal;
    create.run(
      record.id,
      key,
      requestId,
      payloadDigest,
      JSON.stringify(record),
    );

    async function trial(
      instructions: string,
      testCase: SkillComparison['cases'][number],
    ): Promise<SkillComparisonLeg> {
      const checks = new Map<string, CommandCheck>();
      let observed: SkillComparisonLeg['observed'];
      let workspace: string | undefined;
      try {
        signal.throwIfAborted();
        workspace = await realpath(
          await mkdtemp(join(tmpdir(), 'workplot-skill-trial-')),
        );
        for (const [path, file] of base.files) {
          const target = join(workspace, path);
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, file.text, {
            flag: 'wx',
            mode: file.executable ? 0o700 : 0o600,
          });
        }
        const output = await codexCallContext.run(
          {
            settings: input.settings,
            skillTrial: { projectRoot: base.root },
            check: (value) => checks.set(value.key, value),
            record: (model, effort) => {
              observed = { model, effort };
            },
          },
          () =>
            infer(
              JSON.stringify({
                task: testCase.task,
                instructions,
                scope:
                  'Execute the task inside the isolated working folder using the supplied skill. Use the same supplied files for project context. Return a concise status and evidence in report. Describe any checks you could not run. Do not contact external services.',
              }),
              signal,
              () => {},
              z.toJSONSchema(reportSchema, { target: 'draft-7' }),
              undefined,
              undefined,
              false,
              [],
              workspace,
            ),
        );
        signal.throwIfAborted();
        const { report } = reportSchema.parse(output);
        const { changes, result } = await compareFiles(workspace, base.files);
        const check = testCase.check;
        return {
          status: 'completed',
          observed,
          report,
          checks: [...checks.values()],
          files: changes,
          criterion: check
            ? (check.file ? (result.get(check.file) ?? '') : report).includes(
                check.contains,
              )
            : undefined,
        };
      } catch (error) {
        return {
          status: 'failed',
          error:
            error instanceof RunnerError
              ? error.reason
              : error instanceof SkillComparisonError
                ? 'result_limit'
                : 'output',
          observed,
          checks: [...checks.values()],
          files: [],
        };
      } finally {
        if (workspace)
          await rm(workspace, { recursive: true, force: true }).catch(() => {});
      }
    }

    const promise = (async () => {
      let terminationUnconfirmed = false;
      try {
        for (const [index, testCase] of record.cases.entries()) {
          const order =
            index % 2
              ? (['revision', 'original'] as const)
              : (['original', 'revision'] as const);
          for (const variant of order) {
            if (signal.aborted) break;
            const result = await trial(
              variant === 'original' ? source : draft,
              testCase,
            );
            testCase[variant] = result;
            save(record);
            if (result.error === 'termination') {
              terminationUnconfirmed = true;
              break;
            }
          }
          if (signal.aborted || terminationUnconfirmed) break;
        }
        record.status = terminationUnconfirmed
          ? 'failed'
          : signal.aborted
            ? 'cancelled'
            : record.cases.every(
                  (testCase) =>
                    testCase.original?.status === 'completed' &&
                    testCase.revision?.status === 'completed',
                )
              ? 'completed'
              : 'failed';
      } finally {
        active.delete(key);
        save(record);
      }
    })();
    active.set(key, { id: record.id, fingerprint, controller, promise });
    void promise.catch(() => {});
    return record;
  }

  return {
    start,
    read,
    list: (subject: SkillSubject) =>
      (history.all(subjectKey(subject)) as { record: string }[]).map(
        ({ record }) => {
          const { id, createdAt, status, revision } = JSON.parse(
            record,
          ) as SkillComparison;
          return { id, createdAt, status, revision };
        },
      ),
    matches(subject: SkillSubject, id: string, digest: string, draft: string) {
      const found = scopedComparison.get(id, subjectKey(subject)) as
        { record: string } | undefined;
      if (!found) return false;
      const record: SkillComparison = JSON.parse(found.record);
      return (
        record.status === 'completed' &&
        record.digest === digest &&
        record.draftDigest === skillHash(draft) &&
        record.cases.every((testCase) => {
          const original = testCase.original?.observed;
          const revision = testCase.revision?.observed;
          return (
            !original ||
            !revision ||
            (original.model === revision.model &&
              original.effort === revision.effort)
          );
        })
      );
    },
    linkVersion(subject: SkillSubject, backup: string, comparisonId: string) {
      link.run(subjectKey(subject), backup, comparisonId);
    },
    versionLinks(subject: SkillSubject) {
      return new Map(
        (
          links.all(subjectKey(subject)) as {
            backup: string;
            comparisonId: string;
          }[]
        ).map(({ backup, comparisonId }) => [backup, comparisonId]),
      );
    },
    cancel(id: string) {
      const job = [...active.values()].find((value) => value.id === id);
      job?.controller.abort();
      return read(id);
    },
    async close() {
      closing = true;
      const pending = [...active.values()];
      for (const job of pending) job.controller.abort();
      await Promise.allSettled(pending.map((job) => job.promise));
    },
  };
}
