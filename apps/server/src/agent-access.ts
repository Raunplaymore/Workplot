import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  agentGrantSchema,
  writableStep,
  type WorkflowDefinition,
} from '@studio/contracts';
import type { StudioStore } from './studio-store.js';

export type Pin = { flowId: string; version: number };
export type Grant = {
  id: string;
  label: string;
  pins: Pin[];
  maxRuns: number;
  expires: number;
};
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');

export function documentFlow(flow: WorkflowDefinition) {
  return (
    !flow.projectFolder &&
    flow.steps.some((s) => s.kind === 'task') &&
    flow.steps.every(
      (s) =>
        s.kind === 'review' ||
        (s.agent !== 'unassigned' &&
          !s.modelSettings?.execution &&
          !s.tool &&
          !s.codexSkill &&
          !s.workflowRef &&
          !s.improvementRoutes &&
          !writableStep(s, flow.steps)),
    )
  );
}

export function agentAccess(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_grants (
      id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, label TEXT NOT NULL,
      pins TEXT NOT NULL, maxRuns INTEGER NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS agent_contacts (grantId TEXT PRIMARY KEY REFERENCES agent_grants(id), lastCall INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS agent_requests (
      grantId TEXT NOT NULL REFERENCES agent_grants(id), requestId TEXT NOT NULL,
      runId TEXT UNIQUE NOT NULL, fingerprint TEXT NOT NULL, PRIMARY KEY(grantId,requestId)
    ) STRICT;
  `);
  const recent = db
    .prepare(
      'SELECT runId FROM agent_requests WHERE grantId=? ORDER BY rowid DESC',
    )
    .pluck();
  const ids = (id: string) => recent.all(id) as string[];
  return {
    ids,
    initiators: () =>
      new Map(
        (
          db
            .prepare(
              'SELECT r.runId,g.label FROM agent_requests r JOIN agent_grants g ON g.id=r.grantId',
            )
            .all() as { runId: string; label: string }[]
        ).map((r) => [r.runId, r.label]),
      ),
    contact: (id: string) =>
      db
        .prepare(
          'INSERT INTO agent_contacts VALUES(?,?) ON CONFLICT(grantId) DO UPDATE SET lastCall=excluded.lastCall WHERE lastCall<excluded.lastCall-1000',
        )
        .run(id, Date.now()),
    owns: (runId: string) =>
      !!db.prepare('SELECT 1 FROM agent_requests WHERE runId=?').get(runId),
    issue(store: StudioStore, label: string, pins: Pin[], maxRuns: number) {
      const parsed = agentGrantSchema.parse({ label, pins, maxRuns });
      for (const pin of pins) {
        store.allowUse(pin.flowId);
        if (
          !Number.isSafeInteger(pin.version) ||
          pin.version < 1 ||
          !documentFlow(store.workflow(pin.flowId, pin.version).definition)
        )
          throw Error(
            'Select a saved read-only document Flow without workspace, external tools or linked steps',
          );
      }
      const token = randomBytes(32).toString('hex');
      const id = randomUUID(),
        expires = Date.now() + 86400000;
      db.prepare('INSERT INTO agent_grants VALUES(?,?,?,?,?,?)').run(
        id,
        digest(token),
        parsed.label,
        JSON.stringify(pins),
        maxRuns,
        expires,
      );
      return { id, token, expires };
    },
    revoke(id: string) {
      return db.prepare('UPDATE agent_grants SET expires=0 WHERE id=?').run(id)
        .changes;
    },
    lookup(token: string): Grant | undefined {
      const row = db
        .prepare(
          'SELECT id,label,pins,maxRuns,expires FROM agent_grants WHERE digest=? AND expires>?',
        )
        .get(digest(token), Date.now()) as
        (Omit<Grant, 'pins'> & { pins: string }) | undefined;
      if (row) return { ...row, pins: JSON.parse(row.pins) };
    },
    reserve: db.transaction(
      (grant: Grant, requestId: string, pin: Pin, source: string) => {
        const fingerprint = digest(
          JSON.stringify([pin.flowId, pin.version, source]),
        );
        const existing = db
          .prepare(
            'SELECT runId,fingerprint FROM agent_requests WHERE grantId=? AND requestId=?',
          )
          .get(grant.id, requestId) as
          { runId: string; fingerprint: string } | undefined;
        if (existing)
          return existing.fingerprint === fingerprint
            ? { runId: existing.runId }
            : { error: 'request_conflict' };
        if (ids(grant.id).length >= grant.maxRuns)
          return { error: 'run_limit' };
        const runId = randomUUID();
        db.prepare('INSERT INTO agent_requests VALUES(?,?,?,?)').run(
          grant.id,
          requestId,
          runId,
          fingerprint,
        );
        return { runId };
      },
    ).immediate,
  };
}
