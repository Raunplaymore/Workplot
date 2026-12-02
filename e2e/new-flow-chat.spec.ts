import { expect, test } from '@playwright/test';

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
  await page.route('**/api/editor-chat', async (route) => {
    requests.push(route.request().postDataJSON().messages);
    if (requests.length === 1) {
      await first;
      await route.abort().catch(() => {});
      return;
    }
    await route.fulfill({
      json: {
        answer: '영업 기록과 공유 전에 확인할 기준을 정할까요?',
        replacement: '',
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
    await expect(
      page.getByRole('button', { name: 'Create Flow' }),
    ).toBeEnabled();
    await page.reload();
    await expect(input).toHaveValue(next);
    expect(requests).toEqual([
      [{ role: 'user', text: prompt }],
      [{ role: 'user', text: prompt }],
    ]);
  } finally {
    releaseFirst();
  }
});
