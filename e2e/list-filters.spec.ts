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
  const location = library.getByRole('combobox', { name: '플로우 위치' });
  await expect(location).toBeVisible();
  expect((await location.boundingBox())!.width).toBeLessThan(180);
  const project = library.getByRole('combobox', { name: 'Project filter' });
  await expect(project).toBeVisible();
  expect(
    await project.evaluate((el) =>
      parseFloat(getComputedStyle(el).paddingInlineStart),
    ),
  ).toBeGreaterThanOrEqual(26);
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

test('workspace search and sidebar keep the New Flow draft while navigating', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/new');
  const field = page.getByRole('textbox', { name: 'Message', exact: true });
  const draft = '다음 회차에서 이전 결과와 비교해 줘';
  await field.fill(draft);
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(
    page.getByRole('link', { name: 'Settings', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('searchbox', {
    name: 'Search pages and flows',
  });
  await expect(search).toBeFocused();
  await search.fill('Settings');
  await search.press('Enter');
  await expect(page).toHaveURL(/#\/settings$/);
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await page.getByRole('button', { name: 'Start a new Flow' }).click();
  await expect(field).toHaveValue(draft);
  await page.getByRole('button', { name: 'Search workspace' }).click();
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue(draft);
});
