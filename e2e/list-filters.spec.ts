import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('filters saved flows and runs using list summaries, preserving the filters on reload', async ({
  page,
}) => {
  const savedAt = '2026-01-01T00:00:00.000Z';
  const flows = ['QA', 'Tools'].map((projectName, i) => ({
    id: randomUUID(),
    name: projectName + ' 화면 검토',
    version: 1,
    favorite: !i,
    savedAt,
    goal: '',
    projectName,
    structure: ['task', 'review'],
  }));
  const rows = flows.map((flow, i) => ({
    id: randomUUID(),
    workflowId: flow.id,
    workflowVersion: 1,
    name: '검토 요청',
    flowName: flow.name,
    projectName: flow.projectName,
    recordedAt: savedAt,
    status: i ? 'completed' : 'failed',
    progress: { completed: i ? 2 : 0, total: 2 },
  }));
  await page.route('**/api/library', (route) => route.fulfill({ json: flows }));
  await page.route('**/api/runs', (route) => route.fulfill({ json: rows }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/library');
  const library = page.getByRole('region', { name: 'Flows', exact: true });
  await library.getByRole('button', { name: 'Starred 1' }).click();
  await expect(
    library.getByRole('img', { name: '2단계 · 작업 → 검토' }),
  ).toBeVisible();
  await expect(
    library.getByRole('link', { name: '최근 실행 실패 로그 열기' }),
  ).toHaveAttribute('href', '#/runs/' + rows[0]!.id + '/log');
  await page.reload();
  await expect(
    library.getByRole('button', { name: 'Starred 1' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/#/runs');
  const list = page.getByRole('region', { name: '실행 현황' });
  await list.getByRole('button', { name: 'Failed 1' }).click();
  await expect(
    list.getByRole('img', { name: '2단계 중 0단계 완료' }),
  ).toBeVisible();
  await list.getByRole('searchbox').fill('Tools 화면');
  await list.getByRole('button', { name: 'Completed 1' }).click();
  await list.getByLabel('Project filter').selectOption('Tools');
  await page.reload();
  await expect(list.getByRole('searchbox')).toHaveValue('Tools 화면');
  await expect(list.getByLabel('Project filter')).toHaveValue('Tools');
  await expect(
    list.getByRole('link', { name: '검토 요청 v1' }),
  ).toHaveAttribute('href', '#/runs/' + rows[1]!.id);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    list.getByRole('img', { name: '2단계 중 2단계 완료' }),
  ).toBeVisible();
});
