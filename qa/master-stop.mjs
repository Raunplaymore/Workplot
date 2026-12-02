import console from 'node:console';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { join } from 'node:path';
import process from 'node:process';
import { masterFixture, injectBrowser } from './support.mjs';

const fixture = await masterFixture('stop-');
const { dir, calls, until, request: req } = fixture;
const browser = await chromium.launch();
const results = [];
try {
  const steps = ['first', 'next'].map((id, i) => ({
    id,
    kind: 'task',
    title: id,
    instructions: '작업 단계의 목적과 확인 기준을 한국어 문장 8개로 설명해라.',
    position: { x: i * 160, y: 0 },
  }));
  const wf = await req('POST', '/workflows', {
    name: '중단 검증',
    input: '격리 문서',
    inputFields: [],
    steps,
    links: [{ from: 'first', to: 'next' }],
  });
  const planId = randomUUID();
  await req('PUT', '/master-plans/' + planId, {
    goal: '중단 동작 검증',
    tasks: ['a', 'b'].map((id) => ({
      id,
      workflow: { id: wf.id, version: wf.version },
      dependsOn: [],
      doneWhen: id + ' 문서 완료',
      documents: { needs: [], output: id + ' 결과' },
    })),
  });
  const page = await browser.newPage();
  await page.route('**/*', (route) =>
    injectBrowser(fixture.app, fixture.headers.origin)(route),
  );
  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (e) {
      if (e.code === 'ESRCH') return false;
      throw e;
    }
  };
  for (const mode of ['individual', 'all']) {
    const id = randomUUID(),
      offset = calls.length;
    const start = '/master-plans/' + planId + '/runs/' + id;
    const master = await req('PUT', start);
    const [a, b] = master.children;
    await page.goto('http://127.0.0.1:4310/#/masters/' + id);
    const button =
      mode === 'all'
        ? page.getByRole('button', { name: 'Stop all tasks' })
        : page
            .getByRole('listitem')
            .filter({ hasText: 'a 결과' })
            .getByRole('button', { name: 'Stop this task' });
    await button.waitFor();
    const first = await until(() => {
      const pair = calls.slice(offset);
      return (
        pair.length === 2 && pair.every((c) => c.pid && alive(c.pid)) && pair
      );
    });
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/stop') && r.request().method() === 'POST',
    );
    await button.click();
    assert.equal((await response).status(), 200);
    assert.equal(alive(first.find((c) => c.task === 'a').pid), false);
    const bAliveAfterStop = alive(first.find((c) => c.task === 'b').pid);
    assert.equal(bAliveAfterStop, mode === 'individual');
    if (mode === 'all') {
      await fixture.app.close();
      await fixture.open();
      const duplicate = await fixture.app.inject({
        method: 'PUT',
        url: '/api' + start,
        headers: fixture.headers,
      });
      assert.equal(duplicate.statusCode, 409);
      await page.reload();
    }
    const expected = mode === 'all' ? 'stopped' : 'completed';
    const result = await until(async () => {
      const r = await req('GET', '/master-runs/' + id);
      return (
        r.children[0].view.summary.status === 'stopped' &&
        r.children[1].view.summary.status === expected &&
        r
      );
    });
    await page
      .getByText(mode === 'all' ? '전체 중단됨' : '일부 작업 중단', {
        exact: true,
      })
      .waitFor();
    const files = async (child) =>
      (await readdir(join(dir, 'runs', child.runId)))
        .filter((n) => n.endsWith('.md'))
        .sort();
    const filesA = await files(a),
      filesB = await files(b);
    assert.deepEqual(filesA, []);
    assert.deepEqual(filesB, mode === 'all' ? [] : ['first.md', 'next.md']);
    const observed = calls.slice(offset);
    assert.equal(observed.filter((c) => c.task === 'a').length, 1);
    assert.equal(
      observed.filter((c) => c.task === 'b').length,
      mode === 'all' ? 1 : 2,
    );
    assert.ok(observed.every((c) => !alive(c.pid)));
    await page.screenshot({ path: join(dir, mode + '.png') });
    results.push({
      mode,
      id,
      calls: observed,
      bAliveAfterStop,
      filesA,
      filesB,
      children: result.children.map((c) => c.view.summary.status),
    });
  }
  await writeFile(
    join(dir, 'stop-proof.json'),
    JSON.stringify(results, null, 2),
  );
  console.log('PASS', dir);
} finally {
  await browser.close();
  await fixture.app.close();
}
