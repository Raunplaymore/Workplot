import type { FastifyInstance } from 'fastify';
import {
  missingInputFields,
  requiredInputFields,
  orderedSteps,
  type RunView,
} from '@studio/contracts';
import { RunnerError } from './codex-runner.js';
import type { createRunService } from './run-service.js';
import {
  StoreNotFound,
  StoreConflict,
  RetrySlotBusy,
  type StudioStore,
} from './studio-store.js';
import { agentAccess, documentFlow, type Pin } from './agent-access.js';
import { catalog, toolNamed } from './agent-tools.js';

export function agentStatus(
  view: RunView,
  origin: string,
  quotaRetryAt = view.quotaRetryAt,
) {
  const { summary, gate, results, stepId } = view;
  const reason = quotaRetryAt
    ? 'quota'
    : gate?.kind === 'review'
      ? gate.startNextSession
        ? 'next_session_review'
        : 'document_review'
      : gate?.kind === 'question'
        ? gate.form
          ? 'form'
          : 'question'
        : null;
  const nextAction =
    reason === 'quota'
      ? 'wait'
      : reason
        ? 'ask_user'
        : summary.status === 'completed'
          ? 'get_result'
          : ['queued', 'running'].includes(summary.status)
            ? 'get_run'
            : 'inspect_run';
  return {
    runId: summary.id,
    flowId: summary.workflowId,
    version: summary.workflowVersion,
    status: summary.status,
    stepId,
    reason,
    quotaRetryAt,
    nextAction,
    results,
    link: origin + '/#/runs/' + summary.id + (gate ? '/review' : ''),
  };
}

export function registerAgentRoutes(
  app: FastifyInstance,
  access: ReturnType<typeof agentAccess>,
  store: StudioStore,
  runs: ReturnType<typeof createRunService>,
  port: () => number,
  expired: (id: string) => boolean,
  quota: (id: string) => number | undefined,
) {
  const host = () => '127.0.0.1:' + port();
  function visible(pin: Pin) {
    store.allowUse(pin.flowId);
    const flow = store.workflow(pin.flowId, pin.version).definition;
    if (!documentFlow(flow)) throw new StoreNotFound();
    return flow;
  }
  function status(runId: string) {
    const view = runs.view(runId);
    return agentStatus(
      view,
      'http://' + host(),
      view.gate ? quota(runId) : undefined,
    );
  }
  app.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (
      req.headers.host !== host() ||
      req.headers.origin !== undefined ||
      req.headers.cookie !== undefined ||
      req.headers['sec-fetch-site'] !== undefined
    )
      return reply.code(403).send({ error: 'local_agent_only' });
    const auth = req.headers.authorization;
    if (
      !auth ||
      !/^Bearer [a-f0-9]{64}$/.test(auth) ||
      !access.lookup(auth.slice(7))
    )
      return reply.code(401).send({ error: 'invalid_or_expired_grant' });
  });
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof StoreNotFound)
      return reply.code(404).send({ error: 'not_available' });
    if (err instanceof RetrySlotBusy)
      return reply.code(409).send({ error: 'run_blocked' });
    if (err instanceof StoreConflict)
      return reply.code(409).send({ error: 'flow_or_run_changed' });
    if (err instanceof RunnerError)
      return reply.code(422).send({ error: err.reason });
    if (
      err instanceof Error &&
      'statusCode' in err &&
      typeof err.statusCode === 'number' &&
      err.statusCode >= 400 &&
      err.statusCode < 500
    )
      return reply.code(err.statusCode).send({ error: 'invalid_request' });
    return reply.code(500).send({ error: 'agent_request_failed' });
  });
  app.get('/tools', async () => ({ tools: catalog }));
  app.post<{ Params: { name: string } }>(
    '/tools/:name',
    { bodyLimit: 65536 },
    async (req, reply) => {
      const token = req.headers.authorization!.slice(7);
      const grant = access.lookup(token);
      if (!grant)
        return reply.code(401).send({ error: 'invalid_or_expired_grant' });
      const name = req.params.name,
        tool = toolNamed(name);
      if (!tool) throw new StoreNotFound();
      const parsed = tool.schema.safeParse(req.body);
      if (!parsed.success)
        return reply.code(400).send({
          error: 'invalid_arguments',
          fields: parsed.error.issues.map((i) => i.path.join('.')),
        });
      access.contact(grant.id);
      const data = parsed.data;
      const ids = access.ids(grant.id),
        remaining = grant.maxRuns - ids.length;
      if ('flowId' in data) {
        const pin = grant.pins.find((p) => p.flowId === data.flowId);
        if (!pin) throw new StoreNotFound();
        if (pin.version !== data.version)
          return reply
            .code(409)
            .send({ error: 'version_not_granted', version: pin.version });
        const flow = visible(pin),
          required = requiredInputFields(flow);
        if (!('source' in data))
          return {
            ...pin,
            name: flow.name,
            goal: flow.goal,
            required,
            access: 'document_only',
            remaining,
            steps: orderedSteps(flow).map((s) =>
              s.kind === 'review'
                ? {
                    title: s.title,
                    decision: s.startNextSession
                      ? 'next_session_review'
                      : 'document_review',
                  }
                : {
                    title: s.title,
                    agent: s.agent ?? 'codex',
                    output: s.id + '.md',
                    form: !!s.questionSet,
                  },
            ),
          };
        const missing = missingInputFields(required, data.source);
        if (!('requestId' in data))
          return {
            ...pin,
            valid: !missing.length && remaining > 0,
            missing,
            remaining,
          };
        if (missing.length)
          return reply.code(400).send({ error: 'missing_input', missing });
        const reservation = access.reserve(
          grant,
          data.requestId,
          pin,
          data.source,
        );
        if (!reservation.runId)
          return reply.code(409).send({ error: reservation.error });
        const id = reservation.runId;
        await runs.start(
          id,
          pin.flowId,
          pin.version,
          { name: '', source: data.source },
          undefined,
          undefined,
          undefined,
          () => {
            if (!access.lookup(token)) throw new StoreNotFound();
            store.allowUse(pin.flowId);
          },
        );
        return status(id);
      }
      if ('runId' in data) {
        if (!ids.includes(data.runId) || expired(data.runId))
          throw new StoreNotFound();
        const view = status(data.runId);
        if (!('file' in data)) return view;
        if (!view.results.includes(data.file)) throw new StoreNotFound();
        const text = await runs.artifact(data.runId, data.file);
        const offset = data.offset ?? 0,
          end = offset + 8000;
        return {
          runId: data.runId,
          file: data.file,
          text: text.slice(offset, end),
          nextOffset: end < text.length ? end : null,
        };
      }
      if (name === 'list_pending') {
        const pending = [];
        for (const id of ids) {
          if (expired(id)) continue;
          try {
            const view = status(id);
            if (view.reason || view.status === 'waiting') pending.push(view);
          } catch (err) {
            if (!(err instanceof StoreNotFound)) throw err;
          }
        }
        return { pending };
      }
      const query = (data as { query?: string }).query?.toLowerCase();
      const flows = [];
      for (const pin of grant.pins) {
        try {
          const { name, goal } = visible(pin);
          if (
            !query ||
            [name, goal].some((x) => x?.toLowerCase().includes(query))
          )
            flows.push({ ...pin, name, goal: goal?.slice(0, 200) });
        } catch (err) {
          if (!(err instanceof StoreNotFound || err instanceof StoreConflict))
            throw err;
        }
      }
      return {
        flows,
        remaining,
        expiresAt: new Date(grant.expires).toISOString(),
      };
    },
  );
}
