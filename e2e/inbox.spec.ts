import { expect, test } from '@playwright/test';

test('Inbox opens approvals and questions and returns to the queue after a decision', async ({
  page,
}) => {
  const flow = '00000000-0000-4000-8000-000000000081';
  const common = {
    workflowId: flow,
    workflowVersion: 1,
    recordedAt: '2026-12-01T00:00:00.000Z',
    status: 'waiting',
  };
  const approval = {
    ...common,
    id: '00000000-0000-4000-8000-000000000082',
    name: '승인할 플로우',
    gateKind: 'review',
  };
  const nextSession = {
    ...approval,
    id: '00000000-0000-4000-8000-000000000085',
    name: '다음 회차 플로우',
    gateStartsNextSession: true,
  };
  const question = {
    ...common,
    id: '00000000-0000-4000-8000-000000000083',
    name: '답할 플로우',
    gateKind: 'question',
  };
  const quota = {
    ...approval,
    id: '00000000-0000-4000-8000-000000000084',
    name: '한도 대기 플로우',
    quotaRetryAt: Date.now() + 900000,
  };
  let approved = false;
  const view = (id: string, done: boolean) => ({
    summary: {
      ...common,
      id,
      status: done ? 'completed' : 'waiting',
      provider: 'codex',
      cliVersion: '1.0.0',
    },
    stepId: done ? null : id === approval.id ? 'review' : 'draft',
    note: null,
    results:
      id === nextSession.id
        ? ['draft.md', 'handoff.md']
        : id === approval.id
          ? ['draft.md']
          : [],
    gate: done
      ? null
      : id === approval.id
        ? { id, kind: 'review', text: '초안을 확인하세요.' }
        : id === nextSession.id
          ? {
              id,
              kind: 'review',
              startNextSession: true,
              text: '인계를 확인하세요.',
            }
          : { id, kind: 'question', text: '누가 이 문서를 읽나요?' },
  });
  await page.route('**/api/runs', (route) =>
    route.fulfill({
      json: [
        approved
          ? { ...approval, status: 'completed', gateKind: undefined }
          : approval,
        nextSession,
        question,
        quota,
      ],
    }),
  );
  await page.route('**/api/runs/*/view', (route) => {
    const id = route.request().url().split('/').at(-2)!;
    return route.fulfill({ json: view(id, approved && id === approval.id) });
  });
  await page.route('**/api/runs/*/results/draft.md', (route) =>
    route.fulfill({ body: '승인 대상 Markdown' }),
  );
  await page.route('**/api/runs/*/results/handoff.md', (route) =>
    route.fulfill({
      body: '# 다음 회차 계획\n\n' + '계획 상세\n\n'.repeat(100),
    }),
  );
  await page.route('**/api/runs/*/decision', async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      decision: 'accept',
      gateId: approval.id,
    });
    approved = true;
    await route.fulfill({ json: view(approval.id, true) });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/inbox');
  const list = page.getByRole('navigation', { name: 'Pending items' });
  await expect(list.getByRole('link')).toHaveCount(3);
  await expect(list.getByRole('link', { name: /승인할 플로우/ })).toContainText(
    '문서 승인 대기',
  );
  await expect(
    list.getByRole('link', { name: /다음 회차 플로우/ }),
  ).toContainText('다음 회차 승인 대기');
  await list.getByRole('link', { name: /승인할 플로우/ }).press('Enter');
  await expect(
    list.getByRole('link', { name: /승인할 플로우/ }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(
    page.getByText('승인 대상 Markdown', { exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Approve and continue', exact: true })
    .click();
  await expect(page).toHaveURL(/#\/inbox$/);
  await expect(list.getByRole('link')).toHaveCount(2);
  await list.getByRole('link', { name: /다음 회차 플로우/ }).click();
  const start = page.locator('#run-documents').getByRole('button', {
    name: 'Approve and start next session',
  });
  await expect(start).toBeEnabled();
  await expect(start).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#run-inspector')).toBeHidden();
  await page.getByRole('button', { name: 'Documents', exact: true }).click();
  await page.getByRole('button', { name: 'draft.md', exact: true }).click();
  await expect(start).toBeDisabled();
  await expect(page).toHaveURL(/#\/inbox\/.+file=draft.md$/);
  await page.getByRole('button', { name: 'View next session plan' }).click();
  await expect(start).toBeEnabled();
  await expect(
    page.getByRole('link', { name: 'Open in Runs' }),
  ).toHaveAttribute('href', '#/runs/' + nextSession.id + '?file=handoff.md');
  await page.getByRole('link', { name: 'Back to Inbox' }).click();
  await page.setViewportSize({ width: 320, height: 780 });
  await list.getByRole('link', { name: /답할 플로우/ }).click();
  await expect(
    page.getByText('누가 이 문서를 읽나요?', { exact: true }),
  ).toBeVisible();
  await expect(list).toBeHidden();
  await page.getByRole('link', { name: 'Back to Inbox' }).click();
  await expect(list.getByRole('link', { name: /답할 플로우/ })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
