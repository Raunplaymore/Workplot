import { prepareThreeStepDraft } from './three-step-draft.js';
import { expect, test, type Locator } from '@playwright/test';

for (const width of [1440, 390]) {
  test(`saves the selected Prompt by keyboard after a failed write (${width}px)`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await prepareThreeStepDraft(page);
    await page.goto('/');
    const rail = page.getByRole('navigation', { name: '작업공간' });
    await expect(rail.getByRole('link')).toHaveText([
      'Runs',
      'Flows',
      'Editor',
      'Inbox',
      'Settings',
    ]);
    for (const name of ['Runs', 'Flows', 'Editor', 'Inbox', 'Settings']) {
      const link = rail.getByRole('link', { name, exact: true });
      await expect(link.getByText(name, { exact: true })).toBeInViewport();
    }
    const [headerBox, navBox, footerBox] = await Promise.all([
      page.locator('main > header').boundingBox(),
      rail.boundingBox(),
      page.getByRole('contentinfo').boundingBox(),
    ]);
    expect(headerBox).not.toBeNull();
    expect(navBox).not.toBeNull();
    expect(footerBox).not.toBeNull();
    expect(navBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height);
    expect(navBox!.y + navBox!.height).toBeLessThanOrEqual(footerBox!.y);
    expect(headerBox!.width).toBe(width);
    expect(footerBox!.width).toBe(width);
    if (width === 1440) {
      const settings = await rail
        .getByRole('link', { name: 'Settings' })
        .boundingBox();
      expect(settings).not.toBeNull();
      expect(footerBox!.y - settings!.y - settings!.height).toBeLessThanOrEqual(
        12,
      );
    }
    const brand = page.getByRole('img', { name: 'Workplot', exact: true });
    const pageTitle = page
      .locator('main > header')
      .getByRole('heading', { level: 1 });
    const [brandBounds, titleBounds] = await Promise.all([
      brand.boundingBox(),
      pageTitle.boundingBox(),
    ]);
    expect(brandBounds!.x + brandBounds!.width).toBeLessThan(titleBounds!.x);
    if (width === 1440) expect(brandBounds!.width).toBe(navBox!.width);
    const entry = rail.getByRole('link', { name: 'Editor' });
    await entry.press('Enter');
    await expect(entry).toHaveAttribute('aria-current', 'page');
    const panel = page.getByRole('region', { name: '와이어 편집기' });
    const header = page.locator('main > header');
    const save = header.getByRole('button', { name: 'Save', exact: true });
    const viewRuns = header.getByRole('link', { name: 'View Runs' });
    const status = header
      .getByRole('status')
      .filter({ hasText: /Saved|Unsaved|Saving/ });
    await expect(viewRuns).toHaveCount(0);
    await save.click();
    await expect(status).toHaveText('Saved · v1');
    if (width === 390) {
      await expect(
        panel.getByRole('textbox', { name: 'Prompt', exact: true }),
      ).toBeInViewport({ ratio: 1 });
    }
    const picker = panel.getByLabel('편집할 단계');
    await picker.press('3');
    await expect(picker).toHaveValue('revision');
    const prompt = panel.getByRole('textbox', { name: 'Prompt', exact: true });
    const original =
      '  이전 초안과 검토 결과를 대조하세요.\n\n  변경 근거를 기록하세요. \n';
    await prompt.fill(original);
    await expect(status).toHaveText('Unsaved changes');
    await expect(viewRuns).toHaveCount(0);
    await expect(save).toBeInViewport({ ratio: 1 });
    await expect(panel.getByLabel('AI에게 지침 수정 요청')).toBeHidden();
    await page.screenshot({ path: info.outputPath('after-edit.png') });
    const titleBox = await header.getByRole('heading').boundingBox();
    const saveBox = await save.boundingBox();
    expect(
      Math.abs(
        titleBox!.y + titleBox!.height / 2 - (saveBox!.y + saveBox!.height / 2),
      ),
    ).toBeLessThan(5);
    if (width === 1440) {
      const toolBox = await header
        .getByRole('button', { name: 'Flow list' })
        .boundingBox();
      expect(
        Math.abs(
          toolBox!.y + toolBox!.height / 2 - (saveBox!.y + saveBox!.height / 2),
        ),
      ).toBeLessThan(5);
    }
    await header.getByRole('heading').focus();
    await page.keyboard.press('Tab');
    await expect(save).toBeFocused();
    await expect(save).toHaveCSS('outline-style', 'solid');
    await page.screenshot({ path: info.outputPath('after-focus.png') });

    await page.route('**/api/workflows/*', async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      await route.fulfill({ status: 500, json: { error: 'storage_error' } });
    });
    await prompt.focus();
    await page.keyboard.press('Control+s');
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(save).toBeEnabled();
    await expect(save).toBeFocused();
    await expect(prompt).toHaveValue(original);
    await expect(viewRuns).toHaveCount(0);

    await page.unroute('**/api/workflows/*');
    const response = page.waitForResponse(
      (res) =>
        res.request().method() === 'PUT' &&
        /\/api\/workflows\//.test(res.url()),
    );
    await page.keyboard.press('Enter');
    expect((await response.then((res) => res.json())).version).toBe(2);
    await expect(status).toHaveText('Saved · v2');
    await expect(save).toBeFocused();
    await page.keyboard.press('Tab');
    const run = header.getByRole('button', { name: 'Run saved version' });
    const nextAction = (await run.isEnabled())
      ? run
      : header.getByRole('group', { name: 'Why this run is unavailable' });
    await expect(nextAction).toBeFocused();
    await expect(viewRuns).toHaveCount(0);
    const runs = rail.getByRole('link', { name: 'Runs' });
    await runs.press('Enter');
    await expect(page).toHaveURL(/#\/runs$/);
    await expect(rail.getByRole('link', { name: 'Runs' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.goBack();
    await page.reload();
    await picker.selectOption('revision');
    await expect(prompt).toHaveValue(original);
  });
}

test('editor preferences reopen the workspace without changing the draft', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepareThreeStepDraft(page);
  await page.goto('/#/design');
  const prompt = page.getByRole('textbox', { name: 'Prompt', exact: true });
  await prompt.fill('환경 설정을 바꿔도 유지할 지침');
  const rail = page.getByRole('navigation', { name: '작업공간' });
  const settingsLink = rail.getByRole('link', { name: 'Settings' });
  await settingsLink.press('Enter');
  const settings = page.getByRole('region', { name: 'Editor', exact: true });
  await settings
    .getByRole('radio', { name: 'Fit to view' })
    .press('ArrowRight');
  await expect(
    settings.getByRole('radio', { name: 'Restore last view' }),
  ).toBeChecked();
  await settings.getByRole('radio', { name: 'Collapsed' }).check();
  await settings.getByRole('switch', { name: 'Canvas grid' }).uncheck();
  await settings.getByRole('radio', { name: 'Large' }).check();
  await rail.getByRole('link', { name: 'Editor' }).press('Enter');
  await expect(page).toHaveURL(/#\/design$/);
  await expect(
    page.getByRole('button', { name: 'Show properties' }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Show properties' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Show properties' }).click();
  await expect(prompt).toHaveValue('환경 설정을 바꿔도 유지할 지침');
  await expect(prompt).toHaveCSS('font-size', '18px');
  await expect(page.locator('.react-flow__background')).toHaveCount(0);
  await settingsLink.press('Enter');
  await expect(
    settings.getByRole('radio', { name: 'Restore last view' }),
  ).toBeChecked();
});

test('wire editing keeps order, nearby selection and zoom through insertion, movement, deletion and undo', async ({
  page,
}, info) => {
  await prepareThreeStepDraft(page);
  await page.goto('/#/design');
  const graph = page.getByLabel('작업 흐름 노드');
  const step = page.getByLabel('편집할 단계');
  const node = (id: string) =>
    graph.locator('.react-flow__node[data-id="' + id + '"]');
  const position = (id: string) =>
    node(id).evaluate((n) => (n as HTMLElement).style.transform);
  const viewport = () =>
    graph
      .locator('.react-flow__viewport')
      .evaluate((n) => (n as HTMLElement).style.transform);
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  await expect(node('draft')).toBeVisible();
  const initial = await viewport();
  await button('Add').click();
  const added = await step.inputValue();
  expect(await position(added)).toBe('translate(135px, 160px)');
  expect(await position('review')).toBe('translate(135px, 320px)');
  expect(await viewport()).toBe(initial);
  await button('Connections').click();
  await button('Move later').click();
  expect(await step.inputValue()).toBe(added);
  expect(await position(added)).toBe('translate(135px, 320px)');
  expect(await position('review')).toBe('translate(135px, 160px)');
  await button('Delete step').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expect(step).toHaveValue('revision');
  expect(await position('revision')).toBe('translate(135px, 320px)');
  await button('Undo').click();
  await expect(step).toHaveValue(added);
  expect(await position(added)).toBe('translate(135px, 320px)');
  await step.selectOption('revision');
  await button('Add').click();
  const tail = await step.inputValue();
  const frame = (await graph.boundingBox())!;
  await expect
    .poll(async () => {
      const box = (await node(tail).boundingBox())!;
      return box.y + box.height;
    })
    .toBeLessThanOrEqual(frame.y + frame.height + 1);
  expect((await node(tail).boundingBox())!.y).toBeGreaterThanOrEqual(
    frame.y - 1,
  );
  expect((await viewport())!.split('scale(')[1]).toBe(
    initial!.split('scale(')[1],
  );
  await page.screenshot({ path: info.outputPath('wire-editing.png') });
});

test('switching layout preserves the draft and a single undo restores a dragged step', async ({
  page,
}) => {
  await prepareThreeStepDraft(page);
  await page.goto('/#/design');
  const graph = page.getByLabel('작업 흐름 노드');
  const review = graph.locator('.react-flow__node[data-id="review"]');
  const source = review.locator('.react-flow__handle.source');
  const target = review.locator('.react-flow__handle.target');
  const horizontal = graph.getByRole('button', { name: 'Horizontal layout' });
  const vertical = graph.getByRole('button', { name: 'Vertical layout' });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const dirty = page.getByText('Unsaved changes', { exact: true });
  const position = () =>
    review.evaluate((el) => {
      const { e, f } = new DOMMatrix((el as HTMLElement).style.transform);
      return { x: e, y: f };
    });

  await expect(source).toHaveClass(/react-flow__handle-bottom/);
  await expect(target).toHaveClass(/react-flow__handle-top/);
  await horizontal.click();
  await expect(source).toHaveClass(/react-flow__handle-right/);
  await expect(target).toHaveClass(/react-flow__handle-left/);
  await expect.poll(position).toEqual({ x: 240, y: 90 });
  await expect(undo).toBeDisabled();
  await expect(dirty).toHaveCount(0);
  await vertical.click();
  const original = { x: 135, y: 160 };
  await expect.poll(position).toEqual(original);

  const title = review.locator('strong');
  await title.hover();
  const box = (await title.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width / 2 + 80,
    box.y + box.height / 2 + 12,
    { steps: 12 },
  );
  await page.mouse.up();
  await expect(dirty).toBeVisible();
  const moved = await position();
  expect(moved.x).toBeGreaterThan(original.x);

  await horizontal.click();
  await expect(source).toHaveClass(/react-flow__handle-right/);
  const stored = await position();
  expect(stored.x).toBeCloseTo(moved.y * 1.5);
  expect(stored.y).toBeCloseTo(moved.x / 1.5);
  await vertical.click();
  await expect.poll(position).toEqual(moved);
  await expect(page.getByLabel('편집할 단계')).toHaveValue('review');
  await expect(dirty).toBeVisible();
  await undo.click();
  await expect.poll(position).toEqual(original);
  await expect(dirty).toHaveCount(0);
  await expect(undo).toBeDisabled();
});

test('wire endpoints follow a dragged node and support reconnect, cancel, cycle rejection and undo', async ({
  page,
}, info) => {
  await prepareThreeStepDraft(page);
  await page.goto('/#/design');
  const graph = page.getByLabel('작업 흐름 노드');
  const edge = (id: string) =>
    graph.locator('.react-flow__edge[data-id="' + id + '"]');
  const node = (id: string) =>
    graph.locator('.react-flow__node[data-id="' + id + '"]');
  const center = async (l: Locator) => {
    const r = (await l.boundingBox())!;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };
  const endpoint = (id: string) =>
    edge(id).locator('.react-flow__edgeupdater-target');
  const reconnect = async (id: string, target: Locator) => {
    const a = await center(endpoint(id)),
      b = await center(target);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 12 });
    await page.mouse.up();
  };
  const points = () =>
    edge('draft:review').locator('.react-flow__edge-path').getAttribute('d');
  const path = await points();
  const a = await center(node('review'));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 74, a.y + 12, { steps: 12 });
  await expect.poll(points).not.toBe(path);
  await page.mouse.up();
  const custom = await node('review').evaluate(
    (n) => (n as HTMLElement).style.transform,
  );
  await expect(page.getByLabel('편집할 단계')).toHaveValue('review');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  expect(
    await node('review').evaluate((n) => (n as HTMLElement).style.transform),
  ).toBe(custom);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const handle = (id: string) => node(id).locator('.react-flow__handle.target');
  await reconnect('review:revision', handle('draft'));
  await expect(page.getByRole('alert')).toContainText('순환');
  await expect(edge('review:revision')).toHaveCount(1);
  const start = await center(endpoint('draft:review'));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x - 85, start.y + 24, { steps: 12 });
  await page.mouse.up();
  await expect(edge('draft:review')).toHaveCount(1);
  await reconnect('draft:review', handle('revision'));
  await expect(edge('draft:revision')).toHaveCount(1);
  await expect(edge('draft:review')).toHaveCount(0);
  await expect(
    page.getByText('연결되지 않은 흐름', { exact: false }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath('wire-reconnected.png') });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(edge('draft:review')).toHaveCount(1);
  await expect(edge('review:revision')).toHaveCount(1);
});

test('expanded editing and both chat scopes keep their own drafts', async ({
  page,
}) => {
  await prepareThreeStepDraft(page);
  await page.goto('/#/design');
  await page.getByRole('button', { name: 'Expand instructions' }).click();
  const expanded = page.getByRole('dialog', { name: /^Prompt/ });
  await expanded.getByRole('textbox').fill('첫 지침');
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('textbox', { name: 'Prompt', exact: true }),
  ).toHaveValue('첫 지침');
  const ask = page.getByRole('button', { name: 'Ask AI', exact: true });
  await ask.click();
  const flow = page.getByRole('dialog', { name: 'Flow chat' });
  const step = page.getByRole('dialog', { name: 'Step chat' });
  await flow.getByRole('textbox').fill('이 플로우의 자료');
  await flow.getByRole('button', { name: 'Ask about step' }).click();
  await step.getByRole('textbox').fill('첫 단계의 역할');
  await step.getByRole('button', { name: 'Ask about flow' }).click();
  await expect(flow.getByRole('textbox')).toHaveValue('이 플로우의 자료');
  await flow.getByRole('button', { name: 'Ask about step' }).click();
  await expect(step.getByRole('textbox')).toHaveValue('첫 단계의 역할');
  await page.keyboard.press('Escape');
  await expect(ask).toBeFocused();
});

test('selected task instructions can be refined and applied without changing another task', async ({
  page,
}) => {
  await prepareThreeStepDraft(page);
  await page.goto('/#/design');
  const graph = page.getByLabel('작업 흐름 노드');
  await expect(
    graph.locator('.react-flow__edge[data-id="review:revision"]'),
  ).toContainText('승인 후');
  await graph.locator('.react-flow__node[data-id="draft"] strong').click();
  const editor = page.getByRole('textbox', { name: 'Prompt', exact: true });
  const original = await editor.inputValue();
  await editor.fill(original + ' 직접 편집.');
  await page.route('**/api/node-instructions', async (route) => {
    expect(route.request().postDataJSON().instructions).toContain('직접 편집.');
    await route.fulfill({
      json: { instructions: '출처를 확인하고 초안을 작성한다.' },
    });
  });
  const refine = page.getByRole('button', { name: 'Refine' });
  await expect(page.getByLabel('AI에게 지침 수정 요청')).toBeHidden();
  await refine.press('Enter');
  await expect(refine).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByLabel('AI에게 지침 수정 요청')).toBeVisible();
  await refine.press('Enter');
  await expect(page.getByLabel('AI에게 지침 수정 요청')).toBeHidden();
  await refine.press('Enter');
  await page.getByLabel('AI에게 지침 수정 요청').fill('출처 확인을 추가해줘');
  await page.getByRole('button', { name: 'Request revision' }).click();
  await expect(page.getByLabel('AI 수정안')).toHaveValue(
    '출처를 확인하고 초안을 작성한다.',
  );
  await expect(editor).toHaveValue(original + ' 직접 편집.');
  await page.getByRole('button', { name: 'Apply to instructions' }).click();
  await expect(
    graph.locator('.react-flow__node[data-id="draft"]'),
  ).toContainText('출처를 확인하고');
  await graph.locator('.react-flow__node[data-id="revision"] strong').click();
  await expect(editor).not.toHaveValue('출처를 확인하고 초안을 작성한다.');
});

test('wire menu inserts an editable improvement router between two stages', async ({
  page,
}) => {
  await prepareThreeStepDraft(page);
  await page.goto('/#/design');
  const edge = page.locator(
    '.react-flow__edge[data-id="draft:review"] .react-flow__edge-interaction',
  );
  await expect(edge).toBeAttached();
  const point = await edge.evaluate((el) => {
    const path = el as SVGPathElement;
    const middle = path.getPointAtLength(path.getTotalLength() / 2);
    const screen = middle.matrixTransform(path.getScreenCTM()!);
    return { x: screen.x, y: screen.y };
  });
  await page.mouse.click(point.x, point.y);
  const trigger = page.getByRole('button', { name: 'Wire menu', exact: true });
  const wireActions = page.getByRole('menu', { name: '와이어 작업' });
  await trigger.press('ArrowDown');
  await expect(
    wireActions.getByRole('menuitem', { name: 'Insert improvement router' }),
  ).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(
    wireActions.getByRole('menuitem', { name: 'Insert AI review' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(wireActions).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.press('ArrowUp');
  await expect(
    wireActions.getByRole('menuitem', { name: 'Disconnect' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await page.mouse.click(point.x, point.y, { button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Insert improvement router' })
    .click();
  const criteria = page.getByRole('group', {
    name: '개선 경로 선택 조건과 역할',
  });
  await criteria.getByLabel('화면 개선').fill('화면의 글자를 읽기 어려울 때');
  await expect(criteria.getByLabel('화면 개선')).toHaveValue(
    '화면의 글자를 읽기 어려울 때',
  );
  const id = await page.getByLabel('편집할 단계').inputValue();
  const paths = page
    .locator('.react-flow__node')
    .getByLabel('선택 가능한 개선 경로');
  const screen = (await paths
    .getByText('화면 개선', { exact: true })
    .boundingBox())!;
  const feature = (await paths
    .getByText('기능 개선', { exact: true })
    .boundingBox())!;
  expect(screen.y).toBeCloseTo(feature.y);
  expect(screen.x + screen.width).toBeLessThan(feature.x);
  for (const link of ['draft:' + id, id + ':review'])
    await expect(
      page.locator('.react-flow__edge[data-id="' + link + '"]'),
    ).toBeAttached();
});

test('an added AI review stays put after a missed mouse release', async ({
  page,
}) => {
  await page.goto('/#/design');
  await page.getByLabel('추가할 단계 유형').selectOption('ai-review');
  const id = await page.getByLabel('편집할 단계').inputValue();
  const node = page.locator('.react-flow__node[data-id="' + id + '"]');
  const position = () =>
    node.evaluate((el) => (el as HTMLElement).style.transform);
  await expect(node).toContainText('AI 검토');
  const title = await node.locator('strong').boundingBox();
  const x = title!.x + 10,
    y = title!.y + 5;
  const initial = await position();
  await page.mouse.move(x, y);
  expect(await position()).toBe(initial);
  await page.evaluate(() =>
    window.addEventListener('mouseup', (e) => e.stopImmediatePropagation(), {
      capture: true,
      once: true,
    }),
  );
  await page.mouse.down();
  await page.mouse.move(x + 20, y + 10, { steps: 8 });
  await expect.poll(position).not.toBe(initial);
  await page.mouse.up();
  const dropped = await position();
  await page.mouse.move(x + 100, y + 20, { steps: 8 });
  await expect.poll(position).toBe(dropped);
});

test('a recovered edit with a deleted document source saves on the first click', async ({
  page,
}) => {
  await page.goto('/#/design');
  const id = await page.evaluate(async () => {
    await fetch('/api/session', {
      method: 'POST',
      headers: { 'X-Studio-Client': 'browser' },
    });
    const task = (id: string, x: number) => ({
      id,
      title: id,
      kind: 'task',
      agent: 'codex',
      instructions: '검토한다',
      position: { x, y: 0 },
    });
    const definition = {
      name: '문서 연결 복원 검사',
      steps: [
        task('first', 0),
        task('second', 240),
        { ...task('last', 480), inputFrom: ['first', 'second'] },
      ],
      links: [
        { from: 'first', to: 'second' },
        { from: 'second', to: 'last' },
      ],
    };
    const res = await fetch('/api/workflows', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(definition),
    });
    if (!res.ok) throw Error('fixture ' + res.status);
    const saved = await res.json();
    const draft = {
      ...definition,
      steps: definition.steps.slice(1),
      links: definition.links.slice(1),
    };
    sessionStorage.setItem(
      'workplot.editor-draft.v1.' + saved.id,
      JSON.stringify({
        saved,
        baseline: saved.definition,
        draft,
        selected: 'second',
        flowSettings: false,
      }),
    );
    return saved.id as string;
  });
  await page.goto('/#/design/' + id);
  await page.reload();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved · v2', { exact: true })).toBeVisible();
  const saved = await page.evaluate(
    async (id) => (await fetch('/api/workflows/' + id)).json(),
    id,
  );
  expect(saved.definition.steps.map((s: { id: string }) => s.id)).toEqual([
    'second',
    'last',
  ]);
  expect(saved.definition.steps[1].inputFrom).toEqual(['second']);
});

test('a new flow starts with one AI task and an empty instruction field', async ({
  page,
}) => {
  await page.goto('/#/design');
  const nodes = page.locator('.react-flow__node');
  await expect(nodes).toHaveCount(1);
  await expect(nodes).toContainText('AI 작업');
  const field = page.getByRole('textbox', { name: 'Prompt', exact: true });
  await expect(field).toHaveValue('');
  await expect(field).toHaveAttribute('placeholder', /회의록.*담당자.*표/);
  await page.route('**/api/editor-chat', (route) => {
    expect(route.request().postDataJSON().prompt).toBeNull();
    return route.fulfill({
      json: {
        answer: '작업 노드에 완료 기준을 추가해 주세요.',
        replacement: '',
      },
    });
  });
  await page
    .getByRole('button', { name: 'Ask AI', exact: true })
    .press('Enter');
  const review = page.getByRole('dialog', { name: 'Flow chat' });
  const request = review.getByRole('textbox', { name: 'Message' });
  await request.fill('이 흐름을 시작하려면 무엇이 필요해?');
  await request.press('Enter');
  await expect(
    review.getByText('작업 노드에 완료 기준을 추가해 주세요.'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await field.fill('작업 기록에서 남은 일을 정리하세요.');
  await expect(nodes).toContainText('작업 기록에서 남은 일');
});

test('a multi-task Git node shows its effective permission before granting write access', async ({
  page,
}) => {
  await prepareThreeStepDraft(page);
  await page.goto('/#/design');
  await page.getByRole('button', { name: 'Step actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Rename step' }).click();
  await page.getByLabel('단계 제목').fill('개발 및 Git 반영');
  await page.getByLabel('단계 제목').press('Enter');
  await page.getByRole('button', { name: 'Tools', exact: true }).click();
  const panel = page.getByRole('region', { name: '개발 실행 권한' });
  await expect(panel).toContainText('Git 개발 실행 시 · 읽기 전용');
  await panel.getByRole('button', { name: 'Allow file edits' }).click();
  await expect(panel.getByRole('combobox')).toHaveValue('write');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/#\/design\/[a-f0-9-]+/);
  await page.reload();
  await page.getByRole('button', { name: 'Tools', exact: true }).click();
  await expect(panel).toContainText('Git 개발 실행 시 · 파일 수정 허용');
});

test('keeps each node’s refinement request and restores discarded edits in one Undo', async ({
  page,
}) => {
  await prepareThreeStepDraft(page);
  await page.goto('/#/design');
  const picker = page.getByLabel('편집할 단계');
  await picker.selectOption('draft');
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await expect(page.getByText('Saved · v1', { exact: true })).toBeVisible();
  const refine = page.getByRole('button', { name: 'Refine', exact: true });
  await refine.click();
  const request = page.getByLabel('AI에게 지침 수정 요청');
  await request.fill('Keep the original wording');
  const prompt = page.getByRole('textbox', { name: 'Prompt', exact: true });
  await prompt.fill('Draft A');
  await picker.selectOption('revision');
  await refine.click();
  await expect(request).toHaveValue('');
  await prompt.fill('Draft B');
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(prompt).toHaveValue('Draft B');
  await picker.selectOption('draft');
  await expect(prompt).toHaveValue('Draft A');
  await refine.click();
  await expect(request).toHaveValue('Keep the original wording');
});

test('asks, clarifies, revises and applies a flow change in one chat', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepareThreeStepDraft(page);
  await page.goto('/#/design');
  const skill = {
    id: 'b'.repeat(64),
    digest: 'c'.repeat(64),
    title: 'layout-review',
    description: 'Check a layout.',
    scope: 'user',
  };
  await page.route('**/api/design-skills', (route) =>
    route.fulfill({
      json: [
        {
          id: skill.id,
          title: skill.title,
          description: skill.description,
          scope: skill.scope,
        },
      ],
    }),
  );
  await page.route('**/api/design-skills/' + skill.id, (route) =>
    route.fulfill({
      json: { ...skill, instructions: 'Check spacing.' },
    }),
  );
  let requests = 0;
  let workflowWrites = 0;
  page.on('request', (request) => {
    if (
      request.method() !== 'GET' &&
      /\/api\/workflows(?:\/|$)/.test(new URL(request.url()).pathname)
    )
      workflowWrites++;
  });
  await page.route('**/api/workflow-proposals', (route) => {
    const { request, definition, messages, designSkill } = route
      .request()
      .postDataJSON();
    expect(designSkill).toEqual({ id: skill.id, digest: skill.digest });
    expect(messages.at(-1)).toEqual({ role: 'user', text: request });
    requests++;
    if (requests === 1)
      return route.fulfill({
        json: { kind: 'answer', text: '**초안 검토**가 포함되어 있습니다.' },
      });
    if (requests === 2)
      return route.fulfill({
        json: { kind: 'question', text: '어느 단계에 추가할까요?' },
      });
    expect(
      messages.some(
        (item: { text: string }) => item.text === '어느 단계에 추가할까요?',
      ),
    ).toBe(true);
    if (requests === 4)
      expect(definition.steps[0].instructions).toBe('출처를 기록하세요.');
    const instructions =
      requests === 3 ? '출처를 기록하세요.' : '최종 출처만 기록하세요.';
    return route.fulfill({
      json: {
        kind: 'proposal',
        definition: {
          ...definition,
          steps: definition.steps.map((step: { id: string }) =>
            step.id === 'draft' ? { ...step, instructions } : step,
          ),
        },
      },
    });
  });
  const graph = page.getByLabel('작업 흐름 노드');
  const prompt = page.getByRole('textbox', { name: 'Prompt', exact: true });
  const original = await prompt.inputValue();
  const canvas = page.locator('#workflow-wire-canvas');
  const open = canvas.getByRole('button', { name: 'Ask AI', exact: true });
  await expect(open).toHaveText('Ask AI');
  await expect(open).toBeInViewport({ ratio: 1 });
  await expect(
    canvas.getByRole('button', { name: 'Brief', exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel('Chat scope')).toHaveCount(0);
  await expect(
    page.getByRole('textbox', { name: 'Message', exact: true }),
  ).toHaveCount(0);
  await open.click();
  const modal = page.getByRole('dialog', { name: 'Flow chat' });
  const input = modal.getByRole('textbox', { name: 'Message' });
  await expect(input).toBeFocused();
  await input.fill('$layout');
  await expect(
    modal.getByRole('option', { name: /layout-review/ }),
  ).toBeVisible();
  await input.press('Enter');
  await expect(
    modal.getByRole('button', { name: 'layout-review · Remove skill' }),
  ).toBeVisible();
  const apply = modal.getByRole('button', { name: 'Apply to draft' });
  const send = async (text: string) => {
    await input.fill(text);
    await input.press('Enter');
  };
  await send('어떤 검토 단계가 있나요?');
  await expect(modal.locator('[data-markdown-body] strong')).toHaveText(
    '초안 검토',
  );
  await expect(apply).toHaveCount(0);
  await send('출처 기록을 추가해 줘');
  await expect(modal.getByText('어느 단계에 추가할까요?')).toBeVisible();
  await send('첫 단계에 넣어 줘');
  await expect(apply).toBeEnabled();
  const wire = modal.getByLabel('변경안 와이어');
  await expect(wire).toBeHidden();
  await modal.getByText('View changes', { exact: true }).click();
  await expect(wire).toBeVisible();
  await expect(input).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(prompt).toHaveValue(original);
  await open.press('Enter');
  await expect(modal.getByText('어느 단계에 추가할까요?')).toBeVisible();
  await send('최종 출처만 남겨 줘');
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(modal.getByText(/편집 초안에 반영했습니다/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(prompt).toHaveValue('최종 출처만 기록하세요.');
  expect(workflowWrites).toBe(0);
  await expect(graph.locator('.react-flow__node')).toHaveCount(3);
});

test('leaves the editor only after saving or explicitly discarding', async ({
  page,
}) => {
  await prepareThreeStepDraft(page);
  await page.goto('/#/design');
  const prompt = page.getByRole('textbox', { name: 'Prompt', exact: true });
  const back = page.getByRole('button', { name: 'Back to Flows' });
  const dialog = page.getByRole('dialog', { name: '편집을 종료할까요?' });
  await prompt.fill('보존할 초안');
  await back.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(prompt).toHaveValue('보존할 초안');
  await page.getByRole('link', { name: 'Flows', exact: true }).click();
  await dialog.getByText('Keep editing').click();
  await expect(prompt).toHaveValue('보존할 초안');
  await back.click();
  await dialog.getByText('Save & leave').click();
  await expect(page).toHaveURL(/#\/library/);
  await page.getByRole('link', { name: 'Editor', exact: true }).click();
  await expect(prompt).toHaveValue('보존할 초안');
  await prompt.fill('버릴 변경');
  await page.route(
    '**/api/workflows/*',
    (route) => route.fulfill({ status: 500, json: { error: 'storage_error' } }),
    { times: 1 },
  );
  await back.click();
  await dialog.getByText('Save & leave').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(prompt).toHaveValue('버릴 변경');
  await page.goBack();
  await expect(dialog).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(dialog).toBeHidden();
  await expect(prompt).toHaveValue('버릴 변경');
  await back.click();
  await dialog.getByText('Discard & leave').click();
  await expect(page).toHaveURL(/#\/library\//);
  await page.getByRole('link', { name: 'Editor', exact: true }).click();
  await page.reload();
  await expect(prompt).toHaveValue('보존할 초안');
  await expect(page.getByText('Saved · v1', { exact: true })).toBeVisible();
});

test('review insertion, selection, and cancelling deletion preserve the draft', async ({
  page,
}) => {
  await page.goto('/#/design');
  const add = page.getByLabel('추가할 단계 유형');
  await add.selectOption('ai-review');
  const nodes = page.locator('.react-flow__node');
  await expect(nodes).toHaveCount(2);
  await expect(nodes.last()).not.toContainText('step-');
  await expect(
    page.getByText('AI review · Codex', { exact: true }).first(),
  ).toBeVisible();
  await add.selectOption('review');
  await expect(nodes).toHaveCount(3);
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  await page.getByRole('button', { name: 'Delete step', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('사용자 승인 대기');
  await page.keyboard.press('Escape');
  await expect(nodes).toHaveCount(3);
});
test('a Claude-only draft has no GPT run controls', async ({ page }) => {
  await page.goto('/#/design');
  await page.getByRole('button', { name: 'Tools', exact: true }).click();
  await page.getByLabel('담당 도구').selectOption('claude');
  await page.getByText('Run settings', { exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'GPT settings' })).toHaveCount(
    0,
  );
  await page.getByLabel('추가할 단계 유형').selectOption('task');
  await expect(
    page.getByRole('button', { name: 'GPT settings' }),
  ).toBeVisible();
});

for (const width of [390, 1440])
  test(
    'first instruction, validation and preview stay local at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
      await page.goto('/#/design');
      const button = (name: string) =>
        page.getByRole('button', { name, exact: true });
      const prompt = page.getByRole('textbox', { name: 'Prompt', exact: true });
      await button('Tools').click();
      await button('Save').press('Enter');
      await expect(prompt).toBeFocused();
      await button('Try example').press('Enter');
      await expect(prompt).toHaveValue(/회의 메모/);
      await expect(button('Try example')).toHaveCount(0);
      await button('Undo').click();
      await expect(prompt).toHaveValue('');
      await prompt.fill('기존 지침 유지');
      await button('Edit form').press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Question set' });
      await expect(button('Preview')).toBeDisabled();
      await dialog.getByRole('textbox').first().fill('이번 주 결정할 일은?');
      await button('Add question').click();
      await dialog.getByRole('textbox').last().fill('무엇이 필요한가요?');
      await dialog.getByLabel('Adapt to previous answers').last().check();
      await button('Preview').press('Enter');
      await dialog.getByLabel('Your answer').fill('preview-only');
      await dialog.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(dialog).toContainText('앞 답변');
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBeTruthy();
      await button('Back to edit').click();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      expect(
        await page.evaluate(() => JSON.stringify(sessionStorage)),
      ).not.toContain('preview-only');
      await expect(prompt).toHaveValue('기존 지침 유지');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
    },
  );
