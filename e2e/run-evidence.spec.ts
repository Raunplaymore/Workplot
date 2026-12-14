import { expect, test } from '@playwright/test';

const records = [
  ['held', '변경 보류'],
  ['held', '변경 보류'],
  ['verified', '격리 검증 통과'],
  ['unchanged', '변경 없음'],
  ['', ''],
] as const;

for (const width of [1440, 390]) {
  test(`Runs links each isolated verdict to its own evidence at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const runs = records.map((_, i) => ({
      id: '00000000-0000-4000-8000-00000000009' + i,
      workflowId: '00000000-0000-4000-8000-000000000080',
      workflowVersion: 1,
      recordedAt: '2026-12-01T00:00:00.000Z',
      status: 'completed',
    }));
    await page.route('**/api/runs', (route) =>
      route.fulfill({
        json: runs.map((run, i) => ({ ...run, name: '검토 ' + i })),
      }),
    );
    for (const [i, [status, label]] of records.entries()) {
      const run = runs[i]!;
      const file = 'check' + i + '.md';
      const root = '**/api/runs/' + run.id;
      await page.route(root + '/view', (route) =>
        route.fulfill({
          json: {
            summary: { ...run, provider: 'codex', cliVersion: '1.0.0' },
            gate: null,
            note: null,
            stepId: null,
            results: [file, 'last.md'],
            ...(status && { uiOutcomes: [{ file, status }] }),
          },
        }),
      );
      for (const name of [file, 'last.md'])
        await page.route(root + '/results/' + name, (route) =>
          route.fulfill({
            contentType: 'text/plain',
            body: '검증 문서 ' + i + ' ' + name,
          }),
        );
      await page.goto('/#/runs/' + run.id + '?file=last.md');
      const paper = page.locator('[data-markdown-body]').first();
      await expect(paper).toContainText('검증 문서 ' + i + ' last.md');
      const inspector = page.locator('#run-inspector');
      if (!(await inspector.isVisible()))
        await page
          .getByRole('button', { name: 'Run details', exact: true })
          .click();
      await expect(inspector).toBeVisible();
      const outcome = inspector.locator('[data-outcome]');
      if (!status) {
        await expect(outcome).toHaveCount(0);
        continue;
      }
      await expect(outcome).toHaveAttribute('data-outcome', status);
      await expect(outcome).toContainText(label);
      if (status === 'verified')
        await expect(outcome).toContainText('프로젝트 반영은 별도');
      const link = outcome.getByRole('button', { name: file, exact: true });
      if (i % 2 === 0) await link.press('Enter');
      else await link.click();
      await expect(paper).toContainText('검증 문서 ' + i + ' ' + file);
    }
  });
}
