import assert from 'node:assert/strict';
import { URL } from 'node:url';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { buildApp } from '../apps/server/dist/app.js';
import { codexRunner } from '../apps/server/dist/codex-runner.js';

export async function qaSession(app, origin = 'http://127.0.0.1:4310') {
  const headers = {
    host: new URL(origin).host,
    origin,
    'x-studio-client': 'browser',
  };
  const session = await app.inject({
    method: 'POST',
    url: '/api/session',
    headers,
  });
  assert.equal(session.statusCode, 204, session.body);
  headers.cookie = session.headers['set-cookie'].split(';')[0];
  async function request(method, path, payload) {
    const response = await app.inject({
      method,
      url: '/api' + path,
      headers,
      payload,
    });
    assert.ok(response.statusCode < 300, response.body);
    return response.headers['content-type']?.includes('json')
      ? response.json()
      : response.body;
  }
  return { headers, request };
}

export function injectBrowser(app, origin) {
  return async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const response = await app.inject({
      method: request.method(),
      url: url.pathname + url.search,
      headers: { ...(await request.allHeaders()), host: url.host },
      payload: request.postData() ?? undefined,
    });
    await route.fulfill({
      status: response.statusCode,
      headers: Object.fromEntries(
        Object.entries(response.headers).map(([k, v]) => [k, String(v)]),
      ),
      body: response.rawPayload,
    });
  };
}

export async function masterFixture(prefix) {
  await mkdir('.local/master-qa', { recursive: true });
  const dir = await mkdtemp('.local/master-qa/' + prefix);
  const calls = [];
  const runner = {
    ready: codexRunner.ready,
    async write(prompt, signal, observe, ...args) {
      const { masterTask, retryHandoff } = JSON.parse(prompt);
      const call = { task: masterTask.taskId, retry: !!retryHandoff };
      calls.push(call);
      try {
        return await codexRunner.write(
          prompt,
          signal,
          (info) => {
            Object.assign(call, info);
            observe(info);
          },
          ...args,
        );
      } finally {
        call.finishedAt = Date.now();
      }
    },
  };
  let app, session;
  async function open() {
    app = await buildApp(
      join(dir, 'qa.sqlite'),
      resolve('apps/web/dist'),
      undefined,
      runner,
    );
    session = await qaSession(app);
  }
  async function until(check) {
    for (let i = 0; i < 1200; i++) {
      const found = await check();
      if (found) return found;
      await delay(100);
    }
    throw Error('QA 상태 대기 시간 초과');
  }
  await open();
  return {
    dir,
    calls,
    open,
    until,
    get app() {
      return app;
    },
    get headers() {
      return session.headers;
    },
    request: (...args) => session.request(...args),
  };
}
