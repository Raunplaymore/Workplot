import { expect, test } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildApp } from '../apps/server/src/app.js';

test('only selected review patterns change future instructions', async ({
  page,
}, info) => {
  const root = await mkdtemp(join(tmpdir(), 'workplot-rules-'));
  const dest = { root: join(root, 'skills'), port: 0 };
  const calls: string[] = [];
  const app = await buildApp(
    join(root, 'qa.sqlite'),
    resolve('apps/web/dist'),
    undefined,
    {
      ready: async () => '0.166.0',
      write: async (prompt) => {
        const { instructions } = JSON.parse(prompt);
        calls.push(instructions);
        return { kind: 'document', text: '출시는 금요일로 결정됐다.' };
      },
    },
    undefined,
    undefined,
    dest,
  );
  try {
    const url = await app.listen({ host: '127.0.0.1', port: 0 });
    dest.port = Number(new URL(url).port);
    const headers = { origin: url, 'x-studio-client': 'browser' };
    await page.request.post(url + '/api/session', { headers });
    const base = '출시일을 한 문장으로 정리한다.';
    const create = async () =>
      (
        await page.request.post(url + '/api/workflows', {
          headers,
          data: {
            name: '출시 일정 검토',
            input: '새 앱 출시일은 금요일로 확정했다.',
            steps: [
              {
                id: 'draft',
                kind: 'task',
                title: '결정 사항 정리',
                instructions: base,
                position: { x: 0, y: 0 },
              },
              {
                id: 'review',
                kind: 'review',
                title: '결정 확인',
                position: { x: 0, y: 150 },
              },
              {
                id: 'next',
                kind: 'task',
                title: '후속 검토',
                instructions: '확인한다.',
                position: { x: 0, y: 300 },
              },
            ],
            links: [
              { from: 'draft', to: 'review' },
              { from: 'review', to: 'next' },
            ],
          },
        })
      ).json();
    const flow = await create();
    const get = async (path: string) =>
      (await page.request.get(url + '/api' + path, { headers })).json();
    const btn = (name: string) =>
      page.getByRole('button', { name, exact: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    for (const i of [0, 1, 2, 3, 4]) {
      const id = crypto.randomUUID(),
        path = '/runs/' + id,
        workflowVersion = i === 3 ? 2 : 1;
      const response = await page.request.post(url + '/api/runs', {
        headers,
        data: {
          id,
          workflowId: i === 4 ? (await create()).id : flow.id,
          workflowVersion,
        },
      });
      expect(response.ok()).toBe(true);
      const view = () => get(path + '/view');
      await expect
        .poll(async () => (await view()).summary.status)
        .toBe('waiting');
      const suggestions = await get(path + '/review-suggestions');
      expect(suggestions).toEqual(
        i === 2
          ? [
              { kind: 'heading', count: 2 },
              { kind: 'quote', count: 2 },
            ]
          : [],
      );
      await page.goto(url + '/#' + path + '/review');
      await btn('Edit document').click();
      await expect(
        page.getByLabel('이번 결과만 수정', { exact: true }),
      ).toBeChecked();
      if (i === 2) {
        await page.getByLabel('다음 실행에도 규칙 적용').check();
        const quote = page.getByRole('checkbox', { name: /인용/ });
        const title = page.getByRole('checkbox', { name: /제목/ });
        await expect(quote).not.toBeChecked();
        await expect(btn('Save rule and approve')).toBeDisabled();
        await title.check();
        await btn('Cancel edits').click();
        expect((await get('/workflows/' + flow.id)).version).toBe(1);
        await btn('Edit document').click();
        await page.getByLabel('다음 실행에도 규칙 적용').check();
        await expect(title).not.toBeChecked();
        await title.check();
        await quote.check();
        await title.uncheck();
        await page.getByText('Preview node instructions').click();
        const rule = await page.locator('ins').innerText();
        expect(rule).toContain('인용');
        expect(rule).not.toContain('제목');
        await btn('Save rule and approve').scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath('selection.png') });
        await btn('Save rule and approve').click();
        await expect
          .poll(async () => (await get('/workflows/' + flow.id)).version)
          .toBe(2);
        const expected = structuredClone(flow.definition);
        expected.steps[0].instructions += '\n\n' + rule;
        expect((await get('/workflows/' + flow.id)).definition).toEqual(
          expected,
        );
      } else {
        await page
          .getByLabel('승인할 수정본', { exact: true })
          .fill('# 일정\n\n> 금요일');
        await btn('Approve edits').click();
      }
      await expect
        .poll(async () => (await view()).summary.status)
        .toBe('completed');
      expect((await view()).summary.workflowVersion).toBe(workflowVersion);
      expect(calls.at(-1)).toBe('확인한다.');
      if (i === 3) expect(calls.at(-2)).toContain('인용');
      else expect(calls.at(-2)).toBe(base);
    }
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
