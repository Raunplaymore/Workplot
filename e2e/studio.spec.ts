import { expect, test } from '@playwright/test';

test('tool detection shows partial availability without enabling work', async ({
  page,
}) => {
  await page.route('**/api/tools', (route) =>
    route.fulfill({
      json: [
        {
          id: 'claude',
          status: 'detected',
          version: '2.1.293',
          authentication: 'unchecked',
        },
        {
          id: 'codex',
          status: 'not_found',
          version: null,
          authentication: 'unchecked',
        },
      ],
    }),
  );
  await page.goto('/');
  await page
    .getByText('Agent tools', { exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page.getByText('설치 확인 · 2.1.293')).toBeVisible();
  await expect(page.getByText('서버에서 찾지 못함')).toBeVisible();
  await expect(page.getByText('로그인 미확인', { exact: true })).toHaveCount(2);
  await page.getByRole('link', { name: 'Editor', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Run task · connecting' }),
  ).toBeDisabled();
});

for (const width of [1440, 390]) {
  test(`실행 현황에서 Codex 상태 바로 열기 (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/api/tools', (route) =>
      route.fulfill({
        json: [
          {
            id: 'codex',
            status: 'not_found',
            version: null,
            authentication: 'unchecked',
          },
        ],
      }),
    );
    const runStarts: string[] = [];
    page.on('request', (request) => {
      if (
        request.method() === 'POST' &&
        new URL(request.url()).pathname === '/api/runs'
      ) {
        runStarts.push(request.url());
      }
    });
    await page.goto('/#/runs');
    await expect(
      page.getByRole('button', { name: 'Start with a goal' }),
    ).toHaveCount(0);
    const panel = page.getByRole('region', { name: '내 에이전트 도구' });
    await expect(panel).toBeHidden();
    const shortcut = page.getByRole('button', { name: 'Check Codex setup' });
    const workspace = page.getByRole('main');
    const scrollTop = await workspace.evaluate((element) => element.scrollTop);
    if (width === 390) {
      await shortcut.focus();
      await page.keyboard.press('Enter');
    } else {
      await shortcut.click();
    }
    const status = panel.getByText('서버에서 찾지 못함');
    await expect(status).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('listitem')).toBeFocused();
    const bounds = await panel.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);

    const summary = page.locator('summary').filter({ hasText: 'Agent tools' });
    await summary.click();
    await expect(panel).toBeHidden();
    await expect(summary).toBeFocused();
    expect(await workspace.evaluate((element) => element.scrollTop)).toBe(
      scrollTop,
    );
    expect(runStarts).toEqual([]);
  });
}

test('the built workspace connects to the local server without pretending to run an agent', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/#/runs');
  await expect(
    page.getByRole('heading', { name: '플로우 대시보드' }),
  ).toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: '로컬 서버' }),
  ).toHaveText('로컬 서버 연결됨');
  await page.getByRole('link', { name: 'Editor', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(1);
  await expect(page.locator('.react-flow__node')).toContainText('AI 작업');
  await expect(
    page.getByRole('button', { name: 'Run task · connecting' }),
  ).toBeDisabled();
  await page.reload();
  await expect(
    page.getByRole('status').filter({ hasText: '로컬 서버' }),
  ).toHaveText('로컬 서버 연결됨');
  expect(errors).toEqual([]);
});

test('the status bar reconnects without discarding the editor draft or reloading', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  let available = false;
  await page.route('**/api/health', (route) =>
    available ? route.continue() : route.fulfill({ status: 503, body: '{}' }),
  );
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('status')).toHaveText(
    '로컬 서버에 연결할 수 없음',
  );
  await page.getByRole('link', { name: 'Editor', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Run task · connecting' }),
  ).toBeDisabled();
  const prompt = page.getByRole('textbox', { name: 'Prompt', exact: true });
  await prompt.fill('연결을 복구해도 보존할 지침');
  let reloads = 0;
  page.on('load', () => reloads++);
  available = true;
  await footer.getByRole('button', { name: 'Reconnect' }).press('Enter');
  await expect(footer.getByRole('status')).toHaveText('로컬 서버 연결됨');
  await expect(footer.getByRole('button', { name: 'Reconnect' })).toBeHidden();
  await expect(prompt).toHaveValue('연결을 복구해도 보존할 지침');
  expect(reloads).toBe(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test('390px 실행 목록에서 완료 상태와 결과 열기가 한 줄로 표시된다', async ({
  page,
}) => {
  const id = '00000000-0000-4000-8000-000000000001';
  await page.route('**/api/runs', (route) =>
    route.fulfill({
      json: [
        {
          id,
          workflowId: '00000000-0000-4000-8000-000000000002',
          workflowVersion: 1,
          recordedAt: '2026-01-01T00:00:00.000Z',
          status: 'completed',
          name: '문서 전환 검증',
        },
      ],
    }),
  );
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/#/runs');
  const result = page.getByRole('button', {
    name: /^View results · 문서 전환 검증/,
  });
  const row = page.getByRole('row').filter({ has: result });
  for (const label of [row.getByText('완료', { exact: true }), result]) {
    await expect(label).toBeVisible();
    const lines = await label.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set(
        Array.from(range.getClientRects(), (r) => Math.round(r.top)),
      ).size;
    });
    expect(lines).toBe(1);
  }
  const fits = await row.evaluate((el) => {
    const table = el.closest('table')!;
    const box = table.getBoundingClientRect();
    return (
      box.left >= 0 &&
      box.right <= innerWidth + 1 &&
      table.parentElement!.scrollWidth === table.parentElement!.clientWidth
    );
  });
  expect(fits).toBe(true);
});

test('실행 목록에서 세션 묶음을 유지한 채 페이지와 표시 개수를 변경한다', async ({
  page,
}) => {
  const uuid = (i: number) =>
    '00000000-0000-4000-8000-' + String(i).padStart(12, '0');
  const rows = Array.from({ length: 105 }, (_, i) => ({
    id: uuid(i),
    workflowId: uuid(200),
    workflowVersion: 1,
    recordedAt: '2026-01-01T00:00:00.000Z',
    status: i < 30 ? 'running' : i < 61 ? 'waiting' : 'completed',
    name: '기록 ' + i,
    ...(i === 0 && { previousSessionId: uuid(104) }),
  }));
  await page.route('**/api/runs', (route) => route.fulfill({ json: rows }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/runs');
  const table = page.locator('tbody tr'),
    size = page.getByLabel('페이지당 실행 개수'),
    next = page.getByLabel('Next page'),
    prev = page.getByLabel('Previous page');
  await expect(table).toHaveCount(30);
  await expect(prev).toBeDisabled();
  await table.first().getByText('Previous sessions').click();
  await expect(table.first().getByRole('link')).toHaveAttribute(
    'href',
    '#/runs/' + uuid(104),
  );
  await next.click();
  await expect(table.first()).toContainText('기록 30');
  await size.selectOption('50');
  await expect(table).toHaveCount(50);
  await next.click();
  await next.click();
  await expect(table).toHaveCount(4);
  await expect(next).toBeDisabled();
  await prev.click();
  await expect(table.first()).toContainText('기록 50');
  await size.selectOption('30');
  await page.getByRole('button', { name: /Running/ }).click();
  await expect(table).toHaveCount(30);
  await expect(
    page.getByRole('navigation', { name: '실행 목록 페이지' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: /Awaiting input/ }).click();
  await expect(table).toHaveCount(30);
  await expect(table.first()).toContainText('기록 30');
  await next.click();
  await expect(table).toHaveCount(1);
  await expect(table.first()).toContainText('기록 60');
  await size.selectOption('50');
  await expect(table).toHaveCount(31);
  await expect(size).toHaveValue('50');
  await expect(next).toBeDisabled();
  await page.getByRole('button', { name: /All runs/ }).click();
  await size.selectOption('100');
  await expect(table).toHaveCount(100);
  await page.reload();
  await expect(size).toHaveValue('100');
  await expect(table).toHaveCount(100);
  await next.click();
  await expect(table).toHaveCount(4);
  await expect(next).toBeDisabled();
});

for (const width of [390, 1280]) {
  test(`${width}px 활성 세션과 실행 목록에서 대기 유형을 확인하고 해당 상세를 연다`, async ({
    page,
  }) => {
    const rows = [
      {
        name: '기록 1',
        gateKind: 'question',
        expectedStatus: '답변 대기',
        action: 'Open question',
      },
      {
        name: '기록 2',
        gateKind: 'review',
        expectedStatus: '승인 대기',
        action: 'Open review',
      },
      {
        name: '기록 3',
        expectedStatus: '사용자 확인 대기',
        action: 'View pending step',
      },
    ].map(({ expectedStatus, action, ...row }, index) => ({
      expectedStatus,
      action,
      row: {
        ...row,
        id: '00000000-0000-4000-8000-00000000000' + (index + 1),
        workflowId: '00000000-0000-4000-8000-000000000010',
        workflowVersion: 1,
        recordedAt: '2026-01-01T00:00:00.000Z',
        status: 'waiting',
        occupiesSlot: index !== 0,
      },
    }));
    let detailReads = 0;
    const responses = rows.map(({ row }) => row);
    await page.route('**/api/runs', (route) =>
      route.fulfill({
        json: [
          {
            ...responses[0],
            name: '실행 중인 작업',
            status: 'running',
            occupiesSlot: true,
            gateKind: undefined,
            id: '00000000-0000-4000-8000-000000000009',
          },
          ...responses,
        ],
      }),
    );
    for (const { name, gateKind, ...summary } of responses) {
      await page.route(`**/api/runs/${summary.id}/view`, (route) => {
        detailReads++;
        return route.fulfill({
          json: {
            summary: {
              id: summary.id,
              workflowId: summary.workflowId,
              workflowVersion: summary.workflowVersion,
              recordedAt: summary.recordedAt,
              status: summary.status,
              provider: 'codex',
              cliVersion: '1.0.0',
            },
            stepId: 'stage',
            note: null,
            results: [],
            gate: gateKind
              ? { id: summary.id, kind: gateKind, text: name + '의 대기 내용' }
              : null,
          },
        });
      });
    }

    const { workflowId, recordedAt } = responses[0]!;
    await page.route(`**/api/workflows/${workflowId}/versions/1*`, (route) =>
      route.fulfill({
        json: {
          id: workflowId,
          version: 1,
          savedAt: recordedAt,
          definition: {
            name: '검사용 워크플롯',
            steps: [
              {
                id: 'stage',
                kind: 'task',
                title: '자료 확인',
                instructions: '검사용 자료를 확인한다.',
                position: { x: 0, y: 0 },
              },
              {
                id: 'again',
                kind: 'review',
                title: '다음 회차',
                startNextSession: true,
                position: { x: 200, y: 0 },
              },
            ],
            links: [{ from: 'stage', to: 'again' }],
          },
        },
      }),
    );
    const outgoing: string[] = [];
    await page.route('**/api/runs/*/session-requests', (route) => {
      const request = route.request();
      if (request.method() === 'POST')
        outgoing.push(request.postDataJSON().text);
      return route.fulfill({
        json: {
          runId: request.url().split('/').at(-2),
          round: 2,
          incoming: [],
          outgoing,
        },
      });
    });
    await page.route('**/api/runs/*/delivery', (route) =>
      route.fulfill({ json: { receipts: [] } }),
    );
    await page.route('**/api/runs/*/delegation', (route) =>
      route.fulfill({
        json: {
          enabled: true,
          used: 6,
          note: '',
          score: null,
          checks: [],
          config: {
            goal: '실행 현황 개선',
            criteria: ['상태 확인'],
            target: 100,
            maxSessions: null,
            until: '2026-11-24T07:00:00.000Z',
          },
        },
      }),
    );

    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto('/#/runs');
    const rail = page.getByRole('navigation', { name: '작업공간' });
    await expect(rail.getByRole('link')).toHaveText([
      'Runs',
      'Library',
      'Editor',
      'Inbox',
    ]);
    await expect(rail.getByRole('link', { name: 'Runs' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(
      rail.getByRole('link', { name: 'Inbox', exact: true }),
    ).toHaveAccessibleDescription('확인 필요 2건');
    const cards = page
      .getByRole('region', { name: '진행 중인 워크플롯' })
      .getByRole('article');
    await expect(cards).toHaveCount(4);
    await expect(
      page.getByRole('heading', { name: '확인 필요 3' }),
    ).toBeInViewport();
    await expect(
      page.getByRole('heading', { name: '실행 및 대기 1' }),
    ).toBeVisible();
    const jump = page.getByRole('button', { name: 'Run list', exact: true });
    if (width === 390) {
      await expect(jump).toBeInViewport({ ratio: 1 });
      await rail.getByRole('link', { name: 'Inbox', exact: true }).focus();
      await page.keyboard.press('Tab');
      await expect(jump).toBeFocused();
      await expect(jump).toHaveCSS('outline-style', 'solid');
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/#\/runs$/);
      const list = page.getByRole('region', { name: 'Run list' });
      const title = list.getByRole('heading', { name: 'Run list' });
      const waiting = list.getByRole('button', { name: /Awaiting input/ });
      await expect(title).toBeFocused();
      await expect(title).toBeInViewport({ ratio: 1 });
      await expect(waiting).toBeInViewport({ ratio: 1 });
      await expect(waiting).toHaveAttribute('aria-pressed', 'false');
      await page.keyboard.press('Tab');
      await expect(
        list.getByRole('button', { name: /All runs/ }),
      ).toBeFocused();
    } else {
      await expect(jump).toBeHidden();
    }
    await expect(cards.last().getByRole('heading')).toHaveText(
      '실행 중인 작업',
    );
    const cardFor = (name: string) =>
      cards.filter({ has: page.getByRole('heading', { name, exact: true }) });
    const cardAction = (name: string, action: string) =>
      cardFor(name).getByRole('link', {
        name:
          (action === 'Open review' ? 'Review document' : action) + ' ' + name,
        exact: true,
      });
    for (const {
      row: { name },
      expectedStatus,
      action,
    } of rows) {
      const card = cardFor(name);
      await expect(card.getByRole('link')).toHaveCount(1);
      await expect(
        card.getByText(expectedStatus + ' · 자료 확인', { exact: true }),
      ).toBeVisible();
      const link = cardAction(name, action);
      await expect(link).toBeVisible();
      await expect(link).toHaveAccessibleDescription(
        expectedStatus + ' · 자료 확인',
      );
    }
    for (const {
      row: { id, name, gateKind },
      action,
    } of rows) {
      const link = cardAction(name, action);
      if (gateKind === 'review') {
        await cardAction('기록 1', 'Open question').focus();
        await page.keyboard.press('Tab');
        if (
          await cardFor('기록 1')
            .getByLabel('Session details', { exact: true })
            .evaluate((el) => el === document.activeElement)
        )
          await page.keyboard.press('Tab');
        await expect(link).toBeFocused();
        await expect(link).toHaveCSS('outline-style', 'solid');
        await page.keyboard.press('Enter');
      } else {
        await link.click();
      }
      await expect(page).toHaveURL(new RegExp('#/runs/' + id + '$'));
      if (id === responses[0]!.id) {
        const initialReads = detailReads;
        await expect
          .poll(() => detailReads - initialReads)
          .toBeGreaterThanOrEqual(3);
        const approval = page.getByRole('region', {
          name: '다음 세션 자동승인',
        });
        const details = page.getByRole('button', { name: 'Run details' });
        await expect(approval).toBeHidden();
        await details.press('Enter');
        await expect(approval).toHaveCount(1);
        await expect(
          page.getByRole('button', { name: 'Disable auto-approval' }),
        ).toHaveCount(1);
        const panel = page.getByRole('region', { name: '다음 회차 요청' });
        await panel
          .getByLabel('3회차 계획에 참고할 내용')
          .fill('승인 대기 화면을 살펴봐 주세요.');
        await panel.getByRole('button', { name: 'Submit request' }).click();
        await expect(panel.getByRole('status')).toHaveText(
          '3회차 계획에 참고하도록 저장했습니다.',
        );
        await expect(panel.getByRole('listitem')).toHaveText(
          '승인 대기 화면을 살펴봐 주세요.',
        );
        await expect(panel.getByRole('button')).toBeDisabled();
        expect(
          await panel.evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true);
        await panel.screenshot({
          path: test.info().outputPath('session-request.png'),
        });
        await details.press('Enter');
      }
      if (gateKind) {
        await expect(
          page.getByText(name + '의 대기 내용', { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText(
            gateKind === 'question'
              ? 'Codex가 확인을 요청했습니다'
              : '검토 후 계속할까요?',
            { exact: true },
          ),
        ).toBeVisible();
      }
      await page.goto('/#/runs');
    }

    for (const {
      row: { id, name, gateKind },
      expectedStatus,
      action,
    } of rows) {
      await page.goto('/#/runs');
      const region = page.getByRole('region', { name: 'Run list' });
      const filter = region.getByRole('button', { name: /Awaiting input/ });
      const list = region.locator('tbody');
      await expect(cards).toHaveCount(4);
      if (gateKind === 'question') {
        await region.getByRole('button', { name: /Running/ }).focus();
        await page.keyboard.press('Tab');
        await expect(filter).toBeFocused();
        await expect(filter).toHaveCSS('outline-style', 'solid');
        await page.keyboard.press('Enter');
      } else {
        await filter.click();
      }
      await expect(filter).toHaveAttribute('aria-pressed', 'true');
      await expect(cards).toHaveCount(4);
      await expect(list.getByRole('row')).toHaveCount(3);
      const row = list.getByRole('row').filter({ hasText: name });
      await expect(
        row.getByText(expectedStatus, { exact: true }),
      ).toBeVisible();
      const open = row.getByRole('button', {
        name: new RegExp('^' + action + ' · ' + name),
      });
      if (gateKind === 'question') {
        await page.keyboard.press('Tab');
        await expect(open).toBeFocused();
        await expect(open).toHaveCSS('outline-style', 'solid');
        await page.keyboard.press('Enter');
      } else {
        await open.click();
      }
      await expect(page).toHaveURL(new RegExp('#/runs/' + id + '$'));
      if (gateKind) {
        await expect(
          page.getByText(name + '의 대기 내용', { exact: true }),
        ).toBeVisible();
      }
    }
  });
}

test('an unavailable Library query can be retried without leaving the page', async ({
  page,
}) => {
  let reads = 0;
  await page.route('**/api/library', (route) =>
    ++reads === 1 ? route.abort() : route.fulfill({ json: [] }),
  );
  await page.goto('/#/library');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(
    page.getByText('저장한 플로우가 없습니다.', { exact: false }),
  ).toBeVisible();
  expect(reads).toBe(2);
});

test('Library links Run blockers to the right action and ignores non-occupying runs', async ({
  page,
}) => {
  const id = '028061c1-345a-4802-b05d-47809bcd97a7';
  const workflowId = '431ce58f-d153-4b85-9ed4-b49a02ec4ffa';
  const reviewId = '9eaa5245-d6de-4a03-9810-42d164dab7de';
  const unknownId = '96f365a3-5e78-4c70-867d-ba6e96c7b8b4';
  const quotaId = '7f5bfc53-cac4-46bd-b51d-83edd707291e';
  const savedAt = '2026-12-02T05:00:00.000Z';
  const baseRun = {
    workflowId,
    workflowVersion: 2,
    recordedAt: savedAt,
    occupiesSlot: true,
  };
  const inactive = {
    ...baseRun,
    id: quotaId,
    name: '이미 해제된 대기',
    status: 'waiting',
    occupiesSlot: false,
  };
  const review = {
    ...baseRun,
    id: reviewId,
    name: '검토 작업',
    status: 'waiting',
    gateKind: 'review',
  };
  const unknown = {
    ...baseRun,
    id: unknownId,
    name: '종료 확인 작업',
    status: 'unknown',
  };
  const quota = {
    ...baseRun,
    id: '30e92212-5802-49a1-b1b5-309b00d2370d',
    name: '한도 대기 작업',
    status: 'waiting',
    quotaRetryAt: 1796219258000,
  };
  let active = [quota, inactive, unknown, review];
  await page.route('**/api/runs', (route) => route.fulfill({ json: active }));
  await page.route('**/api/library', (route) =>
    route.fulfill({
      json: [
        {
          id,
          name: '새 실행',
          version: 1,
          savedAt,
          goal: '',
          location: 'active',
          favorite: false,
        },
      ],
    }),
  );
  await page.route('**/api/workflows/' + id + '/versions/1', (route) =>
    route.fulfill({
      json: {
        id,
        version: 1,
        savedAt,
        definition: {
          name: '새 실행',
          input: '검증 데이터',
          steps: [
            {
              id: 'task',
              kind: 'task',
              title: '작업',
              position: { x: 0, y: 0 },
              agent: 'codex',
              instructions: '검증용 작업',
            },
          ],
          links: [],
        },
      },
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  const url = '/#/library/' + id;
  await page.goto(url);
  const run = page.getByRole('button', { name: 'Run selected input' });
  const reason = page.getByRole('region', { name: 'Run blocked' });
  const follow = reason.getByRole('link');
  await expect(run).toBeDisabled();
  await expect(run).toHaveAccessibleDescription(/검토 작업.*승인 대기/);
  await expect(follow).toHaveAttribute(
    'href',
    '#/runs/' + reviewId + '/review',
  );
  await reason
    .getByRole('button', { name: 'View all blocking runs' })
    .press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Blocking runs' });
  await expect(dialog.getByRole('link')).toHaveCount(3);
  await expect(
    dialog.getByRole('link', { name: /종료 확인 작업.*종료 상태 미확인/ }),
  ).toHaveAttribute('href', '#/runs/' + unknownId);
  await expect(
    dialog.getByRole('link', { name: /한도 대기 작업.*사용 한도 대기/ }),
  ).toHaveAttribute('href', '#/runs/' + quota.id);
  await page.keyboard.press('Escape');
  await expect(
    reason.getByRole('button', { name: 'View all blocking runs' }),
  ).toBeFocused();

  active = [unknown, inactive];
  await page.reload();
  await expect(run).toBeDisabled();
  await expect(follow).toHaveAttribute('href', '#/runs/' + unknownId);
  active = Array.from({ length: 10 }, () => {
    const task = crypto.randomUUID();
    return { ...review, id: task, isolatedTask: task };
  });
  await page.reload();
  const development = page.getByRole('button', {
    name: 'Run development task',
  });
  await expect(development).toBeEnabled();
  await page.getByRole('button', { name: 'Active runs · 10' }).click();
  const running = page.getByRole('dialog', { name: 'Active runs' });
  await expect(running.getByRole('link')).toHaveCount(10);
  await expect(running.getByRole('spinbutton')).toHaveCount(0);
  await running.getByRole('button', { name: 'Close' }).click();
  active = [inactive];
  await page.reload();
  await expect(reason).toHaveCount(0);
  await expect(run).toBeEnabled();
});

test('switches workflows and reopens the last run and document', async ({
  page,
}) => {
  const favoriteId = '00000000-0000-4000-8000-000000000021';
  const recentId = '00000000-0000-4000-8000-000000000022';
  const unusedId = '00000000-0000-4000-8000-000000000023';
  const [newest, other, readBefore] = [
    [favoriteId, '즐겨찾는 업무'],
    [recentId, '다른 업무'],
    [favoriteId, '즐겨찾는 업무'],
  ].map(([workflowId, name], i) => ({
    id: '00000000-0000-4000-8000-00000000003' + i,
    workflowId,
    workflowVersion: 1,
    recordedAt: new Date(Date.UTC(2026, 10, 3 - i)).toISOString(),
    name,
    status: 'completed',
  }));
  await page.route('**/api/runs', (route) =>
    route.fulfill({ json: [newest, other, readBefore] }),
  );
  await page.route('**/api/library', (route) =>
    route.fulfill({
      json: [
        { id: favoriteId, name: newest!.name, favorite: true },
        { id: recentId, name: other!.name, favorite: false },
        { id: unusedId, name: '실행 전 업무', favorite: true },
      ].map((entry) => ({
        ...entry,
        version: 1,
        location: 'active',
        goal: '',
        savedAt: newest!.recordedAt,
      })),
    }),
  );
  await page.route('**/api/runs/*/view', (route) => {
    const id = route.request().url().split('/').at(-2);
    const row = [newest, other, readBefore].find((item) => item!.id === id)!;
    return route.fulfill({
      json: {
        summary: {
          id: row.id,
          workflowId: row.workflowId,
          workflowVersion: row.workflowVersion,
          recordedAt: row.recordedAt,
          status: row.status,
          provider: 'codex',
          cliVersion: '1.0.0',
        },
        stepId: null,
        note: null,
        gate: null,
        results: ['first.md', 'second.md'],
      },
    });
  });
  await page.route('**/api/runs/*/results/*.md', (route) =>
    route.fulfill({
      body: new URL(route.request().url()).pathname.endsWith('/second.md')
        ? '이전에 읽던 내용'
        : '첫 문서',
    }),
  );

  await page.setViewportSize({ width: 390, height: 844 });
  const runUrl = '#/runs/' + readBefore!.id;
  const firstUrl = runUrl + '?file=first.md';
  await page.goto('/' + runUrl);
  await expect(
    page.getByRole('heading', { name: 'second.md', exact: true }),
  ).toBeVisible();
  await page.goto('/' + firstUrl);
  await expect(
    page.getByRole('heading', { name: 'first.md', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Switch flow · 즐겨찾는 업무' })
    .press('Enter');
  const switcher = page.getByRole('dialog', { name: 'Switch flow' });
  await expect(
    switcher.getByRole('link', { name: /실행 전 업무/ }),
  ).toHaveAttribute('href', '#/library/' + unusedId);
  await switcher.getByRole('link', { name: /다른 업무/ }).click();
  await expect(page).toHaveURL(new RegExp('#/runs/' + other!.id + '$'));
  await page.reload();
  await page
    .getByRole('button', { name: 'Switch flow · 다른 업무' })
    .press('Enter');
  const remembered = switcher.getByRole('link', { name: /즐겨찾는 업무/ });
  await expect(remembered).toHaveAttribute('href', firstUrl);
  await remembered.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'first.md', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('첫 문서', { exact: true })).toBeVisible();
  await page.goto('/#/runs/' + newest!.id);
  await expect(
    page.getByRole('heading', { name: 'second.md', exact: true }),
  ).toBeVisible();
  await page.goto('/' + runUrl);
  await expect(
    page.getByRole('heading', { name: 'first.md', exact: true }),
  ).toBeVisible();
  await page.goto('/' + runUrl + '?file=removed.md');
  await expect(
    page.getByText('지정한 파일이 현재 실행에 없습니다.'),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'first.md', exact: true }),
  ).toBeVisible();
});

test('Inbox badge counts actionable items and leads to the only pending queue', async ({
  page,
}) => {
  const firstId = '00000000-0000-4000-8000-000000000071';
  const secondId = '00000000-0000-4000-8000-000000000072';
  const workflowId = '00000000-0000-4000-8000-000000000070';
  const first = {
    id: firstId,
    name: '검토할 실행 A',
    workflowId,
    workflowVersion: 1,
    recordedAt: '2026-12-01T00:00:00.000Z',
    status: 'waiting',
    gateKind: 'review',
  };
  const second = {
    ...first,
    id: secondId,
    name: '검토할 실행 B',
    gateStartsNextSession: true,
  };
  let approvals = [first];
  await page.route('**/api/runs', (route) =>
    route.fulfill({
      json: [
        ...approvals,
        {
          ...first,
          id: '00000000-0000-4000-8000-000000000073',
          gateKind: 'question',
        },
        {
          ...first,
          id: '00000000-0000-4000-8000-000000000074',
          quotaRetryAt: Date.now() + 900000,
        },
        {
          ...first,
          id: '00000000-0000-4000-8000-000000000075',
          status: 'completed',
        },
      ],
    }),
  );
  await page.route('**/api/runs/*/view', (route) => {
    const id = route.request().url().split('/').at(-2);
    return route.fulfill({
      json: {
        summary: {
          id,
          workflowId,
          workflowVersion: 1,
          recordedAt: first.recordedAt,
          status: 'waiting',
          provider: 'codex',
          cliVersion: '1.0.0',
        },
        stepId: 'review',
        note: null,
        results: ['brief.md'],
        gate: { id, kind: 'review', text: '저장된 문서를 검토합니다.' },
      },
    });
  });
  await page.route('**/api/workflows/*/versions/1', (route) =>
    route.fulfill({
      json: {
        id: workflowId,
        version: 1,
        savedAt: first.recordedAt,
        definition: {
          name: '승인 대기 플로우',
          steps: [
            {
              id: 'brief',
              title: '문서 작성',
              kind: 'task',
              instructions: '검토할 문서를 작성합니다.',
              position: { x: 0, y: 0 },
            },
            {
              id: 'review',
              title: '문서 검토',
              kind: 'review',
              position: { x: 200, y: 0 },
            },
          ],
          links: [{ from: 'brief', to: 'review' }],
        },
      },
    }),
  );
  await page.route('**/api/runs/*/results/brief.md', (route) =>
    route.fulfill({ body: '승인할 실제 결과 문서' }),
  );

  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto('/#/design');
  const inbox = page.getByRole('link', { name: 'Inbox', exact: true });
  await expect(inbox).toHaveAccessibleDescription('확인 필요 2건');
  await expect(inbox).toBeInViewport({ ratio: 1 });
  await inbox.press('Enter');
  await expect(page).toHaveURL(/#\/inbox$/);
  await expect(inbox).not.toHaveAttribute('data-pending');
  const queue = page.getByRole('navigation', { name: 'Pending items' });
  await expect(queue.getByRole('link')).toHaveCount(2);
  await expect(queue.getByText('문서 승인 대기 · v1')).toBeVisible();
  await expect(queue.getByText('답변 대기 · v1')).toBeVisible();

  approvals = [first, second];
  await expect(queue.getByRole('link')).toHaveCount(3);
  const next = queue.getByRole('link', { name: /검토할 실행 B/ });
  await expect(next).toContainText('다음 회차 승인 대기');
  await next.click();
  await expect(page).toHaveURL(new RegExp('#/inbox/' + secondId + '/review$'));
  await expect(
    page.getByText('승인할 실제 결과 문서', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('contentinfo').getByText('Review', { exact: true }),
  ).toHaveCount(0);

  approvals = [];
  await page.getByRole('link', { name: 'Back to Inbox' }).click();
  await expect(queue.getByRole('link')).toHaveCount(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
