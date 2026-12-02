import { expect, test } from '@playwright/test';
import definition from '../qa/workflow.json' with { type: 'json' };

test('resumes the first unanswered chat message after a reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await page.route('**/api/tools', (route) =>
    route.fulfill({
      json: [
        {
          id: 'codex',
          status: 'detected',
          version: '0.166.0',
          authentication: 'unchecked',
        },
      ],
    }),
  );
  const prompt = '매주 영업 기록을 정리해 줘.';
  const next = '공유 전에 내가 먼저 볼게.';
  const requests: { role: string; text: string }[][] = [];
  let releaseFirst!: () => void;
  const first = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  await page.route('**/api/flow-chat', async (route) => {
    requests.push(route.request().postDataJSON().history);
    if (requests.length === 1) {
      await first;
      await route.abort().catch(() => {});
      return;
    }
    await route.fulfill({
      json: {
        answer: '영업 기록과 공유 전에 확인할 기준을 정할까요?',
        method: null,
      },
    });
  });

  try {
    await page.goto('/');
    await expect(page).toHaveURL(/#\/new$/);
    const input = page.getByRole('textbox', { name: 'Message', exact: true });
    const send = page.getByRole('button', { name: 'Send message' });
    const thread = page.getByRole('log', { name: 'Conversation' });
    const userMessage = thread.locator('[data-speaker="user"]');
    const retry = thread.getByRole('button', { name: 'Retry reply' });

    await input.fill(prompt);
    await page.getByRole('link', { name: 'Library', exact: true }).click();
    await expect(page.getByRole('searchbox')).toBeVisible();
    await page.goBack();
    await expect(input).toHaveValue(prompt);
    await page.reload();
    await expect(input).toHaveValue(prompt);
    expect(requests).toHaveLength(0);
    await send.click();
    await expect.poll(() => requests.length).toBe(1);
    await expect(page.getByText('답변 작성 중…')).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => sessionStorage.getItem('workplot.newFlowChat.v1')),
      )
      .toContain(prompt);
    await page.reload();
    releaseFirst();

    await expect(userMessage).toContainText(prompt);
    await expect(retry).toBeEnabled();
    await expect(input).toHaveValue('');
    expect(requests).toHaveLength(1);
    await input.fill(next);
    await retry.click();

    await expect(thread.locator('[data-speaker="assistant"]')).toContainText(
      '영업 기록과 공유 전에 확인할 기준을 정할까요?',
    );
    await expect(userMessage).toHaveCount(1);
    await expect(input).toHaveValue(next);
    await expect(retry).toHaveCount(0);
    const create = page.getByRole('button', {
      name: 'Create Flow',
      exact: true,
    });
    await expect(create).toBeEnabled();
    await page.reload();
    await expect(input).toHaveValue(next);
    expect(requests).toEqual([
      [{ role: 'user', text: prompt }],
      [{ role: 'user', text: prompt }],
    ]);
    await page.route('**/api/workflow-proposals', (route) =>
      route.fulfill({ json: { kind: 'proposal', definition } }),
    );
    await create.click();
    await expect(page).toHaveURL(/#\/design$/);
    await expect(
      page.getByText('Unsaved changes', { exact: true }).first(),
    ).toBeVisible();
  } finally {
    releaseFirst();
  }
});

for (const width of [390, 1440]) {
  test(
    'turns a reviewed chat result into a reusable Flow at ' + width + 'px',
    async ({ page }) => {
      await page.setViewportSize({ width, height: 850 });
      await page.route('**/api/tools', (route) =>
        route.fulfill({
          json: [
            {
              id: 'codex',
              status: 'detected',
              version: '0.166.0',
              authentication: 'unchecked',
            },
          ],
        }),
      );
      const method = {
        name: '회의 결정 요약',
        instructions: '새 회의 자료에서 결정과 담당자를 정리하세요.',
        review: true,
      };
      const revised = {
        ...method,
        instructions:
          method.instructions + ' 담당자가 없는 결정을 따로 묶으세요.',
      };
      const note =
        '회의: 금요일 배포. 민아 담당. 공지는 담당자 미정. 결정과 담당자만 정리하고 내가 검토할게.';
      const correction = '담당자가 없는 결정은 따로 묶어 줘.';
      const first = '- 금요일 배포 — 민아\n- 공지 — 담당 미정';
      const second = '## 결정\n- 금요일 배포 — 민아\n\n## 담당 미정\n- 공지';
      let writes = 0;
      let savedId = '';
      await page.route('**/api/flow-chat/methods/*', async (route) => {
        writes++;
        expect(route.request().postDataJSON()).toEqual(revised);
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        const record = await response.json();
        expect(record.definition.input).toBeUndefined();
        expect(
          record.definition.steps.map((step: { kind: string }) => step.kind),
        ).toEqual(['task', 'review']);
        expect(record.definition.steps[0].instructions).toBe(
          revised.instructions,
        );
        expect(JSON.stringify(record.definition)).not.toContain('민아');
        if (writes === 1) {
          savedId = record.id;
          await route.abort();
        } else {
          expect(record.id).toBe(savedId);
          await route.fulfill({ response });
        }
      });
      await page.route('**/api/flow-chat', (route) => {
        const { history, previousMethod } = route.request().postDataJSON();
        if (history.length === 1) {
          expect(history[0].text).toBe(note);
          expect(previousMethod).toBeNull();
          return route.fulfill({ json: { answer: first, method } });
        }
        expect(history.map((m: { text: string }) => m.text)).toEqual([
          note,
          first,
          correction,
        ]);
        expect(previousMethod).toEqual(method);
        return route.fulfill({ json: { answer: second, method: revised } });
      });
      await page.goto('/#/new');
      const input = page.getByRole('textbox', { name: 'Message', exact: true });
      await input.fill(note);
      await input.press('Enter');
      const results = page.getByRole('region', { name: 'Result', exact: true });
      await expect(results).toHaveCount(1);
      await expect(results.first().getByRole('listitem').first()).toHaveText(
        '금요일 배포 — 민아',
      );
      await input.fill(correction);
      await input.press('Enter');
      await expect(
        results.last().getByRole('heading', { name: '담당 미정' }),
      ).toBeVisible();
      await page.reload();
      const create = page.getByRole('button', {
        name: 'Create Flow',
        exact: true,
      });
      await expect(create).toHaveCount(1);
      await expect(
        page.getByRole('button', { name: 'Save as Flow' }),
      ).toHaveCount(0);
      expect(writes).toBe(0);
      await create.click();
      await expect(page.getByRole('alert')).toBeVisible();
      await create.click();
      const library = results
        .last()
        .getByRole('link', { name: 'Open in Library' });
      await expect(library).toHaveAttribute('href', '#/library/' + savedId);
      await page.reload();
      await expect(create).toHaveCount(0);
      await library.click();
      await expect(
        page.getByRole('heading', { name: method.name, exact: true }),
      ).toBeVisible();
      expect(writes).toBe(2);
    },
  );
}
