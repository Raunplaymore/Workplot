import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { agentAccess } from './agent-access.js';
import { registerAgentRoutes } from './agent-routes.js';
import { createFailureMonitor } from './failure-monitor.js';
import { createGitPromotions } from './git-promotion.js';
import { createDelegation } from './delegation.js';
import { createSessionHistory } from './session-history.js';
import { createScheduler } from './scheduler.js';
import { createComparisons } from './comparisons.js';
import { dirname, resolve } from 'node:path';
import { codexRunner, runCodexJson } from './codex-runner.js';
import { createRunService } from './run-service.js';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import Database from 'better-sqlite3';
import { healthSchema, toolsSchema } from '@studio/contracts';
import { detectTools } from './tools.js';
import { openStudioStore } from './studio-store.js';
import { registerStudioRoutes } from './studio-routes.js';

export async function buildApp(
  databasePath: string,
  webRoot?: string,
  inspectTools = detectTools,
  runner = codexRunner,
  generateProposal = runCodexJson,
  evaluateDocuments = runCodexJson,
  skillDestination?: { root: string; port: number },
) {
  const instanceId = randomUUID();
  const app = Fastify().decorate('instanceId', instanceId);
  const db = new Database(databasePath);
  app.addHook('onClose', async () => {
    db.close();
  });

  try {
    db.pragma('journal_mode = WAL');
    const store = openStudioStore(db);
    const promotions = createGitPromotions(db, store);
    app.addHook('onListen', async () => promotions.recover());
    const history = createSessionHistory(db, store, dirname(databasePath));
    const runs = createRunService(
      store,
      runner,
      dirname(databasePath),
      history.expired,
    );
    const scheduled =
      process.env.WORKPLOT_STORAGE_SCHEDULE === '1' &&
      resolve(databasePath) ===
        fileURLToPath(
          new URL('../../../.local/studio.sqlite', import.meta.url),
        );
    let nextCheck = 0;
    let processing = false;
    const approvedStorage = () => {
      if (!scheduled || processing || Date.now() < nextCheck) return;
      nextCheck = Date.now() + 3600000;
      if (
        !db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='storage_approvals'",
          )
          .get() ||
        !db.prepare('SELECT 1 FROM storage_approvals LIMIT 1').get()
      )
        return;
      processing = true;
      const script = fileURLToPath(
        new URL('../../../scripts/workplot-storage.py', import.meta.url),
      );
      execFile(
        process.platform === 'darwin' ? '/usr/bin/python3' : 'python3',
        ['-I', script, '--sweep'],
        { timeout: 600000 },
        (err, out) => {
          processing = false;
          if (err)
            app.log.error({ code: err.code }, '승인된 저장 공간 정리 보류');
          else app.log.info(out.trim());
        },
      );
    };
    let cleanupTimer: ReturnType<typeof setInterval> | undefined;
    app.addHook('onListen', async () => {
      const clean = () => {
        try {
          history.sweep();
          approvedStorage();
        } catch (err) {
          app.log.error({ err }, '세션 기록 정리 실패');
        }
      };
      clean();
      cleanupTimer = setInterval(clean, 60_000);
      cleanupTimer.unref();
    });
    app.addHook('onClose', async () => clearInterval(cleanupTimer));
    await runs.restoreReview();
    app.addHook('onListen', async () => runs.recoverIntegrations());
    const delegation = createDelegation(db, store, runs, generateProposal);
    app.addHook('onListen', async () => delegation.start());
    const agents = agentAccess(db);
    const monitor = createFailureMonitor(
      db,
      store,
      runs,
      delegation,
      agents.owns,
    );
    app.addHook('onListen', async () => monitor.start());
    const scheduler = createScheduler(db, store, runs, dirname(databasePath));
    app.addHook('onListen', async () => scheduler.start());
    app.addHook('preClose', async () => {
      await monitor.close();
      await delegation.close();
      await scheduler.close();
      await runs.close();
    });
    await app.register(
      async (routes) =>
        registerAgentRoutes(
          routes,
          agents,
          store,
          runs,
          () => skillDestination?.port ?? 4310,
          history.expired,
          (id) => delegation.assessmentWait(id)?.retry_at,
        ),
      { prefix: '/api/agent/v1' },
    );
    await app.register(
      async (routes) =>
        registerStudioRoutes(
          routes,
          store,
          runs,
          generateProposal,
          createComparisons(db, store, runs.artifact, evaluateDocuments),
          scheduler,
          db,
          history,
          delegation,
          promotions,
          agents,
          skillDestination,
        ),
      {
        prefix: '/api',
      },
    );

    app.get('/api/health', async (_request, reply) => {
      reply.header('X-Workplot-Instance', instanceId);
      db.prepare('SELECT 1').get();
      return healthSchema.parse({
        status: 'ok',
        database: 'ready',
        agent: 'not_connected',
      });
    });

    let tools: ReturnType<typeof detectTools> | undefined;
    app.get('/api/tools', async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      tools ??= inspectTools();
      return toolsSchema.parse(await tools);
    });

    if (webRoot) await app.register(fastifyStatic, { root: webRoot });
    await app.ready();
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}
