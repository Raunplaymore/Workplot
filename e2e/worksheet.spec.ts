import { expect, test } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildApp } from '../apps/server/src/app.js';

test('a pending worksheet keeps the draft, previews it and sends only the confirmed answers to the next task', async ({
  page,
}, info) => {
  const root = await mkdtemp(join(tmpdir(), 'workplot-worksheet-'));
  const source =
    '# 설계 문제 정의서\n\n## 작성 안내\n\n사용자와 문제 상황, 첫 버전의 범위를 적으세요.\n\n## 학습자 답안\n\n[미제출]\n\n- 사용자 — __________\n- 문제 상황 — __________\n- MVP 범위 — 포함 __________ / 제외 __________\n';
  const calls: string[] = [];
  const dest = { root: join(root, 'skills'), port: 0 };
  const app = await buildApp(
    join(root, 'qa.sqlite'),
    resolve('apps/web/dist'),
    undefined,
    {
      ready: async () => '0.166.0',
      write: async (prompt) => {
        calls.push(prompt);
        return {
          kind: 'document',
          text: calls.length === 1 ? source : '검토 완료',
        };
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
    const flow = await page.request.post(url + '/api/workflows', {
      headers,
      data: {
        name: '문제 정의서 검토',
        input: '업무 사례',
        steps: [
          {
            id: 'brief',
            kind: 'task',
            title: '문제 정의서',
            agent: 'codex',
            instructions: '답안 양식을 만드세요.',
            position: { x: 0, y: 0 },
          },
          {
            id: 'review',
            kind: 'review',
            title: '답안 제출',
            position: { x: 160, y: 0 },
          },
          {
            id: 'evaluate',
            kind: 'task',
            title: '답안 평가',
            agent: 'codex',
            instructions: '제출된 답안을 검토하세요.',
            position: { x: 320, y: 0 },
          },
        ],
        links: [
          { from: 'brief', to: 'review' },
          { from: 'review', to: 'evaluate' },
        ],
      },
    });
    expect(flow.ok()).toBe(true);
    const saved = await flow.json();
    const id = crypto.randomUUID();
    const start = await page.request.post(url + '/api/runs', {
      headers,
      data: { id, workflowId: saved.id, workflowVersion: saved.version },
    });
    expect(start.ok()).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(url + '/#/runs/' + id);
    const decisions: string[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/decision') && r.method() === 'POST')
        decisions.push(r.postData()!);
    });
    const user = page.getByRole('textbox', { name: '사용자', exact: true });
    await page.getByRole('button', { name: 'Start writing' }).press('Enter');
    await expect(user).toBeFocused();
    await user.fill('야간 품절을 처리하는 매장 담당자');
    await page.reload();
    await expect(user).toHaveValue('야간 품절을 처리하는 매장 담당자');
    await page.getByRole('button', { name: 'Next empty field' }).click();
    const problem = page.getByRole('textbox', { name: '문제 상황' });
    await expect(problem).toBeFocused();
    await problem.fill('품절된 상품에 주문이 들어온다.');
    await page.keyboard.press('Tab');
    const inside = page.getByRole('textbox', { name: 'MVP 범위 · 포함' });
    await expect(inside).toBeFocused();
    await inside.fill('품절 알림');
    await page
      .getByRole('textbox', { name: 'MVP 범위 · 제외' })
      .fill('발주 자동화');
    await page.getByRole('button', { name: 'View brief' }).click();
    const brief = page.getByRole('dialog');
    await expect(brief).toContainText('[미제출]');
    await expect(brief.getByRole('button', { name: 'Close' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(brief).toBeHidden();
    await page.getByRole('button', { name: 'Review answers' }).press('Enter');
    const review = page.getByRole('region', { name: '제출할 답안 확인' });
    await expect(review).toContainText('품절 알림');
    await expect(
      review.getByRole('heading', { name: '제출할 답안 확인' }),
    ).toBeFocused();
    await review.getByRole('button', { name: 'Edit answers' }).press('Enter');
    await inside.fill('담당자에게 품절 알림');
    await page.getByRole('button', { name: 'Review answers' }).click();
    expect(decisions).toHaveLength(0);
    expect(calls).toHaveLength(1);
    await expect(
      page.getByRole('button', { name: 'Approve and continue' }),
    ).toHaveCount(0);
    await page.screenshot({
      path: info.outputPath('worksheet-review-mobile.png'),
    });
    await page.route(
      '**/decision',
      (route) =>
        route.fulfill({ status: 503, json: { error: 'Temporary failure' } }),
      { times: 1 },
    );
    await review.getByRole('button', { name: 'Submit answers' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(review).toContainText('담당자에게 품절 알림');
    await review.getByRole('button', { name: 'Submit answers' }).click();
    await expect.poll(() => calls.length).toBe(2);
    const answered = (
      await page.request.get(url + '/api/runs/' + id + '/results/brief.md')
    ).text();
    const expected = source
      .replace('[미제출]', '[제출]')
      .replace(
        '사용자 — __________',
        '사용자 — 야간 품절을 처리하는 매장 담당자',
      )
      .replace(
        '문제 상황 — __________',
        '문제 상황 — 품절된 상품에 주문이 들어온다.',
      )
      .replace(
        '포함 __________ / 제외 __________',
        '포함 담당자에게 품절 알림 / 제외 발주 자동화',
      );
    expect((await answered).trim()).toBe(expected.trim());
    expect(JSON.parse(calls[1]!).priorDocument.trim()).toBe(expected.trim());
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
