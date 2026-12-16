import {
  applyRequestHandoff,
  type PendingRequest,
} from './session-request-handoff.js';
import { openTimeoutHistory } from './timeout-history.js';
import { prepareFailureMonitor } from './failure-monitor.js';
import { openGitQueue } from './git-queue-store.js';
import type { Reference } from './request-files.js';
import { providerFor } from './agents.js';
import { expandWorkflow, InvalidWorkflowLink } from './linked-workflow.js';
import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  masterPlanSchema,
  orderedSteps,
  type RunMaterial,
  type GitTarget,
  runInputSchema,
  runListSchema,
  runSummarySchema,
  storedRunSchema,
  type RunInput,
  type ReviewReceipt,
  type RetryCheckpoint,
  type PausedReview,
  workflowDefinitionSchema,
  workflowListSchema,
  workflowVersionSchema,
  type WorkflowDefinition,
} from '@studio/contracts';

export class StoreConflict extends Error {}
export class HandoffConflict extends StoreConflict {}
export class RetrySlotBusy extends StoreConflict {}
export class StoreNotFound extends Error {}

export function openStudioStore(db: Database.Database) {
  db.pragma('foreign_keys = ON');
  db.transaction(() => {
    db.exec(
      'CREATE TABLE IF NOT EXISTS app_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
    );
    const meta = db
      .prepare("SELECT value FROM app_metadata WHERE key = 'schema_version'")
      .pluck();
    const version = meta.get();
    if (version === '2') return;
    if (version !== undefined && version !== '1')
      throw new Error('지원하지 않는 저장소 버전');
    db.exec(`
      CREATE TABLE workflow_versions (
        id TEXT NOT NULL,
        version INTEGER NOT NULL CHECK (version > 0),
        saved_at TEXT NOT NULL,
        definition TEXT NOT NULL CHECK (json_valid(definition)),
        PRIMARY KEY (id, version)
      ) STRICT;
      CREATE TABLE runs (
        id TEXT PRIMARY KEY,
        workflow_id TEXT NOT NULL,
        workflow_version INTEGER NOT NULL,
        record TEXT NOT NULL CHECK (json_valid(record)),
        FOREIGN KEY (workflow_id, workflow_version) REFERENCES workflow_versions (id, version)
      ) STRICT;
      INSERT INTO app_metadata (key, value) VALUES ('schema_version', '2')
        ON CONFLICT(key) DO UPDATE SET value = excluded.value;
    `);
  }).immediate();

  db.exec(
    'CREATE TABLE IF NOT EXISTS workflow_favorites (workflow_id TEXT PRIMARY KEY) STRICT',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS workflow_locations(id TEXT PRIMARY KEY, location TEXT NOT NULL, restore_to TEXT NOT NULL) STRICT',
  );
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS protect_flow_version BEFORE UPDATE ON workflow_versions
    BEGIN SELECT RAISE(ABORT, 'immutable flow version'); END;
    CREATE TRIGGER IF NOT EXISTS protect_flow_delete BEFORE DELETE ON workflow_versions
    BEGIN SELECT RAISE(ABORT, 'immutable flow version'); END;
    CREATE TRIGGER IF NOT EXISTS protect_flow_replace BEFORE INSERT ON workflow_versions
    WHEN EXISTS(SELECT 1 FROM workflow_versions WHERE id=NEW.id AND version=NEW.version)
    BEGIN SELECT RAISE(ABORT, 'immutable flow version'); END;
    CREATE TRIGGER IF NOT EXISTS protect_run_replace BEFORE INSERT ON runs
    WHEN EXISTS(SELECT 1 FROM runs WHERE id=NEW.id)
    BEGIN SELECT RAISE(ABORT, 'immutable run binding'); END;
    CREATE TRIGGER IF NOT EXISTS protect_run_binding BEFORE UPDATE ON runs
    WHEN NEW.id IS NOT OLD.id OR NEW.workflow_id IS NOT OLD.workflow_id
      OR NEW.workflow_version IS NOT OLD.workflow_version
      OR json_extract(NEW.record,'$.summary.id') IS NOT OLD.id
      OR json_extract(NEW.record,'$.summary.workflowId') IS NOT OLD.workflow_id
      OR json_extract(NEW.record,'$.summary.workflowVersion') IS NOT OLD.workflow_version
    BEGIN SELECT RAISE(ABORT, 'immutable run binding'); END;
  `);
  const locationRow = db.prepare(
    'SELECT location,restore_to FROM workflow_locations WHERE id=?',
  );
  function placement(id: string) {
    return (
      (locationRow.get(id) as
        { location: string; restore_to: string } | undefined) ?? {
        location: 'active',
        restore_to: 'active',
      }
    );
  }
  function allowUse(id: string) {
    if (placement(id).location === 'trash') throw new StoreConflict();
  }
  const library = db.prepare(`
    SELECT w.id, w.version, w.saved_at AS savedAt, json_extract(w.definition,'$.name') AS name,
           w.definition, json_extract(w.definition,'$.projectFolder.service') AS projectName,
           json_extract(w.definition,'$.project') AS project, json_extract(w.definition,'$.tags') AS tags,
           coalesce(json_extract(w.definition,'$.goal'),'') AS goal, coalesce(l.location,'active') AS location, f.workflow_id IS NOT NULL AS favorite
    FROM workflow_versions w JOIN (SELECT id,max(version) AS version FROM workflow_versions GROUP BY id) latest USING (id,version)
    LEFT JOIN workflow_locations l ON l.id=w.id LEFT JOIN workflow_favorites f ON f.workflow_id=w.id ORDER BY w.saved_at DESC
  `);
  const latest = db.prepare(`
    SELECT id, version, saved_at AS savedAt, definition
    FROM workflow_versions WHERE id = ? ORDER BY version DESC LIMIT 1
  `);
  const exact = db.prepare(`
    SELECT id, version, saved_at AS savedAt, definition FROM workflow_versions
    WHERE id = ? AND version = ?
  `);
  function workflow(id: string, version?: number) {
    const row = (
      version === undefined ? latest.get(id) : exact.get(id, version)
    ) as
      | { id: string; version: number; savedAt: string; definition: string }
      | undefined;
    if (!row) throw new StoreNotFound();
    return workflowVersionSchema.parse({
      ...row,
      definition: JSON.parse(row.definition),
    });
  }

  const insertVersion = db.prepare(
    'INSERT INTO workflow_versions VALUES (?, ?, ?, ?)',
  );
  function insertWorkflow(
    id: string,
    version: number,
    definition: WorkflowDefinition,
  ) {
    const record = workflowVersionSchema.parse({
      id,
      version,
      definition,
      savedAt: new Date().toISOString(),
    });
    expandWorkflow(id, record.definition, workflow);
    insertVersion.run(
      id,
      version,
      record.savedAt,
      JSON.stringify(record.definition),
    );
    return record;
  }
  const updateWorkflow = db.transaction(
    (id: string, baseVersion: number, definition: WorkflowDefinition) => {
      allowUse(id);
      const current = workflow(id);
      if (current.version !== baseVersion) throw new StoreConflict();
      return insertWorkflow(id, baseVersion + 1, definition);
    },
  );

  const saveLinkedInstructions = db.transaction(
    (
      id: string,
      baseVersion: number,
      definition: WorkflowDefinition,
      stepId: string,
      childDefinition: WorkflowDefinition,
    ) => {
      const step = definition.steps.find((s) => s.id === stepId);
      if (
        step?.kind !== 'task' ||
        !step.workflowRef ||
        step.workflowRef.id === id
      )
        throw new StoreConflict();
      const child = updateWorkflow(
        step.workflowRef.id,
        step.workflowRef.version,
        childDefinition,
      );
      return updateWorkflow(id, baseVersion, {
        ...definition,
        steps: definition.steps.map((s) =>
          s.id === stepId
            ? {
                ...step,
                workflowRef: { id: child.id, version: child.version },
              }
            : s,
        ),
      });
    },
  ).immediate;

  prepareFailureMonitor(db);
  const list = db.prepare(`
    SELECT w.id, w.version, w.saved_at AS savedAt, json_extract(w.definition, '$.name') AS name
    FROM workflow_versions w JOIN (
      SELECT id, max(version) AS version FROM workflow_versions GROUP BY id
    ) latest USING (id, version)
    WHERE NOT EXISTS(SELECT 1 FROM workflow_locations l WHERE l.id=w.id AND l.location!='active') ORDER BY w.saved_at DESC, w.id
  `);
  const listRuns = db.prepare(`
    SELECT r.id, r.workflow_id AS workflowId, r.workflow_version AS workflowVersion,
      coalesce(nullif(json_extract(r.record,'$.material.name'),''),json_extract(w.definition, '$.name')) AS name,
      json_extract(w.definition, '$.name') AS flowName,
      json_extract(r.record, '$.retry.stepId') AS retryStep,
      CASE WHEN json_extract(r.record,'$.summary.status')='failed' THEN json_extract(r.record,'$.retry.failureNote') END AS failureNote,
      coalesce(json_extract(r.record,'$.summary.requestFiles.gitTarget.service'),json_extract(w.definition,'$.projectFolder.service'),json_extract(w.definition,'$.project')) AS projectName,
      coalesce(json_extract(r.record,'$.summary.requestFiles.gitTarget.branch'),json_extract(w.definition,'$.projectFolder.branch')) AS projectBranch,
      json_extract(r.record, '$.summary.recordedAt') AS recordedAt,
      json_extract(r.record, '$.summary.status') AS status,
      json_extract(r.record,'$.retry.quotaRetryAt') AS quotaRetryAt,
      CASE WHEN json_extract(r.record,'$.summary.isolatedGit') THEN json_extract(r.record,'$.summary.developmentTaskId') END AS isolatedTask,
      json_extract(r.record,'$.summary.master.runId') AS masterRunId,
      json_extract(r.record,'$.summary.requestFiles.handoff.runId') AS handoffRunId,
      json_extract(r.record,'$.summary.previousSessionId') AS previousSessionId,
      (json_array_length(r.record,'$.results') > 1 OR json_type(r.record,'$.summary.origin') IS NOT NULL) AS comparable
    FROM runs r JOIN workflow_versions w ON w.id = r.workflow_id AND w.version = r.workflow_version
    ORDER BY recordedAt DESC, r.rowid DESC
  `);
  const stepIds = new Map<string, { id: string; title: string }[]>();
  const runVersions = db.prepare(`
    WITH selected AS (
      SELECT w.id, w.version, w.definition FROM json_each(?) k
      JOIN workflow_versions w ON w.id=json_extract(k.value,'$[0]') AND w.version=json_extract(k.value,'$[1]')
    )
    SELECT * FROM selected UNION ALL
    SELECT w.id, w.version, w.definition FROM selected s, json_each(s.definition,'$.steps') step
    JOIN workflow_versions w ON w.id=json_extract(step.value,'$.workflowRef.id')
      AND w.version=json_extract(step.value,'$.workflowRef.version')
  `);
  function runRows(currentStep?: (id: string) => string | null | undefined) {
    const rows = listRuns.all() as {
      id: string;
      workflowId: string;
      workflowVersion: number;
      status: string;
      retryStep: string | null;
      failureNote: string | null;
    }[];
    const missing = new Map<string, [string, number]>();
    for (const row of rows) {
      const key = row.workflowId + '/' + row.workflowVersion;
      if (!stepIds.has(key))
        missing.set(key, [row.workflowId, row.workflowVersion]);
    }
    if (missing.size) {
      const records = runVersions.all(
        JSON.stringify([...missing.values()]),
      ) as {
        id: string;
        version: number;
        definition: string;
      }[];
      const versions = new Map<string, WorkflowDefinition>();
      for (const { id, version, definition } of records) {
        const key = id + '/' + version;
        if (versions.has(key)) continue;
        const parsed = workflowDefinitionSchema.safeParse(
          JSON.parse(definition),
        );
        if (parsed.success) versions.set(key, parsed.data);
      }
      for (const [key, [id]] of missing) {
        const definition = versions.get(key);
        if (!definition) continue;
        try {
          const expanded = expandWorkflow(id, definition, (id, version) => {
            const child = versions.get(id + '/' + version);
            if (!child) throw new InvalidWorkflowLink();
            return { definition: child };
          });
          stepIds.set(
            key,
            orderedSteps(expanded).map(({ id, title }) => ({ id, title })),
          );
        } catch (error) {
          if (!(error instanceof InvalidWorkflowLink)) throw error;
        }
      }
    }
    return runListSchema.parse(
      rows.map(({ retryStep, failureNote, ...row }) => {
        const steps = stepIds.get(row.workflowId + '/' + row.workflowVersion);
        if (!steps || row.status === 'unknown') return row;
        const step =
          currentStep?.(row.id) ?? (row.status === 'failed' ? retryStep : null);
        const completed =
          row.status === 'completed'
            ? steps.length
            : step
              ? steps.findIndex((s) => s.id === step)
              : -1;
        return {
          ...row,
          ...(row.status === 'failed' && {
            failureStep: steps[completed]?.title,
            failureHint: failureNote?.includes('응답 제한 시간')
              ? '응답 시간 초과'
              : failureNote?.includes('설치와 로그인')
                ? '설치·로그인 확인 필요'
                : failureNote?.includes('작업 폴더 내용이 변경')
                  ? '작업 폴더 변경됨'
                  : failureNote?.includes('검증을 통과하지')
                    ? '검증 미통과'
                    : undefined,
          }),
          ...(completed >= 0 && {
            progress: { total: steps.length, completed },
          }),
        };
      }),
    );
  }
  db.exec(`CREATE TABLE IF NOT EXISTS session_requests (
    id TEXT PRIMARY KEY, run TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    text TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS session_requests_by_run ON session_requests(run);`);
  function requestsFor(id: string) {
    return db
      .prepare('SELECT text FROM session_requests WHERE run=? ORDER BY rowid')
      .pluck()
      .all(id) as string[];
  }
  db.exec(`CREATE TABLE IF NOT EXISTS incoming_request_ledgers (
    run TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE, ledger TEXT NOT NULL
  ) STRICT;`);
  const readLedger = db
    .prepare('SELECT ledger FROM incoming_request_ledgers WHERE run=?')
    .pluck();
  const readNotes = db.prepare(
    'SELECT id,text FROM session_requests WHERE run=? ORDER BY rowid',
  );
  function outgoingRequests(id: string): PendingRequest[] {
    return (readNotes.all(id) as { id: string; text: string }[]).map(
      (note) => ({
        ...note,
        evidence: '',
        remaining: '',
      }),
    );
  }
  function pendingRequests(id: string): PendingRequest[] {
    const history: PendingRequest[][] = [];
    const seen = new Set<string>();
    for (let current = id; !seen.has(current);) {
      seen.add(current);
      const snapshot = readLedger.get(current);
      if (typeof snapshot === 'string') {
        history.push(JSON.parse(snapshot) as PendingRequest[]);
        break;
      }
      const previous = run(current).summary.previousSessionId;
      if (!previous) break;
      history.push(outgoingRequests(previous));
      current = previous;
    }
    return history.reverse().flat();
  }
  function requestView(id: string) {
    const round = db
      .prepare(
        `WITH RECURSIVE chain(id) AS (
      SELECT ? UNION SELECT json_extract(record,'$.summary.previousSessionId')
      FROM runs JOIN chain ON runs.id=chain.id WHERE json_extract(record,'$.summary.previousSessionId') IS NOT NULL
    ) SELECT count(*) FROM chain`,
      )
      .pluck()
      .get(id) as number;
    return {
      runId: id,
      round,
      incoming: pendingRequests(id).map((note) => note.text),
      outgoing: requestsFor(id),
    };
  }
  const insertRun = db.prepare('INSERT INTO runs VALUES (?, ?, ?, ?)');
  const readRun = db.prepare('SELECT record FROM runs WHERE id = ?').pluck();
  const updateRun = db.prepare('UPDATE runs SET record = ? WHERE id = ?');
  function run(id: string) {
    const raw = readRun.get(id);
    if (typeof raw !== 'string') throw new StoreNotFound();
    const record = storedRunSchema.parse(JSON.parse(raw));
    const directory = `runs/${record.summary.id}`;
    return {
      ...record,
      logRef: `${directory}/events.jsonl`,
      resultRefs: record.results.map((name) => `${directory}/${name}`),
    };
  }

  function recordRun(input: RunInput, id: string = randomUUID()) {
    const { sessionId, process, results, material, ...summaryFields } =
      runInputSchema.parse(input);
    if (!summaryFields.previousSessionId) allowUse(summaryFields.workflowId);
    const flow = workflow(
      summaryFields.workflowId,
      summaryFields.workflowVersion,
    ).definition;
    const summary = runSummarySchema.parse({
      ...summaryFields,
      id,
      provider: providerFor(
        flow.steps.some((s) => s.kind === 'task' && s.workflowRef)
          ? expandWorkflow(summaryFields.workflowId, flow, workflow)
          : flow,
      ),
      recordedAt: new Date().toISOString(),
    });
    insertRun.run(
      summary.id,
      summary.workflowId,
      summary.workflowVersion,
      JSON.stringify({ summary, sessionId, process, results, material }),
    );
    return summary;
  }

  db.exec(`CREATE TABLE IF NOT EXISTS master_runs (
    id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, children TEXT NOT NULL CHECK(json_valid(children))
  ) STRICT`);
  db.exec(`CREATE TABLE IF NOT EXISTS master_ui_sources (
    id TEXT PRIMARY KEY REFERENCES master_runs(id), baseline TEXT NOT NULL, report TEXT
  ) STRICT`);
  db.exec(`CREATE TABLE IF NOT EXISTS master_ui_steps (
    run_id TEXT NOT NULL REFERENCES runs(id), step TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(run_id,step)
  ) STRICT`);
  db.exec(
    'CREATE TABLE IF NOT EXISTS master_stops (id TEXT PRIMARY KEY REFERENCES master_runs(id)) STRICT',
  );
  function masterRun(id: string) {
    const row = db
      .prepare('SELECT plan_id,children FROM master_runs WHERE id=?')
      .get(id) as { plan_id: string; children: string } | undefined;
    return (
      row && {
        id,
        planId: row.plan_id,
        children: JSON.parse(row.children) as {
          taskId: string;
          runId: string;
        }[],
      }
    );
  }
  function masterPlan(id: string) {
    const row = db
      .prepare('SELECT definition FROM master_plans WHERE id=?')
      .get(id) as { definition: string } | undefined;
    if (!row) throw new StoreNotFound();
    return masterPlanSchema.parse(JSON.parse(row.definition));
  }
  db.exec(
    'CREATE TABLE IF NOT EXISTS request_snapshots(id TEXT PRIMARY KEY, data TEXT NOT NULL)',
  );
  db.exec(`CREATE TABLE IF NOT EXISTS development_services(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS git_bindings(service_id TEXT NOT NULL REFERENCES development_services(id),checkout_id TEXT NOT NULL,path TEXT NOT NULL,repo_id TEXT NOT NULL, PRIMARY KEY(service_id,checkout_id,path));
    CREATE TABLE IF NOT EXISTS development_worktrees(task TEXT PRIMARY KEY,directory TEXT NOT NULL,path TEXT NOT NULL,branch TEXT NOT NULL,base TEXT NOT NULL,head TEXT NOT NULL,dirty_hash TEXT,pending TEXT,ready INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS run_model_calls(id INTEGER PRIMARY KEY, run TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, step TEXT NOT NULL, model TEXT NOT NULL, effort TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS run_model_calls_run ON run_model_calls(run);
    CREATE TABLE IF NOT EXISTS development_calls(id INTEGER PRIMARY KEY,run TEXT NOT NULL REFERENCES runs(id),step TEXT NOT NULL,pid INTEGER NOT NULL,session TEXT,observedAt TEXT NOT NULL);`);
  if (
    !db
      .prepare(
        "SELECT 1 FROM pragma_table_info('run_model_calls') WHERE name='usage'",
      )
      .get()
  )
    db.exec('ALTER TABLE run_model_calls ADD COLUMN usage TEXT');
  const gitQueue = openGitQueue(db);
  function bindings() {
    return db
      .prepare(
        'SELECT s.name AS service,s.id AS serviceId,b.checkout_id AS checkoutId,b.repo_id AS repositoryId,b.path FROM development_services s JOIN git_bindings b ON b.service_id=s.id ORDER BY s.name,b.path',
      )
      .all() as Pick<
      GitTarget,
      'service' | 'serviceId' | 'checkoutId' | 'repositoryId' | 'path'
    >[];
  }
  db.exec(
    'CREATE TABLE IF NOT EXISTS qa_port_checks(run TEXT PRIMARY KEY REFERENCES runs(id), evidence TEXT NOT NULL, token TEXT NOT NULL, passed INTEGER NOT NULL, reason TEXT NOT NULL)',
  );
  db.exec(`CREATE TABLE IF NOT EXISTS review_edits (
    run TEXT NOT NULL REFERENCES runs(id), gate TEXT PRIMARY KEY, file TEXT NOT NULL,
    expected TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL
  ); CREATE INDEX IF NOT EXISTS review_edits_file ON review_edits(run,file);`);
  function worktree(task: string) {
    return db
      .prepare(
        'SELECT directory,path,branch,base,head,dirty_hash AS dirtyHash,pending,ready FROM development_worktrees WHERE task=?',
      )
      .get(task) as
      | {
          directory: string;
          path: string;
          branch: string;
          base: string;
          head: string;
          dirtyHash: string | null;
          pending: string | null;
          ready: number;
        }
      | undefined;
  }
  function handoffTree(summary: ReturnType<typeof run>['summary']) {
    if (!summary.isolatedGit) return;
    const tree =
      summary.developmentTaskId && worktree(summary.developmentTaskId);
    if (!tree || !tree.ready || tree.pending || tree.dirtyHash)
      throw new HandoffConflict(
        '미커밋 변경 또는 미완료 체크포인트가 있어 다음 회차를 시작할 수 없습니다.',
      );
    return tree;
  }
  return {
    timeouts: openTimeoutHistory(db),
    bindings,
    portResult(run: string, evidence: string) {
      return db
        .prepare(
          'SELECT token,passed,reason FROM qa_port_checks WHERE run=? AND evidence=?',
        )
        .get(run, evidence) as
        { token: string; passed: number; reason: string } | undefined;
    },
    savePortResult(
      run: string,
      evidence: string,
      token: string,
      passed: boolean,
      reason: string,
    ) {
      db.prepare('INSERT OR REPLACE INTO qa_port_checks VALUES(?,?,?,?,?)').run(
        run,
        evidence,
        token,
        Number(passed),
        reason,
      );
    },
    ruleOrigin(id: string) {
      const current = run(id);
      const { workflowId, workflowVersion, origin } = current.summary;
      if (workflowVersion < 2 || !current.results.length || origin) return;
      const priorId = db
        .prepare(
          `SELECT id FROM runs WHERE workflow_id=? AND workflow_version=?
        AND json_extract(record,'$.summary.lastReview.savedWorkflowVersion')=? LIMIT 1`,
        )
        .pluck()
        .get(workflowId, workflowVersion - 1, workflowVersion);
      if (typeof priorId !== 'string') return;
      const prior = run(priorId);
      const oldFlow = workflow(workflowId, workflowVersion - 1).definition;
      const newFlow = workflow(workflowId, workflowVersion).definition;
      for (const next of newFlow.steps) {
        if (next.kind !== 'task' || next.workflowRef) continue;
        const file = next.id + '.md';
        if (!prior.results.includes(file) || !current.results.includes(file))
          continue;
        const old = oldFlow.steps.find((s) => s.id === next.id);
        if (
          old?.kind !== 'task' ||
          !next.instructions.startsWith(old.instructions + '\n\n')
        )
          continue;
        return {
          runId: priorId,
          version: workflowVersion - 1,
          file,
          rule: next.instructions.slice(old.instructions.length + 2),
          sameMaterial:
            (prior.material?.source ?? oldFlow.input ?? '') ===
            (current.material?.source ?? newFlow.input ?? ''),
        };
      }
    },
    priorEditedRuns(id: string, file: string) {
      const { workflowId, workflowVersion } = run(id).summary;
      const current = workflow(workflowId);
      if (
        placement(workflowId).location !== 'active' ||
        current.version !== workflowVersion ||
        !current.definition.steps.some(
          (step) =>
            step.kind === 'task' &&
            !step.workflowRef &&
            step.id + '.md' === file,
        )
      )
        return [];
      return db
        .prepare(
          `SELECT r.id FROM runs r JOIN review_edits e ON r.id=e.run
           WHERE r.workflow_id=? AND r.workflow_version=? AND e.file=? AND r.id<>?
           AND json_extract(r.record,'$.summary.status')='completed'
           AND json_extract(r.record,'$.summary.origin') IS NULL
           GROUP BY r.id ORDER BY MAX(e.rowid) DESC LIMIT 12`,
        )
        .pluck()
        .all(workflowId, workflowVersion, file, id) as string[];
    },
    editedFiles(id: string) {
      return db
        .prepare('SELECT DISTINCT file FROM review_edits WHERE run=?')
        .pluck()
        .all(id) as string[];
    },
    reviewEdits(id: string, file: string) {
      return db
        .prepare(
          'SELECT expected,text,at FROM review_edits WHERE run=? AND file=? ORDER BY rowid',
        )
        .all(id, file) as { expected: string; text: string; at: string }[];
    },
    gitQueue,
    worktree,
    handoffTree,
    planWorktree(
      task: string,
      v: { directory: string; path: string; branch: string; base: string },
    ) {
      db.prepare(
        'INSERT OR IGNORE INTO development_worktrees(task,directory,path,branch,base,head) VALUES(?,?,?,?,?,?)',
      ).run(task, v.directory, v.path, v.branch, v.base, v.base);
    },
    saveWorktreeChanges(task: string, digest: string | null) {
      db.prepare(
        'UPDATE development_worktrees SET dirty_hash=? WHERE task=?',
      ).run(digest, task);
    },
    prepareCheckpoint(task: string, head: string, next: string) {
      if (
        !db
          .prepare(
            'UPDATE development_worktrees SET pending=? WHERE task=? AND head=? AND pending IS NULL',
          )
          .run(next, task, head).changes
      )
        throw new StoreConflict();
    },
    finishWorktree(task: string, head: string) {
      db.prepare(
        'UPDATE development_worktrees SET head=?,dirty_hash=NULL,pending=NULL,ready=1 WHERE task=?',
      ).run(head, task);
    },
    bind: db.transaction(
      (service: string, location: Omit<GitTarget, 'service' | 'serviceId'>) => {
        db.prepare(
          'INSERT INTO development_services VALUES(?,?) ON CONFLICT(name) DO NOTHING',
        ).run(randomUUID(), service);
        const serviceId = db
          .prepare('SELECT id FROM development_services WHERE name=?')
          .pluck()
          .get(service) as string;
        db.prepare(
          'INSERT INTO git_bindings VALUES(?,?,?,?) ON CONFLICT(service_id,checkout_id,path) DO UPDATE SET repo_id=excluded.repo_id',
        ).run(
          serviceId,
          location.checkoutId,
          location.path,
          location.repositoryId,
        );
        return { service, serviceId, ...location };
      },
    ).immediate,
    recordModel(
      run: string,
      step: string,
      model: string,
      effort: string,
      usage?: import('@studio/contracts').CallUsage,
    ) {
      db.prepare(
        'INSERT INTO run_model_calls(run,step,model,effort,usage) VALUES(?,?,?,?,?)',
      ).run(run, step, model, effort, usage ? JSON.stringify(usage) : null);
    },
    modelCalls(run: string) {
      return db
        .prepare(
          'SELECT step,model,effort,usage FROM run_model_calls WHERE run=? ORDER BY id',
        )
        .all(run)
        .map((row) => {
          const { usage, ...call } = row as { usage: string | null };
          return usage ? { ...call, usage: JSON.parse(usage) } : call;
        });
    },
    startCall(run: string, step: string, pid: number) {
      return Number(
        db
          .prepare(
            'INSERT INTO development_calls(run,step,pid,observedAt) VALUES(?,?,?,?)',
          )
          .run(run, step, pid, new Date().toISOString()).lastInsertRowid,
      );
    },
    identifyCall(id: number, session: string) {
      db.prepare('UPDATE development_calls SET session=? WHERE id=?').run(
        session,
        id,
      );
    },
    calls(run: string) {
      return db
        .prepare(
          'SELECT step,pid,session,observedAt FROM development_calls WHERE run=? ORDER BY id',
        )
        .all(run);
    },
    recordWithSnapshot: db.transaction(
      (
        input: RunInput,
        id: string,
        data: { workspace?: string; refs: Reference[] },
      ) => {
        const summary = recordRun(input, id);
        db.prepare('INSERT INTO request_snapshots VALUES(?,?)').run(
          id,
          JSON.stringify(data),
        );
        return summary;
      },
    ).immediate,
    requestWorkspace(id: string) {
      const workspace = db
        .prepare(
          "SELECT json_extract(data, '$.workspace') FROM request_snapshots WHERE id=?",
        )
        .pluck()
        .get(id);
      return typeof workspace === 'string' ? workspace : undefined;
    },
    requestSnapshot(id: string) {
      const raw = db
        .prepare('SELECT data FROM request_snapshots WHERE id=?')
        .pluck()
        .get(id);
      if (typeof raw !== 'string') throw new StoreNotFound();
      return JSON.parse(raw) as { workspace?: string; refs: Reference[] };
    },
    workflow,
    masterRun,
    masterPlan,
    masterStopped: (id: string) =>
      Boolean(db.prepare('SELECT 1 FROM master_stops WHERE id=?').get(id)),
    closeMaster: (id: string) =>
      db
        .prepare(
          'INSERT INTO master_stops(id) VALUES(?) ON CONFLICT DO NOTHING',
        )
        .run(id),
    recordUiDigest(runId: string, step: string, digest: string) {
      db.prepare(
        'INSERT INTO master_ui_steps VALUES(?,?,?) ON CONFLICT(run_id,step) DO NOTHING',
      ).run(runId, step, digest);
      if (this.uiDigest(runId, step) !== digest) throw new StoreConflict();
    },
    uiDigest(runId: string, step: string) {
      return db
        .prepare('SELECT digest FROM master_ui_steps WHERE run_id=? AND step=?')
        .pluck()
        .get(runId, step);
    },
    unreportedUiMasters: () =>
      db
        .prepare(
          `SELECT s.id FROM master_ui_sources s JOIN master_runs m ON s.id=m.id
      WHERE s.report IS NULL AND NOT EXISTS (SELECT 1 FROM master_stops WHERE id=m.id) AND NOT EXISTS (
        SELECT 1 FROM json_each(m.children) c LEFT JOIN runs r ON r.id=json_extract(c.value,'$.runId')
        WHERE json_extract(r.record,'$.summary.status') IS NOT 'completed'
      )`,
        )
        .pluck()
        .all() as string[],
    hasMasterSources: (id: string) =>
      Boolean(db.prepare('SELECT 1 FROM master_ui_sources WHERE id=?').get(id)),
    masterSources(id: string) {
      const row = db
        .prepare('SELECT baseline FROM master_ui_sources WHERE id=?')
        .pluck()
        .get(id) as string | undefined;
      return row ? (JSON.parse(row) as Record<string, string>) : undefined;
    },
    integrationReport(id: string) {
      const row = db
        .prepare('SELECT report FROM master_ui_sources WHERE id=?')
        .pluck()
        .get(id) as string | null | undefined;
      return row
        ? (JSON.parse(row) as {
            status: string;
            branch?: string;
            verifiedStage?: string;
            directory?: string;
            reason?: string;
            files?: string[];
          })
        : null;
    },
    saveIntegration(
      id: string,
      report: {
        status: string;
        directory?: string;
        reason?: string;
        files?: string[];
      },
    ) {
      db.prepare('UPDATE master_ui_sources SET report=? WHERE id=?').run(
        JSON.stringify(report),
        id,
      );
    },
    recordMasterRun: db.transaction(
      (
        id: string,
        planId: string,
        versions: string[],
        branches: {
          taskId: string;
          workflowId: string;
          version: number;
          material?: RunMaterial;
        }[],
        baseline?: Record<string, string>,
        gitTarget?: GitTarget,
      ) => {
        const children = branches.map((b, index) => {
          const childId = randomUUID();
          const summary = recordRun(
            {
              ...(gitTarget && {
                developmentTaskId: childId,
                isolatedGit: true,
                requestFiles: {
                  references: [],
                  workspace: gitTarget.path,
                  gitTarget,
                },
              }),
              master: { runId: id, planId, taskId: b.taskId },
              workflowId: b.workflowId,
              workflowVersion: b.version,
              cliVersion: versions[index]!,
              status: 'queued',
              material: b.material,
              sessionId: null,
              process: null,
              results: [],
            },
            childId,
          );
          return { taskId: b.taskId, runId: summary.id };
        });
        db.prepare('INSERT INTO master_runs VALUES(?,?,?)').run(
          id,
          planId,
          JSON.stringify(children),
        );
        if (gitTarget) gitQueue.register(id);
        if (baseline)
          db.prepare(
            'INSERT INTO master_ui_sources(id,baseline) VALUES(?,?)',
          ).run(id, JSON.stringify(baseline));
        return { id, planId, children };
      },
    ).immediate,
    executionDefinition: (id: string, version: number) =>
      expandWorkflow(id, workflow(id, version).definition, workflow),
    allowUse,
    move: db.transaction(
      (
        id: string,
        from: string,
        action: 'archive' | 'trash' | 'restore',
        pause: () => void,
      ) => {
        workflow(id);
        const old = placement(id);
        if (
          from !== old.location ||
          (action === 'archive' && from !== 'active') ||
          (action === 'trash' && from === 'trash') ||
          (action === 'restore' && from === 'active')
        )
          throw new StoreConflict();
        const next =
          action === 'archive'
            ? 'archived'
            : action === 'trash'
              ? 'trash'
              : from === 'trash'
                ? old.restore_to
                : 'active';
        if (next === 'trash') pause();
        db.prepare(
          'INSERT OR REPLACE INTO workflow_locations VALUES (?,?,?)',
        ).run(id, next, next === 'trash' ? from : 'active');
        return next;
      },
    ).immediate,
    listLibrary: () =>
      library.all().map((row) => {
        const { definition, project, tags, favorite, ...entry } = row as Record<
          string,
          unknown
        >;
        return {
          ...entry,
          structure: orderedSteps(JSON.parse(definition as string)).map(
            (step) =>
              step.kind === 'review'
                ? step.startNextSession
                  ? 'session'
                  : 'review'
                : step.workflowRef
                  ? 'linked'
                  : step.questionSet?.length
                    ? 'question'
                    : 'task',
          ),
          ...(typeof project === 'string' && { project }),
          ...(typeof tags === 'string' && { tags: JSON.parse(tags) }),
          favorite: Boolean(favorite),
        };
      }),
    favorite(id: string, on: boolean) {
      workflow(id);
      db.prepare(
        on
          ? 'INSERT OR IGNORE INTO workflow_favorites VALUES (?)'
          : 'DELETE FROM workflow_favorites WHERE workflow_id=?',
      ).run(id);
    },
    repairForFailure(source: string, failure: string, step: string) {
      return db
        .prepare(
          'SELECT repair FROM failure_monitor WHERE source=? AND failure=? AND step=?',
        )
        .pluck()
        .get(source, failure, step) as string | undefined;
    },
    recoveryReport(id: string) {
      return db
        .prepare(
          'SELECT source,repair,state FROM failure_monitor WHERE source=? OR repair=? ORDER BY rowid DESC LIMIT 1',
        )
        .get(id, id) as
        { source: string; repair: string; state: string } | undefined;
    },
    listRuns: runRows,
    listWorkflows: () => workflowListSchema.parse(list.all()),
    createWorkflow: (definition: WorkflowDefinition) =>
      insertWorkflow(randomUUID(), 1, definition),
    createWorkflowOnce: db.transaction(
      (id: string, definition: WorkflowDefinition) => {
        if (!exact.get(id, 1)) return insertWorkflow(id, 1, definition);
        const first = workflow(id, 1);
        if (JSON.stringify(first.definition) !== JSON.stringify(definition))
          throw new StoreConflict();
        return first;
      },
    ).immediate,
    saveLinkedInstructions,
    updateWorkflow: (
      id: string,
      baseVersion: number,
      definition: WorkflowDefinition,
    ) => updateWorkflow.immediate(id, baseVersion, definition),
    recordRun,
    pendingRequests,
    requestView,
    addSessionRequest: db.transaction(
      (id: string, note: { id: string; text: string }) => {
        let current = run(id).summary;
        const existing = db
          .prepare('SELECT run,text FROM session_requests WHERE id=?')
          .get(note.id) as { run: string; text: string } | undefined;
        while (true) {
          if (existing?.run === current.id && existing.text === note.text)
            return requestView(current.id);
          if (!current.nextSessionId) break;
          current = run(current.nextSessionId).summary;
        }
        if (
          existing ||
          !['queued', 'waiting', 'running'].includes(current.status) ||
          current.master ||
          !workflow(
            current.workflowId,
            current.workflowVersion,
          ).definition.steps.some(
            (s) => s.kind === 'review' && s.startNextSession,
          )
        )
          throw new StoreConflict();
        db.prepare(
          'INSERT INTO session_requests(id,run,text) VALUES (?,?,?)',
        ).run(note.id, current.id, note.text);
        return requestView(current.id);
      },
    ).immediate,
    sessionMission(id: string) {
      let first = run(id);
      const seen = new Set<string>([id]);
      while (first.summary.previousSessionId) {
        const parentId = first.summary.previousSessionId;
        if (seen.has(parentId)) throw new StoreConflict();
        seen.add(parentId);
        const parent = run(parentId);
        if (
          parent.summary.nextSessionId !== first.summary.id ||
          parent.summary.workflowId !== first.summary.workflowId ||
          parent.summary.workflowVersion !== first.summary.workflowVersion
        )
          throw new StoreConflict();
        first = parent;
      }
      if (first.summary.taskRequest) return first.summary.taskRequest;
      if (first.material?.source.trim()) return first.material.source;
      const { definition } = workflow(
        first.summary.workflowId,
        first.summary.workflowVersion,
      );
      return definition.input?.trim() || definition.goal || '';
    },
    recordNextSession: db.transaction(
      (
        parentId: string,
        source: string,
        finish: (childId: string) => void,
        newTask = false,
        parentStatus: 'waiting' | 'completed' = 'waiting',
        approvedHandoff = source,
      ) => {
        const parent = run(parentId);
        if (
          parent.summary.status !== parentStatus ||
          parent.summary.nextSessionId
        )
          throw new StoreConflict();
        const { workflowId, workflowVersion, cliVersion } = parent.summary;
        const tree = handoffTree(parent.summary);
        const child = recordRun({
          sessionGit: tree
            ? {
                sourceRun: parentId,
                head: tree.head,
                base: newTask ? tree.head : tree.base,
              }
            : undefined,
          workflowId,
          workflowVersion,
          cliVersion,
          previousSessionId: parentId,
          isolatedGit: parent.summary.isolatedGit,
          developmentTaskId: parent.summary.developmentTaskId
            ? newTask
              ? randomUUID()
              : parent.summary.developmentTaskId
            : undefined,
          modelSettings: parent.summary.modelSettings,
          taskRequest: parent.summary.taskRequest,
          snapshotId: parent.summary.snapshotId,
          requestFiles: parent.summary.requestFiles,
          status: 'queued',
          material: { name: '', source },
          sessionId: null,
          process: null,
          results: [],
        });
        db.prepare(
          "UPDATE runs SET record=json_set(record,'$.summary.nextSessionId',?) WHERE id=?",
        ).run(child.id, parentId);
        const pending = applyRequestHandoff(
          pendingRequests(parentId),
          approvedHandoff,
        );
        db.prepare(
          'INSERT INTO incoming_request_ledgers(run,ledger) VALUES (?,?)',
        ).run(
          child.id,
          JSON.stringify([...pending, ...outgoingRequests(parentId)]),
        );
        finish(child.id);
        return child;
      },
    ).immediate,
    recordRerun: db.transaction(
      (
        input: RunInput,
        baseVersion: number,
        definition: WorkflowDefinition,
      ) => {
        updateWorkflow(input.workflowId, baseVersion, definition);
        return recordRun(input);
      },
    ).immediate,
    run,
    pausedReviews: () =>
      db
        .prepare(
          "SELECT id FROM runs WHERE json_extract(record,'$.summary.status')='waiting' AND json_type(record,'$.pausedReview')='object'",
        )
        .pluck()
        .all() as string[],
    saveReview(id: string, checkpoint: PausedReview) {
      const result = db
        .prepare(
          "UPDATE runs SET record=json_set(record,'$.pausedReview',json(?),'$.process',NULL) WHERE id=? AND json_extract(record,'$.summary.status')='waiting'",
        )
        .run(JSON.stringify(checkpoint), id);
      if (!result.changes) throw new StoreConflict();
    },
    recordReviewDecision: db.transaction(
      (
        id: string,
        receipt: ReviewReceipt,
        restored: boolean,
        edit?: { file: string; expected: string; text: string; rule?: string },
      ) => {
        if (edit?.rule) {
          const { workflowId, workflowVersion } = run(id).summary;
          const { definition } = workflow(workflowId, workflowVersion);
          const target = edit.file.slice(0, -3);
          const rule = edit.rule;
          function appendRule(source: WorkflowDefinition, stepId: string) {
            const step = source.steps.find((s) => s.id === stepId);
            if (step?.kind !== 'task') throw new StoreConflict();
            const instructions = step.instructions + '\n\n' + rule;
            if (instructions.length > 8000) throw new StoreConflict();
            return {
              ...source,
              steps: source.steps.map((s) =>
                s === step ? { ...step, instructions } : s,
              ),
            };
          }
          const origins = new Map<string, { call: string; child: string }>();
          expandWorkflow(workflowId, definition, workflow, (key, call, child) =>
            origins.set(key, { call, child }),
          );
          const linked = origins.get(target);
          const call = definition.steps.find((s) => s.id === linked?.call);
          const saved =
            linked && call?.kind === 'task' && call.workflowRef
              ? saveLinkedInstructions(
                  workflowId,
                  workflowVersion,
                  definition,
                  call.id,
                  appendRule(
                    workflow(call.workflowRef.id, call.workflowRef.version)
                      .definition,
                    linked.child,
                  ),
                )
              : updateWorkflow(
                  workflowId,
                  workflowVersion,
                  appendRule(definition, target),
                );
          receipt = { ...receipt, savedWorkflowVersion: saved.version };
        }
        const result = db
          .prepare(
            "UPDATE runs SET record=json_set(json_remove(record,'$.pausedReview'),'$.summary.lastReview',json(?)) WHERE id=? AND json_extract(record,'$.summary.status')='waiting' AND (?=0 OR json_extract(record,'$.pausedReview.gateId')=?)",
          )
          .run(JSON.stringify(receipt), id, Number(restored), receipt.gateId);
        if (!result.changes) throw new StoreConflict();
        if (
          edit &&
          createHash('sha256').update(edit.text).digest('hex') !== edit.expected
        )
          db.prepare('INSERT INTO review_edits VALUES(?,?,?,?,?,?)').run(
            id,
            receipt.gateId,
            edit.file,
            edit.expected,
            edit.text,
            receipt.at,
          );
        return receipt;
      },
    ).immediate,
    updateRun(
      id: string,
      patch: Pick<RunInput, 'status' | 'sessionId' | 'process' | 'results'> & {
        retry?: RetryCheckpoint;
        completedHashes?: string[];
      },
    ) {
      const { summary, material } = run(id);
      const record = storedRunSchema.parse({
        summary: { ...summary, status: patch.status },
        material,
        sessionId: patch.sessionId,
        process: patch.process,
        results: patch.results,
        retry: patch.retry,
        completedHashes: patch.completedHashes,
      });
      updateRun.run(JSON.stringify(record), id);
      return record.summary;
    },
  };
}

export type StudioStore = ReturnType<typeof openStudioStore>;
