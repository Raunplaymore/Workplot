import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import definition from '../qa/workflow.json' with { type: 'json' };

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
  await page.route('**/api/flow-chat', async (route) => {
    requests.push(route.request().postDataJSON().history);
    if (requests.length === 1) {
      await first;
      await route.abort().catch(() => {});
      return;
    }
    await route.fulfill({
      json: {
        answer: '영업 기록과 공유 전에 확인할 기준을 정할까요?',
        method: null,
      },
    });
  });

  try {
    await page.goto('/');
    await expect(page).toHaveURL(/#\/new$/);
    const find = page.getByRole('button', { name: 'Find a Flow', exact: true });
    await expect(find).toBeEnabled();
    await find.press('Enter');
    const match = page.getByRole('dialog', { name: 'Find a Flow' });
    await expect(match.getByLabel('업무 목표', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(find).toBeFocused();
    const input = page.getByRole('textbox', { name: 'Message', exact: true });
    const send = page.getByRole('button', { name: 'Send message' });
    const thread = page.getByRole('log', { name: 'Conversation' });
    const userMessage = thread.locator('[data-speaker="user"]');
    const retry = thread.getByRole('button', { name: 'Retry reply' });

    await input.fill(prompt);
    await page.getByRole('link', { name: 'Flows', exact: true }).click();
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
    const create = page.getByRole('button', {
      name: 'Create Flow',
      exact: true,
    });
    await expect(create).toBeEnabled();
    await page.reload();
    await expect(input).toHaveValue(next);
    expect(requests).toEqual([
      [{ role: 'user', text: prompt }],
      [{ role: 'user', text: prompt }],
    ]);
    await page.route('**/api/workflow-proposals', (route) =>
      route.fulfill({ json: { kind: 'proposal', definition } }),
    );
    await create.click();
    await expect(page).toHaveURL(/#\/design\?setup=skill$/);
    await expect(
      page.getByText('Unsaved changes', { exact: true }).first(),
    ).toBeVisible();
  } finally {
    releaseFirst();
  }
});

for (const width of [390, 1440]) {
  test(
    'creates an editable Flow with setup guidance at ' + width + 'px',
    async ({ page }) => {
      await page.setViewportSize({ width, height: 850 });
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
      const method = {
        name: '회의 결정 요약',
        instructions: '새 회의 자료에서 결정과 담당자를 정리하세요.',
        review: true,
      };
      const revised = {
        ...method,
        instructions:
          method.instructions + ' 담당자가 없는 결정을 따로 묶으세요.',
      };
      const note =
        '회의: 금요일 배포. 민아 담당. 공지는 담당자 미정. 결정과 담당자만 정리하고 내가 검토할게.';
      const correction = '담당자가 없는 결정은 따로 묶어 줘.';
      const first = '- 금요일 배포 — 민아\n- 공지 — 담당 미정';
      const second = '## 결정\n- 금요일 배포 — 민아\n\n## 담당 미정\n- 공지';
      let proposals = 0;
      const flow = {
        name: revised.name,
        steps: [
          {
            id: 'draft',
            kind: 'task',
            agent: 'codex',
            title: revised.name,
            instructions: revised.instructions,
            position: { x: 0, y: 90 },
          },
          {
            id: 'verify',
            kind: 'task',
            agent: 'codex',
            title: '원본 대조',
            instructions: '요약에 포함된 결정과 담당자를 원본과 대조하세요.',
            inputFrom: ['draft'],
            position: { x: 240, y: 90 },
          },
          {
            id: 'review',
            kind: 'review',
            title: '결과 확인',
            position: { x: 480, y: 90 },
          },
        ],
        links: [
          { from: 'draft', to: 'verify' },
          { from: 'verify', to: 'review' },
        ],
      };
      await page.route('**/api/workflow-proposals', (route) => {
        proposals++;
        expect(route.request().postDataJSON()).toMatchObject({
          harness: true,
          draftMethod: revised,
        });
        return route.fulfill({
          json: {
            kind: 'proposal',
            definition: flow,
            harness: {
              setup: ['다음 회차를 위임할 경우 Editor에서 한도를 설정하세요.'],
            },
          },
        });
      });
      await page.route('**/api/flow-chat', (route) => {
        const { history, previousMethod } = route.request().postDataJSON();
        if (history.length === 1) {
          expect(history[0].text).toBe(note);
          expect(previousMethod).toBeNull();
          return route.fulfill({ json: { answer: first, method } });
        }
        expect(history.map((m: { text: string }) => m.text)).toEqual([
          note,
          first,
          correction,
        ]);
        expect(previousMethod).toEqual(method);
        return route.fulfill({ json: { answer: second, method: revised } });
      });
      await page.goto('/#/new');
      const input = page.getByRole('textbox', { name: 'Message', exact: true });
      await input.fill(note);
      await input.press('Enter');
      const results = page.getByRole('region', { name: 'Result', exact: true });
      await expect(results).toHaveCount(1);
      await expect(results.first().getByRole('listitem').first()).toHaveText(
        '금요일 배포 — 민아',
      );
      const methodPreview = results
        .last()
        .getByText('재사용 지침 · ' + method.name, { exact: true });
      await methodPreview.click();
      await expect(
        results.last().getByText(method.instructions, { exact: true }),
      ).toBeVisible();
      await input.fill(correction);
      await input.press('Enter');
      await expect(
        results.last().getByRole('heading', { name: '담당 미정' }),
      ).toBeVisible();
      await page.reload();
      const create = page.getByRole('button', {
        name: 'Create Flow',
        exact: true,
      });
      await expect(create).toHaveCount(1);
      await expect(
        page.getByRole('button', { name: 'Save as Flow' }),
      ).toHaveCount(0);
      await create.click();
      await expect(page).toHaveURL(/#\/design\?setup=skill$/);
      await expect(
        page.getByRole('region', { name: 'Editor setup' }),
      ).toContainText('위임할 경우');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.getByRole('button', { name: 'Ask AI', exact: true }).click();
      await expect(
        page.getByRole('dialog', { name: 'Flow chat' }),
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await page.reload();
      await expect(
        page.getByRole('region', { name: 'Editor setup' }),
      ).toContainText('위임할 경우');
      const register = page.getByRole('button', {
        name: 'Register as Codex skill',
      });
      await expect(register).toHaveCount(0);
      const registrationRequests: unknown[] = [];
      page.on('request', (request) => {
        if (
          request.method() === 'PUT' &&
          new URL(request.url()).pathname.endsWith('/codex-skills')
        ) {
          registrationRequests.push(request.postDataJSON());
        }
      });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByText('Saved · v1', { exact: true })).toBeVisible();
      await expect(page).toHaveURL(/#\/design\/[a-f0-9-]+\?setup=skill$/);
      await page.reload();
      await expect(register).toBeVisible();
      await register.click();
      const dialog = page.getByRole('dialog', { name: 'Codex skill' });
      const skillName = 'workplot-qa-' + randomUUID();
      await expect(dialog.getByText(flow.name + ' · v1')).toBeVisible();
      await dialog
        .getByRole('textbox', { name: 'Codex 스킬 이름' })
        .fill(skillName);
      expect(registrationRequests).toEqual([]);
      await dialog
        .getByRole('button', { name: 'Register', exact: true })
        .click();
      await expect(dialog.getByRole('status')).toContainText('$' + skillName);
      expect(registrationRequests).toEqual([
        { name: skillName, version: 1, expectedVersion: null },
      ]);
      await page.keyboard.press('Escape');
      await expect(register).toBeFocused();
      expect(proposals).toBe(1);
    },
  );
}

test('the meeting example is an editable draft until explicitly sent', async ({
  page,
}) => {
  let sent = false;
  page.on('request', (request) => {
    if (request.url().endsWith('/flow-chat')) sent = true;
  });
  await page.goto('/#/new');
  await page.getByRole('button', { name: 'Try meeting notes' }).click();
  const field = page.getByLabel('Message', { exact: true });
  await expect(field).toHaveValue(/예시 메모/);
  await field.fill('내 메모로 수정');
  await page.goto('/#/settings');
  await page
    .getByRole('heading', { name: 'Settings' })
    .first()
    .waitFor({ timeout: 3000 });
  await page.goto('/#/new');
  await expect(field).toHaveValue('내 메모로 수정');
  expect(sent).toBe(false);
});
