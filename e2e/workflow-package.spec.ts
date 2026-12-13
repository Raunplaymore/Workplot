import { expect, test } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { buildApp } from '../apps/server/src/app.js';
import {
  type WorkflowDefinition,
  type WorkflowPackage,
} from '@studio/contracts';

async function station(dir: string, name: string) {
  const prompts: string[] = [];
  const calls: string[] = [];
  const destination = { root: join(dir, name + '-skills'), port: 0 };
  const app = await buildApp(
    join(dir, name + '.sqlite'),
    resolve('apps/web/dist'),
    async () => [
      {
        id: 'codex',
        status: 'detected',
        version: '0.166.0',
        authentication: 'unchecked',
      },
    ],
    {
      ready: async () => '0.166.0',
      write: async (raw) => {
        calls.push(raw);
        prompts.push(JSON.parse(raw).instructions);
        return { kind: 'document', text: 'Verified team result' };
      },
    },
    undefined,
    undefined,
    destination,
  );
  const url = await app.listen({ host: '127.0.0.1', port: 0 });
  destination.port = Number(new URL(url).port);
  const headers = { origin: url, 'x-studio-client': 'browser' };
  const session = await app.inject({
    method: 'POST',
    url: '/api/session',
    headers: { ...headers, host: new URL(url).host },
  });
  const cookie = String(session.headers['set-cookie']).split(';')[0]!;
  async function create(def: WorkflowDefinition) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/workflows',
      headers: { ...headers, host: new URL(url).host, cookie },
      payload: def,
    });
    expect(response.statusCode).toBe(201);
    return response.json();
  }
  const get = async (path: string) =>
    (
      await app.inject({
        method: 'GET',
        url: '/api' + path,
        headers: { ...headers, host: new URL(url).host, cookie },
      })
    ).json();
  async function update(id: string, goal: string) {
    const current = await get('/workflows/' + id);
    const response = await app.inject({
      method: 'PUT',
      url: '/api/workflows/' + id,
      headers: { ...headers, host: new URL(url).host, cookie },
      payload: {
        baseVersion: current.version,
        definition: { ...current.definition, goal },
      },
    });
    expect(response.statusCode).toBe(200);
    return response.json();
  }
  return { app, url, create, prompts, calls, get, update };
}
test('moves selected flows to Trash and retries only the failed item', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const dir = await mkdtemp(join(tmpdir(), 'workplot-trash-'));
  const fixture = await station(dir, 'trash');
  try {
    const create = (name: string) =>
      fixture.create({
        name,
        steps: [
          {
            id: 'draft',
            kind: 'task',
            title: 'Draft',
            instructions: 'Create a short draft.',
            position: { x: 0, y: 0 },
          },
        ],
        links: [],
      });
    const first = await create('Trash first');
    const second = await create('Trash second');
    const kept = await create('Keep this flow');
    let rejectOnce = true;
    await page.route('**/api/workflows/' + second.id + '/location', (route) => {
      if (!rejectOnce) return route.continue();
      rejectOnce = false;
      return route.fulfill({ status: 409, json: { error: 'stale_version' } });
    });
    await page.goto(fixture.url + '/#/library');
    const confirmation = page.getByRole('dialog', { name: 'Move to Trash?' });
    const cancel = confirmation.getByRole('button', {
      name: 'Cancel',
      exact: true,
    });
    const confirm = confirmation.getByRole('button', {
      name: 'Move to Trash',
      exact: true,
    });
    await page.getByRole('button', { name: 'Trash first · Menu' }).click();
    await page.getByRole('menuitem', { name: /^Move to trash/ }).click();
    await expect(confirmation.getByRole('listitem')).toHaveText([
      'Trash first',
    ]);
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(confirmation).toHaveCount(0);
    const activeFlows = async () =>
      (
        (await fixture.get('/library')) as Array<{
          id: string;
          location: string;
        }>
      )
        .filter((item) => item.location === 'active')
        .map((item) => item.id);
    expect(await activeFlows()).toEqual(
      expect.arrayContaining([first.id, second.id, kept.id]),
    );
    const select = page.getByRole('button', {
      name: 'Select flows',
      exact: true,
    });
    await select.press('Enter');
    await expect(
      page.getByRole('button', { name: 'Cancel selection' }),
    ).toBeFocused();
    const firstBox = page.getByRole('checkbox', { name: 'Trash first' });
    const secondBox = page.getByRole('checkbox', { name: 'Trash second' });
    await firstBox.press('Space');
    await secondBox.check();
    const moveTwo = page.getByRole('button', {
      name: 'Move 2 selected flows to Trash',
    });
    await moveTwo.click();
    await expect(confirmation).toContainText('2개 플로우');
    const targets = confirmation.getByRole('listitem');
    await expect(targets).toHaveCount(2);
    await expect(targets.filter({ hasText: 'Trash first' })).toBeVisible();
    await expect(targets.filter({ hasText: 'Trash second' })).toBeVisible();
    await targets.first().click();
    await expect(confirmation).toBeVisible();
    await page.mouse.click(2, 2);
    await expect(confirmation).toHaveCount(0);
    await expect(moveTwo).toBeFocused();
    await expect(firstBox).toBeChecked();
    await expect(secondBox).toBeChecked();
    expect(await activeFlows()).toEqual(
      expect.arrayContaining([first.id, second.id, kept.id]),
    );
    await moveTwo.click();
    await confirm.click();
    await expect(
      page.getByText(
        '1개 플로우를 휴지통으로 옮겼습니다. 1개를 옮기지 못했습니다.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(firstBox).toHaveCount(0);
    await expect(secondBox).toBeChecked();
    await expect(
      page.getByRole('checkbox', { name: 'Keep this flow' }),
    ).not.toBeChecked();
    await page
      .getByRole('button', { name: 'Move 1 selected flows to Trash' })
      .click();
    await expect(confirmation.getByRole('listitem')).toHaveText([
      'Trash second',
    ]);
    await confirm.click();
    await expect(select).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    const trash = page
      .locator('main > header')
      .getByRole('link', { name: 'Open Trash' });
    await expect(trash).toBeInViewport({ ratio: 1 });
    await trash.press('Enter');
    await expect(page).toHaveURL(/#\/library\?folder=trash$/);
    await expect(
      page.getByRole('combobox', { name: '플로우 위치' }),
    ).toHaveValue('trash');
    await expect(
      page.getByRole('button', { name: 'Trash first', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Trash second', exact: true }),
    ).toBeVisible();
    await expect(select).toHaveCount(0);
    const entries = await fixture.get('/library');
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first.id, location: 'trash' }),
        expect.objectContaining({ id: second.id, location: 'trash' }),
        expect.objectContaining({ id: kept.id, location: 'active' }),
      ]),
    );
  } finally {
    await fixture.app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('downloads a linked workflow and previews, installs and reopens it in another Library', async ({
  browser,
}) => {
  const dir = await mkdtemp(join(tmpdir(), 'workplot-share-'));
  const sender = await station(dir, 'sender');
  const receiver = await station(dir, 'receiver');
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  try {
    const step = {
      id: 'check',
      kind: 'task' as const,
      title: 'Read change',
      instructions: 'Compare both revisions.',
      position: { x: 0, y: 0 },
      workspaceAccess: 'read-only' as const,
    };
    const child = await sender.create({
      name: 'Reusable review',
      input: 'private prompt input',
      steps: [step],
      links: [],
    });
    const parent = await sender.create({
      name: 'Review pipeline',
      input: 'private project notes',
      steps: [
        {
          ...step,
          instructions: 'Run the linked flow.',
          workflowRef: { id: child.id, version: child.version },
        },
        {
          id: 'approval',
          title: 'Team approval',
          kind: 'review',
          position: { x: 260, y: 0 },
        },
      ],
      links: [{ from: step.id, to: 'approval' }],
    });
    const p = await context.newPage();
    await p.goto(sender.url + '/#/library/' + parent.id);
    const menuTrigger = p.getByRole('button', {
      name: 'Review pipeline · Menu',
      exact: true,
    });
    const menu = p.getByRole('menu', { name: 'Review pipeline 작업' });
    await menuTrigger.press('ArrowUp');
    await expect(
      menu.getByRole('menuitem', { name: /^Move to trash/ }),
    ).toBeFocused();
    await p.keyboard.press('Home');
    await expect(
      menu.getByRole('menuitem', { name: 'Run with new input…' }),
    ).toBeFocused();
    await p.keyboard.press('Escape');
    await expect(menuTrigger).toBeFocused();
    await expect(menuTrigger).toHaveAttribute('aria-expanded', 'false');
    await menuTrigger.press('Enter');
    const download = p.waitForEvent('download');
    await p.getByRole('menuitem', { name: 'Export flow', exact: true }).click();
    await p.getByRole('button', { name: 'Flow JSON' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.workplot\.json$/);
    const path = join(dir, file.suggestedFilename());
    await file.saveAs(path);
    const content = await readFile(path, 'utf8');
    const payload = JSON.parse(content) as WorkflowPackage;
    expect(payload.workflows).toHaveLength(2);
    expect(content).not.toContain('private');
    await p.goto(receiver.url + '/#/library');
    const upload = p.getByLabel('Flow package', { exact: true });
    await upload.setInputFiles(path);
    const dialog = p.getByRole('dialog', {
      name: 'Import flow',
      exact: true,
    });
    await expect(
      dialog.getByText('Reusable review · v1', { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByText(/Tools & access.*Read only/).first(),
    ).toBeVisible();
    await dialog
      .getByRole('button', { name: 'Import flow', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    const flowRow = p.getByRole('button', {
      name: 'Review pipeline',
      exact: true,
    });
    const inlinePanel = p.getByRole('article', { name: 'Review pipeline' });
    await expect(inlinePanel).toBeVisible();
    await expect(
      p.getByText('Imported from v1 · Matches imported version'),
    ).toBeVisible();
    const received = p.url();
    expect(received.split('#')[1]).not.toContain(parent.id);
    await upload.setInputFiles(path);
    await dialog.getByRole('button', { name: 'Open installed flow' }).click();
    await expect(dialog).toHaveCount(0);
    expect(p.url()).toBe(received);
    const search = p.getByRole('searchbox');
    await expect(search).toBeVisible();
    await expect(p.getByRole('button', { name: / · Menu$/ })).toHaveCount(2);
    await flowRow.press('Enter');
    await expect(inlinePanel).toHaveCount(0);
    await search.fill('Review pipeline');
    await search.press('Enter');
    await expect(flowRow).toBeFocused();
    await expect(inlinePanel).toBeVisible();
    await p.goBack();
    await expect(search).toHaveValue('Review pipeline');
    await expect(inlinePanel).toHaveCount(0);
    await search.press('Enter');
    await expect(flowRow).toBeFocused();
    await expect(inlinePanel).toBeVisible();
    const composer = p.getByRole('region', { name: 'New run', exact: true });
    const input = composer.getByRole('group', { name: 'Input', exact: true });
    const execution = composer.getByRole('group', { name: 'Execution' });
    await expect(
      input.getByRole('button', { name: 'New input' }),
    ).toBeVisible();
    await expect(
      input.getByRole('button', { name: 'Run selected input' }),
    ).toHaveCount(0);
    await expect(
      execution.getByRole('button', { name: 'Run selected input' }),
    ).toBeDisabled();
    await composer.getByRole('button', { name: 'Run options' }).press('Enter');
    await composer
      .getByPlaceholder('이번 실행에서 맡길 일을 적어 주세요.')
      .fill('Check the selected material');
    await composer.getByRole('button', { name: 'Run options' }).press('Enter');
    const emptyInput = input
      .getByRole('button', { name: 'New input' })
      .locator('..');
    const fieldBounds = (await emptyInput.boundingBox())!;
    await emptyInput.click({
      position: { x: fieldBounds.width - 12, y: fieldBounds.height / 2 },
    });
    await p.getByLabel('이번 작업 자료').fill('New material on the receiver');
    const started = p.waitForRequest(
      (req) =>
        req.method() === 'POST' && new URL(req.url()).pathname === '/api/runs',
    );
    await p.getByRole('button', { name: 'Add input', exact: true }).click();
    await p.getByRole('button', { name: 'New input', exact: true }).click();
    const newInput = p.getByRole('dialog', { name: 'New input' });
    await expect(newInput).toBeVisible();
    await newInput.getByLabel('이번 작업 자료').fill('Draft kept on dismiss');
    await p.mouse.click(2, 2);
    await expect(newInput).toBeHidden();
    await p.getByRole('button', { name: 'New input', exact: true }).click();
    await expect(newInput.getByLabel('이번 작업 자료')).toHaveValue(
      'Draft kept on dismiss',
    );
    await p.keyboard.press('Escape');
    await p.getByRole('button', { name: /^Select input ·/ }).click();
    await expect(p.locator('[popover]:popover-open pre')).toHaveText(
      'New material on the receiver',
    );
    await p.getByRole('button', { name: 'Done', exact: true }).click();
    await p
      .getByRole('button', { name: 'Run selected input', exact: true })
      .click();
    expect((await started).postDataJSON().taskRequest).toBe(
      'Check the selected material',
    );
    expect((await started).postDataJSON().material.source).toBe(
      'New material on the receiver',
    );
    const runId = (await started).postDataJSON().id;
    await expect
      .poll(
        async () =>
          (await receiver.get('/runs/' + runId + '/view')).summary.status,
      )
      .toBe('waiting');
    const run = await receiver.get('/runs/' + runId + '/view');
    expect(run.results).toEqual(['check.md']);
    expect(run.gate).toBeTruthy();
    expect(run.stepId).toBe('approval');
    expect(receiver.prompts).toEqual([step.instructions]);
    expect(sender.prompts).toEqual([]);
    const receiverId = new URL(received).hash.split('/').at(-1)!;
    await receiver.update(receiverId, 'Local review criteria');
    const update = await sender.update(parent.id, 'Published review criteria');
    const newer = await sender.get(
      '/workflows/' + parent.id + '/versions/' + update.version + '/package',
    );
    const uploadUpdate = () =>
      upload.setInputFiles({
        name: 'review-v2.workplot.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(newer)),
      });
    await p.goto(received);
    await expect(
      p.getByText('Imported from v1 · Locally modified'),
    ).toBeVisible();
    await expect(
      composer.getByRole('button', { name: /^Select input ·/ }),
    ).toHaveCount(0);
    await uploadUpdate();
    const changes = dialog.getByRole('region', { name: 'Changes' });
    await expect(changes).toContainText('Local review criteria');
    await expect(changes).toContainText('Published review criteria');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    expect(
      (await receiver.get('/workflows/' + receiverId)).definition.goal,
    ).toBe('Local review criteria');
    await uploadUpdate();
    await dialog
      .getByRole('button', { name: 'Update flow', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(
      p.getByText('Imported from v2 · Matches imported version'),
    ).toBeVisible();
    expect(
      (await receiver.get('/workflows/' + receiverId)).definition.goal,
    ).toBe('Published review criteria');
    expect(
      (await receiver.get('/runs/' + runId + '/view')).summary.workflowVersion,
    ).toBe(1);
  } finally {
    await context.close();
    await receiver.app.close();
    await sender.app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('builds a scoped interview plugin and passes the approved edit to a pinned caller across workspaces', async ({
  browser,
}) => {
  const dir = await mkdtemp(join(tmpdir(), 'workplot-plugin-'));
  const sender = await station(dir, 'creator');
  const receiver = await station(dir, 'team');
  const page = await browser.newPage();
  try {
    const task = {
      id: 'interview',
      kind: 'task' as const,
      title: 'Design interview',
      position: { x: 0, y: 0 },
      instructions: 'Record the submitted answers.',
    };
    const source = await sender.create({
      name: 'Design practice',
      input: 'PRIVATE USER ANSWER',
      inputFields: ['Case'],
      steps: [
        {
          ...task,
          questionSet: [
            {
              prompt: 'Which case?',
              kind: 'short',
              required: true,
              adaptive: false,
            },
            {
              prompt: 'Which constraint?',
              kind: 'choice',
              choices: ['Capacity', 'Latency'],
              required: true,
              adaptive: false,
            },
          ],
        },
        { ...task, id: 'brief', title: 'Draft a brief' },
        {
          id: 'submit',
          kind: 'review',
          title: 'Approve the brief',
          position: { x: 480, y: 0 },
        },
        { ...task, id: 'assess', title: 'Grade the answer' },
      ],
      links: [
        { from: 'interview', to: 'brief' },
        { from: 'brief', to: 'submit' },
        { from: 'submit', to: 'assess' },
      ],
    });
    const next = await receiver.create({
      name: 'Development intake',
      steps: [
        {
          ...task,
          id: 'plan',
          title: 'Plan the change',
          instructions: 'Plan from the approved brief.',
        },
      ],
      links: [],
    });
    await page.goto(sender.url + '/#/library/' + source.id);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Plugin', exact: true }).click();
    await dialog.getByLabel('Plugin name').fill('Brief interview');
    await expect(dialog.getByLabel('Include through')).toHaveValue('submit');
    await dialog.getByLabel('Expected input').fill('A case to design');
    await dialog.getByLabel('Returned document').fill('Reviewed brief');
    await dialog
      .getByLabel('Shareable sample (optional)')
      .fill('Case: Example seat reservation');
    const fileEvent = page.waitForEvent('download');
    await dialog
      .getByRole('button', { name: 'Save and export plugin' })
      .click();
    await expect(
      page.getByRole('article', { name: 'Brief interview', exact: true }),
    ).toBeVisible();

    const path = join(dir, 'brief.workplot.json');
    await (await fileEvent).saveAs(path);
    const raw = await readFile(path, 'utf8');
    expect(raw).not.toContain('PRIVATE USER ANSWER');
    expect(raw).not.toContain('Grade the answer');
    const bundle = JSON.parse(raw) as WorkflowPackage;
    expect(bundle.root.id).not.toBe(source.id);
    expect(bundle.workflows[0]!.definition.steps[1]).toMatchObject({
      workspaceAccess: 'read-only',
    });
    await page.goto(receiver.url + '/#/library');
    await page.getByLabel('Flow package').setInputFiles(path);
    await expect(
      dialog.getByRole('region', { name: 'Plugin details' }),
    ).toContainText('Reviewed brief');
    await dialog.getByRole('button', { name: 'Install plugin' }).click();
    await expect(dialog).toHaveCount(0);
    const installedId = new URL(page.url()).hash.split('/').at(-1)!;
    await expect(page.getByRole('article')).toContainText('Reviewed brief');
    await page.getByRole('button', { name: 'Run plugin', exact: true }).click();
    await dialog.getByRole('button', { name: 'Use sample input' }).click();
    await expect(dialog.getByLabel('이번 작업 자료')).toHaveValue(
      'Case: Example seat reservation',
    );
    const sampleStart = page.waitForRequest(
      (req) =>
        req.method() === 'POST' && new URL(req.url()).pathname === '/api/runs',
    );
    await dialog
      .getByRole('button', { name: 'Start run', exact: true })
      .click();
    const sampleId = (await sampleStart).postDataJSON().id;
    const interview = page.getByRole('region', { name: 'Interview form' });
    const paper = page.locator('#run-documents');
    const details = page.getByRole('button', { name: 'Run details' });
    await expect(
      interview.getByRole('heading', { name: 'Which case?' }),
    ).toBeInViewport();
    await expect(
      interview.getByRole('button', { name: 'Next' }),
    ).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Flow settings' }),
    ).toBeHidden();
    const answer = interview.getByLabel('Your answer');
    await answer.fill('Sample reservation.');
    await details.press('Enter');
    await expect(
      page.getByRole('button', { name: 'Flow settings' }),
    ).toBeVisible();
    await details.press('Enter');
    await page.reload();
    await expect(answer).toHaveValue('Sample reservation.');
    await page.screenshot({
      path: test.info().outputPath('interview-desktop.png'),
    });
    await interview.getByRole('button', { name: 'Next' }).press('Enter');
    await expect(
      interview.getByRole('heading', { name: 'Which constraint?' }),
    ).toBeVisible();
    await interview.getByRole('radio', { name: 'Capacity' }).check();
    await interview.getByRole('button', { name: 'Finish form' }).press('Enter');
    await expect(paper.locator('[data-markdown-body]')).toHaveText(
      'Verified team result',
    );
    await expect(
      paper.getByRole('button', { name: 'Approve and continue' }),
    ).toBeEnabled();
    expect((await receiver.get('/runs/' + sampleId + '/view')).gate.kind).toBe(
      'review',
    );
    await page.goto(receiver.url + '/#/library/' + installedId);
    const resume = page
      .getByRole('navigation', { name: 'Awaiting input' })
      .getByRole('link', { name: /Review document/ });
    await expect(resume).toBeInViewport({ ratio: 1 });
    await expect(resume).toHaveAttribute(
      'href',
      '#/runs/' + sampleId + '/review',
    );
    const settings = page.getByRole('button', {
      name: 'Flow settings',
      exact: true,
    });
    await expect(page.getByRole('region', { name: '예약 실행' })).toBeHidden();
    await settings.press('Enter');
    await expect(
      dialog.getByRole('button', { name: 'Add schedule' }),
    ).toBeEnabled();
    const skill = dialog.getByRole('button', {
      name: 'Register as Codex skill',
    });
    await expect(skill).toBeVisible();
    await dialog.getByRole('button', { name: 'Add schedule' }).press('Enter');
    const material = dialog.getByLabel('예약 원본 자료');
    await material.fill('Unsaved schedule material');
    await skill.press('Enter');
    const skillName = dialog.getByLabel('Codex 스킬 이름');
    await skillName.fill('unsaved-draft');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(settings).toBeFocused();
    await settings.press('Enter');
    await expect(material).toHaveValue('Unsaved schedule material');
    await expect(skillName).toHaveValue('unsaved-draft');
    await dialog.getByRole('button', { name: 'Close settings' }).press('Enter');
    await expect(settings).toBeFocused();
    await resume.click();
    await paper.getByRole('button', { name: 'Approve and continue' }).click();
    await expect
      .poll(
        async () =>
          (await receiver.get('/runs/' + sampleId + '/view')).summary.status,
      )
      .toBe('completed');
    await page.goto(receiver.url + '/#/library/' + installedId);
    const connect = page.getByRole('button', { name: 'Connect to flow' });
    await connect.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(connect).toBeFocused();
    await connect.click();
    await dialog.getByLabel('Destination flow').selectOption(next.id);
    await expect(dialog.getByLabel('Send result to')).toHaveValue('plan');
    const preview = dialog.getByRole('region', { name: 'Connection preview' });
    await expect(preview).toContainText('After · v2');
    await expect(preview).toContainText('Brief interview · v1');
    await expect(preview).toContainText('승인 후 전달 · Reviewed brief');

    await dialog.getByRole('button', { name: 'Save new version' }).click();
    await expect(
      page.getByRole('article', { name: next.definition.name, exact: true }),
    ).toBeVisible();
    const parent = await receiver.get('/workflows/' + next.id);
    const call = parent.definition.steps[0];
    expect(parent.version).toBe(2);
    expect(parent.definition.inputFields).toEqual(['Case']);
    expect(call.workflowRef).toEqual({ id: installedId, version: 1 });
    await sender.update(bundle.root.id, 'Added guidance');
    const update = await sender.get(
      '/workflows/' + bundle.root.id + '/versions/2/package',
    );
    await page.getByLabel('Flow package').setInputFiles({
      name: 'brief-v2.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(update)),
    });
    await expect(dialog.getByRole('region', { name: 'Changes' })).toContainText(
      'Added guidance',
    );
    await dialog.getByRole('button', { name: 'Update plugin' }).click();
    await expect(dialog).toHaveCount(0);
    expect((await receiver.get('/workflows/' + installedId)).version).toBe(2);
    expect(
      (await receiver.get('/workflows/' + next.id)).definition.steps[0]
        .workflowRef.version,
    ).toBe(1);

    await page.goto(receiver.url + '/#/library/' + next.id);
    await page.getByRole('button', { name: 'New input', exact: true }).click();
    await page.getByLabel('이번 작업 자료').fill('Case: New team case');
    const started = page.waitForRequest(
      (req) =>
        req.method() === 'POST' && new URL(req.url()).pathname === '/api/runs',
    );
    await page.getByRole('button', { name: 'Add input', exact: true }).click();
    await page.reload();
    await expect(
      page.getByRole('button', { name: 'Select input · Case: New team case' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'New input', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Close' })
      .click();
    await page.getByRole('button', { name: /^Select input ·/ }).click();
    await expect(page.locator('[popover]:popover-open pre')).toHaveText(
      'Case: New team case',
    );
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page
      .getByRole('button', { name: 'Run selected input', exact: true })
      .click();
    expect((await started).postDataJSON().material.source).toBe(
      'Case: New team case',
    );
    const runId = (await started).postDataJSON().id;
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(answer).toBeInViewport();
    await answer.fill('Last seat concurrency.');
    await details.click();
    await expect(interview).toBeHidden();
    await details.click();
    await expect(answer).toHaveValue('Last seat concurrency.');
    await answer.focus();
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: test.info().outputPath('interview-mobile.png'),
    });
    await interview.getByRole('button', { name: 'Next' }).click();
    await interview.getByRole('radio', { name: 'Capacity' }).check();
    await interview.getByRole('button', { name: 'Finish form' }).click();
    await expect(
      paper.getByRole('button', { name: 'Approve and continue' }),
    ).toBeEnabled();
    const view = () => receiver.get('/runs/' + runId + '/view');
    expect((await view()).stepId).toBe(call.id + '--submit');
    expect(receiver.prompts).not.toContain('Plan from the approved brief.');
    expect(receiver.calls.join(' ')).toContain('Last seat concurrency.');
    await page.getByRole('button', { name: 'Edit document' }).click();
    await page
      .getByLabel('승인할 수정본')
      .fill('Approved reservation brief, exactly one seat.');
    const warning = page.waitForEvent('dialog').then(async (dialog) => {
      expect(dialog.type()).toBe('beforeunload');
      await dialog.dismiss();
    });
    await page.evaluate(() => window.location.reload());
    await warning;
    await expect(page.getByLabel('승인할 수정본')).toHaveValue(
      'Approved reservation brief, exactly one seat.',
    );
    await page.getByRole('button', { name: 'Approve edits' }).click();
    await expect
      .poll(async () => (await view()).summary.status)
      .toBe('completed');
    const downstream = JSON.parse(receiver.calls.at(-1)!);
    expect(downstream.instructions).toBe('Plan from the approved brief.');
    expect(downstream.inputDocuments).toMatchObject([
      {
        filename: call.id + '.md',
        text: 'Approved reservation brief, exactly one seat.',
      },
    ]);
  } finally {
    await page.close();
    await receiver.app.close();
    await sender.app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('opens a saved flow from Library, saves and runs it from Editor, then reviews it from Runs', async ({
  browser,
}, info) => {
  const dir = await mkdtemp(join(tmpdir(), 'workplot-actions-'));
  const fixture = await station(dir, 'actions');
  try {
    for (const width of [390, 1440]) {
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        hasTouch: width === 390,
      });
      const page = await context.newPage();
      try {
        const name = 'Shared workflow ' + width;
        const flow = await fixture.create({
          name,
          input: 'Sample local input',
          steps: [
            {
              id: 'draft',
              kind: 'task',
              title: 'Draft',
              instructions: 'Read the sample.',
              position: { x: 0, y: 0 },
            },
            {
              id: 'review',
              kind: 'review',
              title: 'Review',
              position: { x: 250, y: 0 },
            },
          ],
          links: [{ from: 'draft', to: 'review' }],
        });
        await page.goto(fixture.url + '/#/library');
        const search = page.getByRole('searchbox');
        await search.fill(name);
        await search.press('Enter');
        const more = page.getByRole('button', { name: name + ' · Menu' });
        expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await more.press('ArrowDown');
        await page
          .getByRole('menuitem', { name: 'Edit', exact: true })
          .press('Enter');
        await expect(page).toHaveURL(/#\/design\//);
        const edit = page.getByRole('textbox', { name: 'Prompt', exact: true });
        const save = page.getByRole('button', { name: 'Save', exact: true });
        const run = page.getByRole('button', {
          name: 'Run saved version',
          exact: true,
        });
        const instructions =
          'Use the sample input to verify the new prompt at ' + width + ' px.';
        await edit.fill(instructions);
        await expect(save).toHaveAttribute('data-action-emphasis', 'primary');
        expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await expect(run).toBeDisabled();
        await save.press('Enter');
        await expect(
          page.getByText('Saved · v2', { exact: true }),
        ).toBeVisible();
        await expect(run).toBeEnabled();
        await expect(run).toHaveAttribute('data-action-emphasis', 'primary');
        expect((await run.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await page.screenshot({
          path: info.outputPath('editor-actions-' + width + '.png'),
        });
        await run.press('Enter');
        await expect(page.getByText('검토 후 계속할까요?')).toBeVisible();
        const id = new URL(page.url()).hash.split('/')[2]!;
        await page.getByRole('link', { name: 'Runs', exact: true }).click();
        await page
          .getByRole('link', { name: name + ' v2', exact: true })
          .press('Enter');
        await expect(page.locator('[data-markdown-body]')).toHaveText(
          'Verified team result',
        );
        const approve = page.getByRole('button', {
          name: 'Approve and continue',
        });
        await expect(approve).toBeEnabled();
        expect((await approve.boundingBox())!.height).toBeGreaterThanOrEqual(
          44,
        );
        await approve.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: info.outputPath('review-actions-' + width + '.png'),
        });
        await approve.press('Enter');
        await expect
          .poll(
            async () => (await fixture.get('/runs/' + id + '/view')).summary,
          )
          .toMatchObject({
            workflowId: flow.id,
            workflowVersion: 2,
            status: 'completed',
          });
        expect(fixture.prompts.at(-1)).toBe(instructions);
      } finally {
        await context.close();
      }
    }
  } finally {
    await fixture.app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
