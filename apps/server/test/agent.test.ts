import { RunnerError } from '../src/codex-runner.js';
import { installFailureMonitor } from '../src/failure-monitor.js';
import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, test } from 'vitest';
import type { WorkflowDefinition } from '@studio/contracts';
import { buildApp } from '../src/app.js';
import { openStudioStore } from '../src/studio-store.js';
import { agentAccess } from '../src/agent-access.js';

const task = {
  id: 'draft',
  title: '정리',
  kind: 'task',
  instructions: '비공개 지침',
  workspaceAccess: 'read-only',
  agent: 'codex',
  position: { x: 0, y: 0 },
} as const;
const flow: WorkflowDefinition = {
  name: '회의 요약',
  input: '비공개 원문',
  inputFields: ['메모'],
  steps: [
    task,
    { kind: 'review', id: 'review', title: '검토', position: { x: 0, y: 90 } },
  ],
  links: [{ from: 'draft', to: 'review' }],
};
const prefix = '/api/agent/v1/tools';
async function fixture(fail = false) {
  const root = await mkdtemp(join(tmpdir(), 'workplot-agent-'));
  const path = join(root, 'studio.sqlite');
  let writes = 0;
  let onReady = () => {};
  const open = () =>
    buildApp(path, undefined, undefined, {
      async ready() {
        onReady();
        return '0.166.0';
      },
      async write() {
        writes++;
        if (fail) throw new RunnerError('output');
        return { kind: 'document', text: '결정 사항' };
      },
    });
  let app = await open();
  const db = new Database(path),
    store = openStudioStore(db),
    access = agentAccess(db);
  const pin = { flowId: store.createWorkflow(flow).id, version: 1 };
  const grant = access.issue(store, 'tester', [pin], 1);
  const auth = {
    host: '127.0.0.1:4310',
    authorization: 'Bearer ' + grant.token,
  };
  const call = (
    name: string,
    payload: object = {},
    headers: Record<string, string> = {},
  ) =>
    app.inject({
      method: 'POST',
      url: prefix + '/' + name,
      headers: { ...auth, ...headers },
      payload,
    });
  const start = { ...pin, source: '메모: 금요일', requestId: 'meeting_1' };
  return {
    app,
    db,
    store,
    access,
    grant,
    pin,
    auth,
    call,
    start,
    writes: () => writes,
    onReady: (fn: () => void) => {
      onReady = fn;
    },
    async restart() {
      await app.close();
      app = await open();
    },
    async close() {
      await app.close();
      db.close();
      await rm(root, { force: true, recursive: true });
    },
  };
}

test('agent catalog is scoped, read-only and version pinned', async () => {
  const f = await fixture();
  try {
    const { call, store, pin, auth, app, grant, access, db } = f;
    expect(
      (
        await app.inject({
          method: 'GET',
          url: prefix,
          headers: { host: auth.host },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: 'GET', url: prefix, headers: auth })).json()
        .tools,
    ).toHaveLength(7);
    for (const headers of [
      { origin: 'http://127.0.0.1:4310' },
      { host: 'example.com' },
      { cookie: 'studio_session=untrusted' },
    ] as Record<string, string>[]) {
      expect((await call('find_flows', {}, headers)).statusCode).toBe(403);
    }
    const hidden = store.createWorkflow({ ...flow, name: '제외' });
    expect(
      (await call('describe_flow', { ...pin, flowId: hidden.id })).statusCode,
    ).toBe(404);
    store.updateWorkflow(pin.flowId, 1, { ...flow, name: 'new' });
    expect(
      (await call('describe_flow', { ...pin, version: 2 })).statusCode,
    ).toBe(409);
    const found = await call('find_flows', { query: '회의' });
    expect(found.json().flows).toEqual([{ ...pin, name: flow.name }]);
    expect((await call('find_flows', { query: 'new' })).json().flows).toEqual(
      [],
    );
    const description = await call('describe_flow', pin);
    expect(description.body).not.toContain('비공개');
    expect(description.json().steps[0]).toMatchObject({
      agent: 'codex',
      output: 'draft.md',
    });
    expect(
      (await call('prepare_run', { ...pin, source: '주소' })).json(),
    ).toMatchObject({ valid: false, missing: ['메모'] });
    expect(
      (await call('start_run', { ...f.start, source: '주소' })).statusCode,
    ).toBe(400);
    expect(
      (
        await call('start_run', {
          ...f.start,
          requestFiles: { workspace: '/tmp' },
        })
      ).statusCode,
    ).toBe(400);
    expect((await call('approve')).statusCode).toBe(404);
    expect(access.ids(grant.id)).toEqual([]);
    const write = store.createWorkflow({
      ...flow,
      steps: [{ ...task, workspaceAccess: 'write' }, flow.steps[1]!],
    });
    expect(() =>
      access.issue(store, 'other', [{ ...pin, flowId: write.id }], 1),
    ).toThrow();
    db.prepare('UPDATE agent_grants SET expires=1').run();
    expect((await call('find_flows')).statusCode).toBe(401);
  } finally {
    await f.close();
  }
});
test('concurrent retry starts once and grant ownership persists across restart', async () => {
  const f = await fixture();
  try {
    const { call, start, store, grant, access, pin } = f;
    const [a, b] = await Promise.all([
      call('start_run', start),
      call('start_run', start),
    ]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    const { runId } = a.json();
    expect(runId).toBe(b.json().runId);
    for (
      let n = 0;
      n < 100 && !(await call('list_pending')).json().pending.length;
      n++
    )
      await delay(10);
    expect(f.writes()).toBe(1);
    expect((await call('list_pending')).json().pending).toMatchObject([
      { runId, reason: 'document_review', nextAction: 'ask_user' },
    ]);
    expect(
      (await call('start_run', { ...start, source: '메모: 수정' })).json()
        .error,
    ).toBe('request_conflict');
    expect(
      (await call('start_run', { ...start, requestId: 'new' })).json().error,
    ).toBe('run_limit');
    const other = access.issue(store, 'other', [pin], 0);
    expect(
      (
        await call(
          'get_run',
          { runId },
          { authorization: 'Bearer ' + other.token },
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await call(
          'get_result',
          { runId, file: 'draft.md' },
          { authorization: 'Bearer ' + other.token },
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (await call('get_result', { runId, file: '../studio.sqlite' }))
        .statusCode,
    ).toBe(404);
    await f.restart();
    expect((await call('start_run', start)).json()).toMatchObject({
      runId,
      reason: 'document_review',
    });
    expect(
      (await call('get_result', { runId, file: 'draft.md' }))
        .json()
        .text.trim(),
    ).toEqual('결정 사항');
    expect(f.writes()).toBe(1);
    access.revoke(grant.id);
    expect(access.initiators().get(runId)).toBe('tester');
    expect((await call('get_run', { runId })).statusCode).toBe(401);
  } finally {
    await f.close();
  }
});
test('revocation during Codex readiness prevents a new run', async () => {
  const f = await fixture();
  try {
    f.onReady(() => f.access.revoke(f.grant.id));
    expect((await f.call('start_run', f.start)).statusCode).toBe(404);
    expect(f.writes()).toBe(0);
    expect(f.db.prepare('SELECT count(*) FROM runs').pluck().get()).toBe(0);
  } finally {
    await f.close();
  }
});
test('next session approval is distinct from document approval', async () => {
  const f = await fixture();
  try {
    const id = f.store.createWorkflow({
      ...flow,
      steps: [
        task,
        {
          kind: 'review',
          id: 'review',
          title: '다음 회차',
          position: { x: 0, y: 90 },
          startNextSession: true,
        },
      ],
    }).id;
    const grant = f.access.issue(
      f.store,
      'loop',
      [{ flowId: id, version: 1 }],
      1,
    );
    const headers = { authorization: 'Bearer ' + grant.token };
    const { runId } = (
      await f.call('start_run', { ...f.start, flowId: id }, headers)
    ).json();
    await expect
      .poll(
        async () => (await f.call('get_run', { runId }, headers)).json().reason,
      )
      .toBe('next_session_review');
    expect(f.writes()).toBe(1);
  } finally {
    await f.close();
  }
});
test('agent failures do not start a separate repair Flow outside the grant', async () => {
  const f = await fixture(true);
  try {
    installFailureMonitor(f.db, f.store);
    await f.app.listen({ host: '127.0.0.1', port: 0 });
    const { runId } = (await f.call('start_run', f.start)).json();
    await expect
      .poll(() => f.store.recoveryReport(runId)?.state, { timeout: 4500 })
      .toBe('에이전트 실행 · 직접 검토 필요');
    expect(f.writes()).toBe(1);
    expect(f.db.prepare('SELECT count(*) FROM runs').pluck().get()).toBe(1);
  } finally {
    await f.close();
  }
});
