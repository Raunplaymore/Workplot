import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import {
  skillComparisonPermission,
  type SkillComparison,
  type SkillComparisonRequest,
} from '@studio/contracts';
import { buildApp } from '../src/app.js';
import {
  codexCallContext,
  RunnerError,
  type runCodexJson,
} from '../src/codex-runner.js';

vi.mock('../src/design-skills.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/design-skills.js')>()),
  projectStructureCatalog: async () => ({ skills: [], plugins: [] }),
}));

const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const original =
  '---\nname: review\ndescription: Review evidence.\n---\n\n# Original\n';
const endpoint = '/api/project-skill-comparisons';

async function fixture(infer: typeof runCodexJson) {
  const directory = await realpath(
    await mkdtemp(join(tmpdir(), 'workplot-compare-')),
  );
  const root = join(directory, 'project');
  const skill = join(root, '.agents/skills/review');
  const file = join(skill, 'SKILL.md');
  await mkdir(skill, { recursive: true });
  await writeFile(file, original);
  await writeFile(join(root, 'index.html'), 'committed seed');
  const git = (...args: string[]) =>
    execFileSync('git', [
      '-C',
      root,
      '-c',
      'user.name=QA',
      '-c',
      'user.email=qa@example.test',
      ...args,
    ]);
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'comparison fixture');
  await writeFile(join(root, 'index.html'), 'uncommitted content');
  const app = await buildApp(
    join(directory, 'test.sqlite'),
    undefined,
    undefined,
    undefined,
    infer,
  );
  const browser = { host: '127.0.0.1:4310', origin: 'http://127.0.0.1:4310' };
  const session = await app.inject({
    method: 'POST',
    url: '/api/session',
    headers: { ...browser, 'x-studio-client': 'browser' },
  });
  const headers = {
    ...browser,
    cookie: session.cookies.map((c) => c.name + '=' + c.value).join('; '),
  };
  const bound = await app.inject({
    method: 'POST',
    url: '/api/git/targets',
    headers,
    payload: { path: root, service: 'Comparison QA' },
  });
  expect(bound.statusCode, bound.body).toBe(200);
  const { serviceId, checkoutId, sha } = bound.json();
  const folderKey = hash(root);
  const query = new URLSearchParams({ serviceId, checkoutId, folderKey });
  const tree = (
    await app.inject({ url: '/api/project-structure?' + query, headers })
  ).json();
  const id = tree.project.find(
    (item: { name: string }) => item.name === 'review',
  ).id;
  const payload: SkillComparisonRequest = {
    requestId: randomUUID(),
    permission: skillComparisonPermission,
    serviceId,
    checkoutId,
    folderKey,
    id,
    digest: hash(original),
    body: '# Revision',
    files: ['index.html'],
    settings: { model: 'gpt-6.2-sol', effort: 'medium' },
    cases: [
      {
        task: 'Fix a UI issue',
        check: { file: 'index.html', contains: 'fix verified' },
      },
      {
        task: 'Keep working behavior',
        check: { contains: 'regression passes' },
      },
    ],
  };
  return {
    app,
    root,
    file,
    headers,
    payload,
    sha,
    async close() {
      await app.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

it('rejects missing or unsupported permission before creating a comparison', async () => {
  const infer = vi.fn<typeof runCodexJson>();
  const test = await fixture(infer);
  try {
    const { app, headers, payload } = test;
    for (const permission of [undefined, 'workspace-write']) {
      const response = await app.inject({
        method: 'POST',
        url: endpoint,
        headers,
        payload: { ...payload, permission },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: 'skill_comparison_permission' });
    }
    const { serviceId, checkoutId, folderKey, id } = payload;
    const query = new URLSearchParams({ serviceId, checkoutId, folderKey, id });
    const history = await app.inject({ url: endpoint + '?' + query, headers });
    expect(history.json()).toEqual([]);
    expect(infer).not.toHaveBeenCalled();
  } finally {
    await test.close();
  }
});

it('pairs the same pinned files and settings, records real changes, and keeps criteria out of the model prompt', async () => {
  const calls: Array<{
    task: string;
    workspace: string;
    instructions: string;
  }> = [];
  const test = await fixture(
    async (
      prompt,
      _signal,
      _observe,
      _schema,
      _observeItem,
      _calendar,
      _ui,
      _shots,
      workspace,
    ) => {
      const input = JSON.parse(prompt);
      expect(input.check).toBeUndefined();
      expect(prompt).not.toContain('fix verified');
      expect(prompt).not.toContain('regression passes');
      expect(await readFile(join(workspace!, 'index.html'), 'utf8')).toBe(
        'committed seed',
      );
      calls.push({ ...input, workspace: workspace! });
      const context = codexCallContext.getStore();
      expect(context?.settings).toEqual({
        model: 'gpt-6.2-sol',
        effort: 'medium',
      });
      context?.record('gpt-6.2-sol', 'medium');
      context?.check?.({ key: 'test', label: 'test', status: '통과' });
      if (input.task === 'Fix a UI issue')
        await writeFile(
          join(workspace!, 'index.html'),
          input.instructions.includes('# Revision')
            ? 'fix verified'
            : 'fix attempted',
        );
      return {
        report:
          input.task === 'Keep working behavior'
            ? 'regression passes'
            : 'completed',
      };
    },
  );
  try {
    const { app, headers, payload } = test;
    const submitted = await app.inject({
      method: 'POST',
      url: endpoint,
      headers,
      payload,
    });
    expect(submitted.statusCode, submitted.body).toBe(202);
    const initial = submitted.json<SkillComparison>();
    let result = initial;
    await vi.waitFor(async () => {
      result = (
        await app.inject({ url: endpoint + '/' + initial.id, headers })
      ).json<SkillComparison>();
      expect(result.status).toBe('completed');
    });
    expect(result.revision).toBe(test.sha);
    expect(result.permission).toBe(skillComparisonPermission);
    expect(
      result.cases.map((item) => [
        item.original?.criterion,
        item.revision?.criterion,
      ]),
    ).toEqual([
      [false, true],
      [true, true],
    ]);
    expect(result.cases[0]?.revision).toMatchObject({
      observed: { model: 'gpt-6.2-sol', effort: 'medium' },
      checks: [{ label: 'test', status: '통과' }],
      files: [
        { path: 'index.html', before: 'committed seed', after: 'fix verified' },
      ],
    });
    expect(
      calls.map((call) => call.instructions.includes('# Revision')),
    ).toEqual([false, true, true, false]);
    expect(new Set(calls.map(({ workspace }) => workspace)).size).toBe(4);
    expect(await readFile(test.file, 'utf8')).toBe(original);
    expect(await readFile(join(test.root, 'index.html'), 'utf8')).toBe(
      'uncommitted content',
    );
    const { serviceId, checkoutId, folderKey, id } = payload;
    const subject = { serviceId, checkoutId, folderKey, id };
    const adaptation = '/api/project-skill-adaptation';
    const update = {
      ...subject,
      digest: payload.digest,
      action: 'update',
      comparisonId: initial.id,
    };
    const changedDraft = await app.inject({
      method: 'POST',
      url: adaptation,
      headers,
      payload: { ...update, body: '# Different draft' },
    });
    expect(changedDraft.json()).toEqual({ error: 'skill_comparison_changed' });
    const applied = await app.inject({
      method: 'POST',
      url: adaptation,
      headers,
      payload: { ...update, body: payload.body },
    });
    expect(applied.statusCode, applied.body).toBe(200);
    const { backup } = applied.json();
    expect(await readFile(test.file, 'utf8')).toBe(
      original.replace('# Original', '# Revision'),
    );
    const versions = '/api/project-skill-versions';
    const versionUrl =
      versions + '?' + new URLSearchParams({ ...subject, backup });
    const before = (await app.inject({ url: versionUrl, headers })).json();
    expect(before.versions).toContainEqual(
      expect.objectContaining({
        backup,
        comparisonId: initial.id,
      }),
    );
    expect(before.preview.previous).toBe(original);

    const external = original + '\nExternal edit.\n';
    await writeFile(test.file, external);
    const restore = (preview: { digest: string; backupDigest: string }) =>
      app.inject({
        method: 'POST',
        url: versions,
        headers,
        payload: {
          ...subject,
          backup,
          digest: preview.digest,
          backupDigest: preview.backupDigest,
        },
      });
    expect((await restore(before.preview)).json()).toEqual({
      error: 'skill_version_changed',
    });
    expect(await readFile(test.file, 'utf8')).toBe(external);
    const fresh = (await app.inject({ url: versionUrl, headers })).json();
    expect(fresh.preview.current).toBe(external);
    const restored = await restore(fresh.preview);
    expect(restored.statusCode, restored.body).toBe(200);
    expect(await readFile(test.file, 'utf8')).toBe(original);
    expect(
      await readFile(
        join(test.root, '.agents/skills/review', restored.json().backup),
        'utf8',
      ),
    ).toBe(external);
  } finally {
    await test.close();
  }
});

it('deduplicates a running comparison, stops the current run on cancel, and rejects changed sources', async () => {
  let calls = 0;
  let notify!: () => void;
  const entered = new Promise<void>((resolve) => {
    notify = resolve;
  });
  const test = await fixture(async (_prompt, signal) => {
    calls++;
    notify();
    if (!signal.aborted)
      await new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), { once: true }),
      );
    throw new RunnerError('cli');
  });
  try {
    const { app, headers, payload } = test;
    const start = () =>
      app.inject({ method: 'POST', url: endpoint, headers, payload });
    const first = await start();
    expect(first.statusCode, first.body).toBe(202);
    await entered;
    expect((await start()).json().id).toBe(first.json().id);
    const detail = endpoint + '/' + first.json().id;
    expect(
      (await app.inject({ method: 'DELETE', url: detail, headers })).statusCode,
    ).toBe(200);
    await vi.waitFor(async () => {
      expect((await app.inject({ url: detail, headers })).json().status).toBe(
        'cancelled',
      );
    });
    expect(calls).toBe(1);
    const retried = (await start()).json<SkillComparison>();
    expect([retried.id, retried.status]).toEqual([
      first.json().id,
      'cancelled',
    ]);
    expect(calls).toBe(1);
    await writeFile(test.file, original + '\nExternal edit.\n');
    expect((await start()).json()).toEqual({ error: 'skill_changed' });
    const invalid = await app.inject({
      method: 'POST',
      url: endpoint,
      headers,
      payload: { ...payload, files: ['../secret'] },
    });
    expect(invalid.statusCode).toBe(400);
  } finally {
    await test.close();
  }
});

it('stops the pair without reporting a normal cancellation when termination is unconfirmed', async () => {
  let calls = 0;
  const test = await fixture(async () => {
    calls++;
    throw new RunnerError('termination');
  });
  try {
    const { app, headers, payload } = test;
    const started = await app.inject({
      method: 'POST',
      url: endpoint,
      headers,
      payload,
    });
    expect(started.statusCode, started.body).toBe(202);
    await vi.waitFor(async () => {
      const record = (
        await app.inject({ url: endpoint + '/' + started.json().id, headers })
      ).json<SkillComparison>();
      expect(record.status).toBe('failed');
      expect(record.cases[0]?.original?.error).toBe('termination');
      expect(record.cases[0]?.revision).toBeUndefined();
    });
    expect(calls).toBe(1);
  } finally {
    await test.close();
  }
});
