import { expect, test } from '@playwright/test';

test('document summary is shared across tabs and reloads only for the same run, file and body', async ({
  context,
  page,
}) => {
  const runId = '00000000-0000-4000-8000-000000000091';
  const otherRun = '00000000-0000-4000-8000-000000000092';
  const summary = {
    workflowId: '00000000-0000-4000-8000-000000000093',
    workflowVersion: 1,
    recordedAt: '2026-01-01T00:00:00.000Z',
    status: 'completed',
    provider: 'codex',
    cliVersion: '1.0.0',
  };
  const rows = [runId, otherRun].map((id) => ({
    ...summary,
    id,
    name: '문서 확인',
  }));
  await context.route('**/api/runs', (route) => route.fulfill({ json: rows }));
  await context.route('**/api/runs/*/view', (route) =>
    route.fulfill({
      json: {
        summary: { ...summary, id: route.request().url().split('/').at(-2) },
        results: ['first.md', 'second.md'],
        gate: null,
        note: null,
        stepId: null,
      },
    }),
  );
  let body = '본문 A';
  await context.route('**/api/runs/*/results/*.md', (route) =>
    route.fulfill({ body }),
  );
  let calls = 0;
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  let fail = false;
  await context.route('**/api/editor-chat', async (route) => {
    calls++;
    await wait;
    if (fail) return route.fulfill({ status: 422, json: { error: 'quota' } });
    return route.fulfill({
      json: {
        answer: '요약 ' + route.request().postDataJSON().context,
        replacement: '',
      },
    });
  });
  const other = await context.newPage();
  const url = (id: string, file: string) => '/#/runs/' + id + '?file=' + file;
  const open = async (tab: typeof page) =>
    tab.getByRole('button', { name: 'AI summary', exact: true }).click();
  const result = (tab: typeof page) =>
    tab.getByRole('region', { name: 'AI summary' }).getByRole('status');
  await Promise.all([
    page.goto(url(runId, 'first.md')),
    other.goto(url(runId, 'first.md')),
  ]);
  await Promise.all([open(page), open(other)]);
  release();
  for (const tab of [page, other])
    await expect(result(tab)).toHaveText('요약 본문 A');
  expect(calls).toBe(1);
  await page.reload();
  await open(page);
  await expect(result(page)).toHaveText('요약 본문 A');
  expect(calls).toBe(1);

  body = '본문 B';
  fail = true;
  await page.reload();
  await open(page);
  await expect(
    page.getByRole('button', { name: 'Retry', exact: true }),
  ).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(result(page)).toHaveText('요약 본문 B');
  expect(calls).toBe(3);

  body = '본문 A';
  await page.reload();
  await open(page);
  await expect(result(page)).toHaveText('요약 본문 A');
  expect(calls).toBe(3);
  for (const [id, file] of [
    [runId, 'second.md'],
    [otherRun, 'first.md'],
  ] as const) {
    await page.goto(url(id, file));
    await expect(
      page.getByRole('heading', { name: file, exact: true }),
    ).toBeVisible();
    await open(page);
    await expect(result(page)).toHaveText('요약 본문 A');
  }
  expect(calls).toBe(5);
});
