import {
  mkdirSync,
  writeFileSync,
  existsSync,
  unlinkSync,
  lstatSync,
} from 'node:fs';
import { dirname, resolve, extname } from 'node:path';
import {
  agentGrantSchema,
  workflowIdSchema,
  type AgentChoice,
  type WorkflowDefinition,
} from '@studio/contracts';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { documentFlow, type agentAccess, type Pin } from './agent-access.js';
import { StoreNotFound, type StudioStore } from './studio-store.js';

type Access = ReturnType<typeof agentAccess>;
export function agentFiles(root: string, access: Access, port = 4310) {
  const dir = resolve(root, 'agents');
  const path = (id: string) =>
    resolve(dir, workflowIdSchema.parse(id) + '.token');
  function config(id: string) {
    const file = path(id);
    if (!existsSync(file) || !lstatSync(file).isFile())
      throw new StoreNotFound();
    const ext = extname(import.meta.filename);
    return {
      command: process.execPath,
      args: [
        ...(ext === '.ts' ? ['--import', import.meta.resolve('tsx')] : []),
        resolve(import.meta.dirname, 'agent-mcp' + ext),
        file,
        ...(port === 4310 ? [] : [String(port)]),
      ],
    };
  }
  return {
    config,
    grant(store: StudioStore, label: string, pins: Pin[], maxRuns: number) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      if (!lstatSync(dir).isDirectory())
        throw new Error('Invalid agents directory');
      const { id, token, expires } = access.issue(store, label, pins, maxRuns);
      try {
        writeFileSync(path(id), token, { mode: 0o600, flag: 'wx' });
        return {
          id,
          label,
          pins,
          maxRuns,
          expires: new Date(expires),
          mcp: config(id),
        };
      } catch (error) {
        access.revoke(id);
        throw error;
      }
    },
    revoke(id: string) {
      if (!access.revoke(id)) throw new StoreNotFound();
      if (
        lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() &&
        existsSync(path(id))
      )
        unlinkSync(path(id));
    },
  };
}

export function registerAgentSettings(
  app: FastifyInstance,
  db: Database.Database,
  store: StudioStore,
  access: Access,
  port: () => number,
) {
  const files = () => agentFiles(dirname(db.name), access, port());
  const active = db.prepare(
    'SELECT g.id,g.label,g.maxRuns,g.expires,g.pins,c.lastCall,(SELECT count(*) FROM agent_requests r WHERE r.grantId=g.id) AS used FROM agent_grants g LEFT JOIN agent_contacts c ON c.grantId=g.id WHERE g.expires>? ORDER BY g.expires DESC',
  );
  const choices = () => {
    const rows = db
      .prepare(
        `SELECT w.id,w.version,w.definition FROM workflow_versions w
     LEFT JOIN workflow_locations l ON l.id=w.id WHERE coalesce(l.location,'active')='active'
     ORDER BY w.id,w.version DESC`,
      )
      .iterate() as Iterable<{
      id: string;
      version: number;
      definition: string;
    }>;
    const flows = new Map<string, AgentChoice>();
    for (const row of rows) {
      const flow = JSON.parse(row.definition) as WorkflowDefinition;
      if (!flows.has(row.id))
        flows.set(row.id, { flowId: row.id, name: flow.name, versions: [] });
      if (documentFlow(flow)) flows.get(row.id)!.versions.push(row.version);
    }
    return [...flows.values()]
      .filter((f) => f.versions.length)
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  };
  app.get('/agent-grants', async () => {
    const rows = active.all(Date.now()) as { id: string; pins: string }[];
    return rows.map(({ pins, ...row }) => ({
      ...row,
      flows: (JSON.parse(pins) as Pin[]).map((pin) => ({
        ...pin,
        name: store.workflow(pin.flowId, pin.version).definition.name,
      })),
    }));
  });
  app.get('/agent-grants/flows', async () => choices());
  app.post('/agent-grants', async (req, reply) => {
    const parsed = agentGrantSchema.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ error: 'invalid_request' });
    const { label, pins, maxRuns } = parsed.data;
    const available = choices();
    if (
      !pins.every((p) =>
        available.some(
          (f) => f.flowId === p.flowId && f.versions.includes(p.version),
        ),
      )
    )
      return reply.code(409).send({ error: 'stale_version' });
    const { id } = files().grant(store, label, pins, maxRuns);
    return reply.code(201).send({ id });
  });
  app.get<{ Params: { id: string } }>(
    '/agent-grants/:id/config',
    async (req) => {
      if (
        !db
          .prepare('SELECT 1 FROM agent_grants WHERE id=? AND expires>?')
          .get(req.params.id, Date.now())
      )
        throw new StoreNotFound();
      return files().config(req.params.id);
    },
  );
  app.delete<{ Params: { id: string } }>(
    '/agent-grants/:id',
    async (req, reply) => {
      if (!workflowIdSchema.safeParse(req.params.id).success)
        throw new StoreNotFound();
      files().revoke(req.params.id);
      return reply.code(204).send();
    },
  );
}
