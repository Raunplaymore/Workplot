import { prepareThreeStepDraft } from './three-step-draft.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { buildApp } from '../apps/server/src/app.js';

test.use({ hasTouch: true });

test('edits a saved flow by keyboard and passes that version through review to the runner', async ({
  page,
}) => {
  const folder = await mkdtemp(join(tmpdir(), 'studio-workflow-e2e-'));
  const prompts: string[] = [];
  const reviewText = Array.from(
    { length: 50 },
    (_, i) => `검토 항목 ${i + 1}의 근거를 확인했습니다.`,
  ).join('\n');
  const app = await buildApp(
    join(folder, 'fixture.sqlite'),
    undefined,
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
      async write(prompt) {
        prompts.push(prompt);
        return {
          kind: 'document',
          text:
            ['가상 초안 결과', reviewText, '가상 수정 결과'][
              prompts.length - 1
            ] ?? '예상하지 않은 호출',
        };
      },
    },
  );
  const headers = {
    host: '127.0.0.1:4310',
    origin: 'http://127.0.0.1:4310',
    'x-studio-client': 'browser',
  };
  try {
    const session = await app.inject({
      method: 'POST',
      url: '/api/session',
      headers,
    });
    const cookie = String(session.headers['set-cookie']).split(';')[0];
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const response = await app.inject({
        method:
          request.method() === 'PUT'
            ? 'PUT'
            : request.method() === 'POST'
              ? 'POST'
              : 'GET',
        url: new URL(request.url()).pathname,
        headers: {
          ...headers,
          cookie,
          'content-type': request.headers()['content-type'],
        },
        payload: request.postData() ?? undefined,
      });
      await route.fulfill({
        status: response.statusCode,
        contentType: String(
          response.headers['content-type'] ?? 'application/json',
        ),
        body: response.body,
      });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await prepareThreeStepDraft(page);
    await page.goto('/');
    await page.getByRole('link', { name: 'Editor', exact: true }).click();
    const reviewStep = page.getByRole('button', { name: '2. 초안 검토' });
    expect((await reviewStep.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await reviewStep.tap();
    await expect(page.getByLabel('편집할 단계')).toHaveValue('review');
    await page.getByRole('button', { name: '1. 초안 작성' }).tap();
    const editor = page.getByLabel('편집할 단계');
    const next = page.getByLabel('다음 단계 연결');
    const paths = page.getByLabel('작업 순서', { exact: true });
    await expect(paths.getByLabel('초안 검토 → 수정본 작성')).toHaveText(
      '↓ 승인 후',
    );
    await page
      .getByRole('button', { name: 'Connections', exact: true })
      .click();
    await expect(
      page.getByRole('status', { name: '선행 문서 연결' }),
    ).toHaveText(/자동 연결.*연결된 선행 문서 없음/);
    await next.selectOption('revision');
    await expect(
      page.getByText('연결되지 않은 흐름', { exact: false }),
    ).toBeVisible();
    await expect(paths.getByLabel('초안 작성 → 수정본 작성')).toBeVisible();
    await expect(paths.getByLabel('초안 검토 → 수정본 작성')).toHaveCount(0);
    await expect(paths.getByText('연결 없음', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('하나의 흐름');
    await editor.selectOption('revision');
    await page
      .getByRole('button', { name: 'Connections', exact: true })
      .click();
    await next.selectOption('review');
    await expect(editor.locator('option').last()).toHaveText('3. 초안 검토');
    await next.selectOption('draft');
    await expect(page.getByRole('alert')).toContainText('순환');
    await page.getByRole('button', { name: 'Discard changes' }).click();
    await expect(editor).toHaveValue('revision');
    await editor.selectOption('draft');
    await page
      .getByRole('button', { name: 'Flow settings', exact: true })
      .click();
    await page.getByLabel('플로우 이름').fill('브라우저 검증 흐름');
    await page.getByLabel('입력 자료').fill('가상 원본 자료');
    await page
      .getByRole('button', { name: 'Step properties', exact: true })
      .click();
    await page.getByRole('button', { name: 'Add', exact: true }).press('Enter');
    await expect(page.getByLabel('편집할 단계').locator('option')).toHaveCount(
      4,
    );
    await page
      .getByRole('button', { name: 'Step actions', exact: true })
      .press('Enter');
    await page.getByRole('menuitem', { name: 'Rename step' }).press('Enter');
    const stepName = page.getByLabel('단계 제목');
    await expect(stepName).toBeFocused();
    await stepName.fill('취소할 제목');
    await stepName.press('Escape');
    await expect(editor).toBeFocused();
    await page
      .getByRole('button', { name: 'Step actions', exact: true })
      .press('Enter');
    await page.getByRole('menuitem', { name: 'Rename step' }).press('Enter');
    await stepName.fill('임시 작업');
    await stepName.press('Enter');
    await page
      .getByRole('button', { name: 'Connections', exact: true })
      .click();
    await page.getByRole('button', { name: 'Move later' }).press('Enter');
    await expect(
      page.getByLabel('편집할 단계').locator('option').nth(2),
    ).toHaveText('3. 임시 작업');
    await page
      .getByRole('button', { name: 'Undo', exact: true })
      .press('Enter');
    await expect(
      page.getByLabel('편집할 단계').locator('option').nth(1),
    ).toHaveText('2. 임시 작업');
    await expect(
      page.getByRole('button', { name: 'Connections', exact: true }),
    ).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Delete step' }).press('Enter');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    await expect(page.getByLabel('편집할 단계').locator('option')).toHaveCount(
      3,
    );
    await page.getByLabel('편집할 단계').selectOption('draft');
    await page.route('**/api/workflow-proposals', (route) => {
      const body = route.request().postDataJSON();
      expect(body.messages[0].text).toBe('전체 흐름 평가');
      return route.fulfill({
        json: { kind: 'answer', text: '검토 단계가 연결되어 있습니다.' },
      });
    });
    await page.route('**/api/editor-chat', async (route) => {
      const body = route.request().postDataJSON();
      expect(body.target).toContain('초안 작성');
      const revise = body.messages.length > 1;
      if (revise) expect(body.messages[1].text).toBe('완료 기준을 보완하세요.');
      await route.fulfill({
        json: {
          answer: revise ? '수정안을 준비했습니다.' : '완료 기준을 보완하세요.',
          replacement: revise ? '검증된 지침' : '',
        },
      });
    });
    const askAi = page.getByRole('button', { name: 'Ask AI', exact: true });
    await expect(askAi).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: 'Message', exact: true }),
    ).toHaveCount(0);
    await askAi.press('Enter');
    const flowReview = page.getByRole('dialog', { name: 'Flow chat' });
    const flowMessage = flowReview.getByRole('textbox', { name: 'Message' });
    await flowMessage.fill('전체 흐름 평가');
    await flowMessage.press('Enter');
    await expect(
      flowReview.getByText('검토 단계가 연결되어 있습니다.'),
    ).toBeVisible();
    await expect(
      flowReview.getByRole('button', { name: 'Apply to draft' }),
    ).toHaveCount(0);
    const askAboutStep = flowReview.getByRole('button', {
      name: 'Ask about step',
    });
    await askAboutStep.press('Enter');
    await expect(flowReview).toBeHidden();
    const chat = page.getByRole('dialog', { name: 'Step chat' });
    const stepMessage = chat.getByRole('textbox', { name: 'Message' });
    await expect(stepMessage).toBeFocused();
    await stepMessage.fill('지침 평가');
    await stepMessage.press('Enter');
    await expect(chat.getByText('완료 기준을 보완하세요.')).toBeVisible();
    await expect(
      chat.getByRole('button', { name: 'Apply to draft' }),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(askAi).toBeFocused();
    await askAi.press('Enter');
    await askAboutStep.press('Enter');
    await stepMessage.fill('반영할 지침 제안');
    await stepMessage.press('Enter');
    await expect(
      chat.getByRole('textbox', { name: 'Message', exact: true }),
    ).toBeVisible();
    await expect(
      chat.getByText('반영할 지침 제안', { exact: true }),
    ).toBeVisible();
    await chat.getByRole('button', { name: 'Apply to draft' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Prompt')).toHaveValue('검증된 지침');
    await page.getByLabel('Prompt').fill('브라우저에서 편집한 지침');
    await page.getByRole('button', { name: 'Tools', exact: true }).click();
    await page.getByLabel('담당 도구').selectOption('claude');
    await expect(page.getByLabel('담당 도구')).toHaveValue('claude');
    await expect(
      page.getByText('AI task · Claude Code', { exact: true }).first(),
    ).toBeVisible();
    await page.getByLabel('담당 도구').selectOption('unassigned');
    await page
      .getByRole('button', { name: 'Save', exact: true })
      .press('Enter');
    await expect(page.getByText('Saved · v1', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Run saved version' }),
    ).toBeDisabled();
    const toolsPanel = page.getByRole('button', {
      name: 'Tools',
      exact: true,
    });
    if ((await toolsPanel.getAttribute('aria-expanded')) === 'false')
      await toolsPanel.click();
    await page.getByLabel('담당 도구').selectOption('codex');
    await expect(
      page.getByRole('button', { name: 'Run saved version' }),
    ).toBeDisabled();
    await page.getByLabel('작업 스킬').selectOption('source-check');
    const briefButton = page.getByRole('button', {
      name: 'Brief',
      exact: true,
    });
    const brief = page.getByRole('dialog', { name: 'Flow brief' });
    const plan = brief.getByRole('list', { name: '단계별 결과 전달' });
    await briefButton.press('Enter');
    await brief.getByLabel('업무 목표').fill('자료에 맞는 소개문 만들기');
    await brief.getByLabel('완료 기준').fill('주소와 영업시간이 정확함');
    await page.keyboard.press('Escape');
    await expect(briefButton).toBeFocused();
    await page.getByLabel('추가할 단계 유형').selectOption('ai-review');
    const steps = page.getByLabel('편집할 단계');
    await briefButton.click();
    await expect(plan.getByRole('listitem').nth(1)).toContainText('AI 검토');
    await page.keyboard.press('Escape');
    await steps.selectOption('revision');
    await page
      .getByRole('button', { name: 'Connections', exact: true })
      .click();
    await page.getByText('Input documents', { exact: true }).click();
    await page
      .getByRole('checkbox', { name: '직전 작업 문서 자동 연결' })
      .uncheck();
    await page
      .getByRole('checkbox', { name: '초안 작성', exact: true })
      .check();
    await expect(
      page.getByRole('checkbox', { name: 'AI 검토', exact: true }),
    ).toBeChecked();
    await briefButton.click();
    await expect(plan.getByRole('listitem').last()).toContainText(
      'AI 검토, 초안 작성',
    );
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('status', { name: '선행 문서 연결' }),
    ).toContainText('직접 선택');
    await expect(
      page.getByRole('status', { name: '선행 문서 연결' }),
    ).toContainText('초안 작성');
    await steps.selectOption({ label: '2. AI 검토' });
    await page
      .getByRole('button', { name: 'Connections', exact: true })
      .click();
    await page.getByRole('button', { name: 'Delete step' }).press('Enter');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'Save', exact: true })
      .press('Enter');
    await expect(page.getByText('Saved · v2', { exact: true })).toBeVisible();
    await briefButton.click();
    await expect(plan.getByRole('listitem').last()).not.toContainText(
      'AI 검토',
    );
    await expect(brief.getByLabel('완료 기준')).toHaveValue(
      '주소와 영업시간이 정확함',
    );
    await page.keyboard.press('Escape');
    await page
      .getByRole('button', { name: 'Undo', exact: true })
      .press('Enter');
    await page
      .getByRole('button', { name: 'Save', exact: true })
      .press('Enter');
    await expect(page.getByText('Saved · v3', { exact: true })).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Flow list' }).click();
    await page
      .getByLabel('저장한 플로우')
      .selectOption({ label: '브라우저 검증 흐름 · v3' });
    await page.getByRole('button', { name: 'Open flow' }).press('Enter');
    await expect(page.getByLabel('Prompt')).toHaveValue(
      '브라우저에서 편집한 지침',
    );
    await expect(page.getByLabel('작업 스킬')).toHaveValue('source-check');
    let releaseDocument!: () => void;
    const documentReady = new Promise<void>((resolve) => {
      releaseDocument = resolve;
    });
    await page.route('**/api/runs/*/results/*', async (route) => {
      await documentReady;
      await route.fallback();
    });
    await page
      .getByRole('button', { name: 'Run saved version' })
      .press('Enter');
    await expect(page.getByText('검토 후 계속할까요?')).toBeVisible();
    expect(prompts).toHaveLength(2);
    expect(JSON.parse(prompts[1]!)).toMatchObject({
      task: 'AI 검토',
      priorDocument: '가상 초안 결과\n',
    });
    expect(JSON.parse(prompts[0]!)).toMatchObject({
      workflow: {
        goal: '자료에 맞는 소개문 만들기',
        doneWhen: '주소와 영업시간이 정확함',
      },
      instructions: '브라우저에서 편집한 지침',
      source: '가상 원본 자료',
      skill: expect.stringContaining('자료의 사실'),
    });
    await expect(
      page.getByRole('button', { name: 'Approve and continue' }),
    ).toBeDisabled();
    releaseDocument();
    await expect(page.locator('[data-markdown-body]')).toHaveText(reviewText);
    const viewSource = page.getByRole('button', {
      name: 'View source',
      exact: true,
    });
    await viewSource.press('Enter');
    await expect(viewSource).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-markdown-source]')).toHaveText(reviewText);
    await expect(page.locator('[data-markdown-body]')).toHaveCount(0);
    await viewSource.press('Enter');
    await expect(viewSource).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-markdown-body]')).toHaveText(reviewText);
    await expect(
      page.getByRole('button', { name: 'Approve and continue' }),
    ).toBeEnabled();
    await page.evaluate(() => sessionStorage.removeItem('studio-run'));
    await page.reload();
    await page.getByRole('link', { name: 'Back to Runs', exact: true }).click();
    const pending = page.getByRole('button', { name: 'Awaiting input 1' });
    await pending.click();
    await page
      .getByRole('region', { name: 'Run list' })
      .locator('tbody')
      .getByRole('link')
      .first()
      .click();
    const reviewDocument = page.locator('#run-documents');
    await expect(
      reviewDocument.getByRole('button', { name: 'Approve and continue' }),
    ).toBeEnabled();
    await expect(
      page.getByRole('button', { name: 'Run details' }),
    ).toHaveAttribute('aria-expanded', 'false');
    await expect(
      page.getByRole('button', { name: 'Approve document and continue' }),
    ).toHaveCount(0);
    await expect(page.locator('[data-markdown-body]')).toHaveText(reviewText);
    const runDetails = page.getByRole('button', {
      name: 'Run details',
      exact: true,
    });
    await runDetails.tap();
    const documents = page.getByRole('region', { name: '결과 문서 탐색' });
    const draftFolder = documents.getByRole('button', {
      name: '초안 작성',
      exact: true,
    });
    const draftFile = documents.getByRole('button', {
      name: 'draft.md',
      exact: true,
    });
    await expect(draftFolder).toHaveAttribute('aria-expanded', 'false');
    await expect(draftFile).toBeHidden();
    await draftFolder.press('Enter');
    await expect(draftFolder).toHaveAttribute('aria-expanded', 'true');
    const reviewFilename = await documents
      .getByRole('button', { name: /\.md$/, pressed: true })
      .innerText();
    await page.evaluate((filename) => {
      const fetchDocument = window.fetch;
      window.fetch = async (input, init) => {
        const response = await fetchDocument(input, init);
        const match = String(input).match(
          /\/runs\/([^/]+)\/results\/draft\.md$/,
        );
        if (!match) return response;
        window.fetch = fetchDocument;
        const text = await response.text();
        response.text = () =>
          new Promise<string>((resolve) => {
            document.addEventListener('open-review-link', () => resolve(text), {
              once: true,
            });
            document.documentElement.dataset.reviewUrl =
              '#/runs/' + match[1] + '?file=' + encodeURIComponent(filename);
          });
        return response;
      };
    }, reviewFilename);
    await draftFile.tap();
    await expect(page.locator('html')).toHaveAttribute(
      'data-review-url',
      /\?file=.+\.md$/,
    );
    const destination = await page.evaluate(() => {
      const hash = document.documentElement.dataset.reviewUrl!;
      location.hash = hash;
      document.dispatchEvent(new Event('open-review-link'));
      return hash;
    });
    await expect(page).toHaveURL(new URL(destination, page.url()).href);
    await runDetails.tap();
    await expect(page.locator('[data-markdown-body]')).toHaveText(reviewText);
    await expect(
      reviewDocument.getByRole('button', { name: 'Approve and continue' }),
    ).toBeEnabled();
    await runDetails.tap();
    await draftFile.tap();
    await expect(page.locator('[data-markdown-body]')).toHaveText(
      '가상 초안 결과',
    );
    await expect(
      reviewDocument.getByRole('button', { name: 'Approve and continue' }),
    ).toBeDisabled();
    await reviewDocument
      .getByRole('button', { name: 'Open document for review' })
      .tap();
    await expect(page.locator('[data-markdown-body]')).toHaveText(reviewText);
    const reader = page.getByRole('region', { name: '실행 상세' });
    expect(
      await reader.evaluate((el) => el.scrollHeight > el.clientHeight),
    ).toBe(true);
    const jump = page.getByRole('button', { name: 'Go to review' });
    await jump.tap();
    await expect(page.getByText('검토 후 계속할까요?')).toBeInViewport();
    const approve = page.getByRole('button', { name: 'Approve and continue' });
    await expect(approve).toBeEnabled();
    await approve.tap();
    await expect(
      page.getByText('버전 3 · 완료', { exact: true }),
    ).toBeVisible();
    expect(prompts).toHaveLength(3);
    expect(JSON.parse(prompts[2]!)).toMatchObject({
      currentStepId: 'revision',
      inputDocuments: [
        { text: reviewText + '\n' },
        { stepId: 'draft', text: '가상 초안 결과\n' },
      ],
    });
    const documentToggle = page.getByRole('button', {
      name: 'Documents',
      exact: true,
    });
    await expect(documentToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(documents).toBeHidden();
    await documentToggle.press('Enter');
    await expect(documents).toBeVisible();
    const searchDocuments = documents.getByRole('button', {
      name: 'Search documents',
    });
    await searchDocuments.press('Enter');
    const searchPanel = page.getByRole('dialog', { name: 'Search documents' });
    const documentQuery = searchPanel.getByRole('searchbox');
    await expect(documentQuery).toBeFocused();
    await documentQuery.fill('근거를 확인했습니다.');
    await expect(searchPanel.locator('mark')).toHaveText(
      '근거를 확인했습니다.',
    );
    await searchPanel
      .getByRole('button')
      .filter({ has: page.locator('mark') })
      .press('Enter');
    await expect(searchPanel).toBeHidden();
    await expect(page.locator('[data-markdown-body]')).toContainText(
      '검토 항목 1',
    );
    await expect
      .poll(() =>
        page.evaluate(
          () => CSS.highlights.get('workplot-document-match')?.size,
        ),
      )
      .toBe(1);
    await expect(documentToggle).toHaveAttribute('aria-expanded', 'false');
    await documentToggle.press('Enter');
    await searchDocuments.press('Enter');
    await searchPanel.getByRole('button', { name: 'File name' }).click();
    await documentQuery.fill('revISION.md');
    await searchPanel
      .getByRole('button', { name: 'revision.md', exact: true })
      .click();
    await expect(page.locator('[data-markdown-body]')).toHaveText(
      '가상 수정 결과',
    );
    await documentToggle.press('Enter');
    const jumpTo = page.getByRole('button', { name: 'Jump to…' });
    await jumpTo.press('Enter');
    const activityPanel = page.getByRole('dialog', { name: 'Jump to…' });
    const activityQuery = activityPanel.getByRole('searchbox');
    await activityQuery.fill('Approval');
    await expect(
      activityPanel.getByText('승인 완료', { exact: true }),
    ).toBeVisible();
    await activityQuery.press('Escape');
    await expect(activityPanel).toBeHidden();
    await expect(jumpTo).toBeFocused();
    await jumpTo.press('Enter');
    await activityQuery.fill('Approval');
    await activityPanel.getByRole('link', { name: /승인 완료/ }).click();
    const activityLog = page.getByRole('dialog', { name: 'Run log' });
    await expect(activityLog.locator('[aria-current=true]')).toBeFocused();
    await activityLog.getByRole('button', { name: 'Close' }).click();
    await expect(activityLog).toBeHidden();
    if (!(await documents.isVisible())) await documentToggle.click();
    await expect(documents).toBeVisible();
    const finalFolder = documents.getByRole('button', {
      name: '수정본 작성',
      exact: true,
    });
    if ((await finalFolder.getAttribute('aria-expanded')) === 'false')
      await finalFolder.press('Enter');
    const revision = documents.getByRole('button', {
      name: 'revision.md',
      exact: true,
    });
    await revision.press('Enter');
    await expect(page.locator('[data-markdown-body]')).toContainText(
      '가상 수정 결과',
    );
    await expect(revision).toHaveAttribute('aria-pressed', 'true');
    const tree = documents.getByRole('button', { name: /^Documents/ });
    await tree.press('Space');
    await expect(revision).toBeHidden();
    await expect(page.locator('[data-markdown-body]')).toContainText(
      '가상 수정 결과',
    );
    await tree.press('Space');
    await expect(revision).toHaveAttribute('aria-pressed', 'true');

    const detailsToggle = page.getByRole('button', {
      name: 'Run details',
      exact: true,
    });
    const inspector = page.locator('#run-inspector');
    await documentToggle.press('Enter');
    await expect(documents).toBeHidden();
    await expect(inspector).toBeVisible();
    await expect(page.locator('[data-markdown-body]')).toContainText(
      '가상 수정 결과',
    );
    await documentToggle.press('Enter');
    await expect(revision).toHaveAttribute('aria-pressed', 'true');
    await detailsToggle.press('Enter');
    await expect(inspector).toBeHidden();
    await expect(documents).toBeVisible();
    await detailsToggle.press('Enter');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const sequence = inspector.getByRole('region', { name: '실행 순서' });
    const firstStep = sequence.getByRole('button', { name: /^초안 작성/ });
    await firstStep.press('Enter');
    const stepDialog = page.getByRole('dialog', { name: '초안 작성' });
    await expect(stepDialog).toContainText('실행 당시 지침');
    await page.keyboard.press('Escape');
    await expect(firstStep).toBeFocused();

    const reviseTool = inspector.getByRole('button', {
      name: 'Save instructions or rerun',
    });
    await reviseTool.press('Enter');
    const editDialog = page.getByRole('dialog', {
      name: 'Save instructions or rerun',
    });
    await editDialog.getByLabel('변경할 단계').selectOption('revision');
    await editDialog.getByLabel('새 작업 지침').fill('미저장 지침');
    await page.keyboard.press('Escape');
    await expect(reviseTool).toBeFocused();
    await reviseTool.press('Enter');
    await expect(editDialog.getByLabel('새 작업 지침')).toHaveValue(
      '미저장 지침',
    );
    await expect(
      editDialog.getByRole('button', { name: 'Close' }),
    ).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(editDialog).toBeHidden();

    const runLog = inspector.getByRole('button', {
      name: 'Run log',
      exact: true,
    });
    await runLog.press('Enter');
    const logDialog = page.getByRole('dialog', { name: 'Run log' });
    await expect(
      logDialog.getByRole('list', { name: '최근 실행 이벤트' }),
    ).toContainText('완료');
    await logDialog.getByRole('button', { name: 'Close' }).click();
    await expect(runLog).toBeFocused();
    await page.setViewportSize({ width: 1440, height: 960 });
    const documentsSeparator = page.getByRole('separator', {
      name: '문서 탐색과 본문 사이 너비 조절',
    });
    const detailsSeparator = page.getByRole('separator', {
      name: '문서와 실행 상세 사이 너비 조절',
    });
    await expect(documentsSeparator).toBeVisible();
    await expect(documentsSeparator).toHaveAttribute('aria-valuenow', '224');
    const paper = page.locator('[data-markdown-body]');
    const before = (await paper.boundingBox())!;
    const sidebar = (await documents.boundingBox())!;
    expect(before.x).toBeGreaterThan(sidebar.x + sidebar.width);
    const leftWidth = Number(
      await documentsSeparator.getAttribute('aria-valuenow'),
    );
    await documentsSeparator.press('ArrowRight');
    await expect(documentsSeparator).toHaveAttribute(
      'aria-valuenow',
      String(leftWidth + 24),
    );
    const rightWidth = Number(
      await detailsSeparator.getAttribute('aria-valuenow'),
    );
    await detailsSeparator.press('ArrowRight');
    await expect(detailsSeparator).toHaveAttribute(
      'aria-valuenow',
      String(rightWidth + 24),
    );
    await expect(documentsSeparator).toHaveAttribute(
      'aria-valuenow',
      String(leftWidth + 24),
    );
    await page.getByRole('button', { name: 'Edit saved flow' }).click();
    await expect(
      page.getByRole('button', { name: 'Flow settings', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Run settings', { exact: true })).toBeVisible();
    await page
      .getByRole('button', { name: 'Step properties', exact: true })
      .click();
    await expect(page.getByLabel('Prompt')).toHaveValue(
      '브라우저에서 편집한 지침',
    );
    await editor.selectOption({ label: '2. AI 검토' });
    const aiId = await editor.inputValue();
    const graph = page.locator('.react-flow');
    await graph.getByRole('button', { name: 'Fit View', exact: false }).click();
    const handle = (id: string, side: string) =>
      graph.locator(`[data-id="${id}"] .react-flow__handle.${side}`);
    const edge = graph.locator('.react-flow__edge').first();
    await edge.focus();
    await edge.press('Delete');
    await expect(graph.locator('.react-flow__edge')).toHaveCount(2);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(graph.locator('.react-flow__edge')).toHaveCount(3);
    await handle(aiId, 'source').dragTo(handle('revision', 'target'));
    await expect(
      page.getByText('연결되지 않은 흐름', { exact: false }),
    ).toBeVisible();
    await handle('revision', 'source').dragTo(handle('review', 'target'));
    await expect(editor.locator('option').last()).toHaveText('4. 초안 검토');
    await page.getByRole('link', { name: 'Runs', exact: true }).click();
    await page.goBack();
    await expect(editor.locator('option').last()).toHaveText('4. 초안 검토');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Saved · v4', { exact: true })).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Flow list' }).click();
    await page
      .getByLabel('저장한 플로우')
      .selectOption({ label: '브라우저 검증 흐름 · v4' });
    await page.getByRole('button', { name: 'Open flow', exact: true }).click();
    await expect(editor.locator('option').last()).toHaveText('4. 초안 검토');
    await expect(
      page.getByRole('button', { name: 'GPT settings', exact: true }),
    ).toBeHidden();
    await page.getByText('Run settings', { exact: true }).click();
    await page
      .getByRole('button', { name: 'GPT settings', exact: true })
      .click();
    const model = page.getByLabel('모델', { exact: true });
    await expect(model).toHaveValue('');
    await model.selectOption('custom');
    await page.getByLabel('모델 ID', { exact: true }).fill('gpt-6.1-sol');
    await model.selectOption({ label: 'Sol (gpt-6.2-sol)' });
    await expect(page.getByLabel('모델 ID', { exact: true })).toHaveCount(0);
    await page.getByLabel('추론 강도').selectOption('medium');
    await page.getByRole('button', { name: 'Run saved version' }).click();
    await expect(page.getByText('검토 후 계속할까요?')).toBeVisible();
    await page
      .getByRole('button', { name: 'Run details', exact: true })
      .click();
    const settings = page
      .getByRole('complementary', { name: '실행 상세 패널' })
      .getByRole('button', {
        name: 'Flow settings',
        exact: true,
      });
    await settings.press('Enter');
    const info = page.getByRole('dialog', { name: 'Flow settings' });
    const closeSettings = info.getByRole('button', { name: 'Close settings' });
    await expect(closeSettings).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(info.getByRole('button', { name: 'Activity' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(closeSettings).toBeFocused();
    await page.mouse.click(1, 1);
    await expect(info).toBeHidden();
    await expect(settings).toBeFocused();
    await settings.press('Enter');
    await expect(info.getByText('gpt-6.2-sol', { exact: true })).toBeVisible();
    await expect(info.getByText('medium', { exact: true })).toBeVisible();
    await info.getByRole('button', { name: 'Activity' }).click();
    await expect(
      info.getByRole('heading', { name: 'AI activity' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(settings).toBeFocused();
    await expect(info).toBeHidden();
    await settings.press('Enter');
    await expect(
      info.getByRole('button', { name: 'Settings', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await closeSettings.press('Enter');
    await expect(settings).toBeFocused();
    await expect(page.getByText('검토 후 계속할까요?')).toBeVisible();
    expect(
      prompts.slice(3).map((prompt) => JSON.parse(prompt).currentStepId),
    ).toEqual(['draft', aiId, 'revision']);
    await page.getByRole('button', { name: 'Stop run' }).click();
    await expect(
      page.getByText('버전 4 · 중단됨', { exact: false }),
    ).toBeVisible();
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    await app.close();
    await rm(folder, { recursive: true, force: true });
  }
});
