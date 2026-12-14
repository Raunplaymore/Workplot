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

test('the team example is an editable draft until explicitly sent', async ({
  page,
}) => {
  let sent = false;
  page.on('request', (request) => {
    if (request.url().endsWith('/flow-chat')) sent = true;
  });
  await page.goto('/#/new');
  await page.getByRole('button', { name: /주간 인계/ }).click();
  const field = page.getByLabel('Message', { exact: true });
  await expect(field).toHaveValue(/지난주 인계표.*이번 주 대화/s);
  for (const [name, sample] of [
    ['견적 비교', '설치비 12만 원'],
    ['게시 전 검수', '사전 신청 필수'],
  ] as const) {
    await field.clear();
    await page.getByRole('group', { name: 'Examples' }).getByText(name).click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(new RegExp(sample));
  }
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

for (const include of [false, true])
  test(
    'saves only confirmed rules and opens fresh material · ' + include,
    async ({ page }) => {
      await page.setViewportSize(
        include ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      );
      await page.route('**/api/tools', (r) =>
        r.fulfill({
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
        name: '팀 작업',
        instructions: '할 일을 표로 정리한다.',
        review: false,
      };
      const rule = '마감이 빠른 순서로 정리한다.';
      await page.route('**/api/flow-chat', (r) =>
        r.fulfill({
          json: {
            answer: '이번 과학 발표',
            method,
            extraRule: rule,
            route: 'document',
          },
        }),
      );
      const puts: unknown[] = [];
      page.on('request', (r) => {
        if (r.url().includes('/flow-chat/methods/'))
          puts.push(r.postDataJSON());
      });
      await page.goto('/#/new');
      const button = (name: string) =>
        page.getByRole('button', { name, exact: true });
      await page.getByRole('button', { name: /주간 인계/ }).click();
      await button('Send message').click();
      await button('Save Flow').click();
      await page.keyboard.press('Escape');
      await expect(button('Save Flow')).toBeFocused();
      await button('Save Flow').click();
      await page.mouse.click(4, 5);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(puts).toHaveLength(0);
      await page
        .getByLabel('Message', { exact: true })
        .fill('아직 보내지 않은 요청');
      await button('Save Flow').click();
      if (include) await page.getByLabel(/다음에도 이 수정 적용/).check();
      await button('Save').click();
      await expect(button('New input')).toBeVisible();
      expect(puts).toEqual([
        {
          ...method,
          instructions: method.instructions + (include ? '\n' + rule : ''),
        },
      ]);
      await page.reload();
      await expect(page.getByLabel('Message', { exact: true })).toHaveValue(
        '아직 보내지 않은 요청',
      );
      await button('New input').click();
      const source = page.getByRole('textbox', {
        name: '이번 작업 자료',
        exact: true,
      });
      await expect(source).toHaveValue('');
      await expect(button('Start run')).toBeDisabled();
      await source.fill('축제 부스');
      await button('Close').click();
      await button('New input').click();
      await expect(source).toHaveValue('축제 부스');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    },
  );

test('opens a reusable document method in Editor without the one-off conversation', async ({
  page,
}) => {
  await page.route('**/api/tools', (r) =>
    r.fulfill({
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
    name: '일정표',
    instructions: '일정을 표로 정리한다.',
    review: false,
  };
  await page.route('**/api/flow-chat', (r) =>
    r.fulfill({
      json: {
        answer: '과학 발표',
        method,
        extraRule: '마감순으로 정렬',
        route: 'document',
      },
    }),
  );
  await page.route('**/api/workflow-proposals', (r) =>
    r.fulfill({
      json: { kind: 'clarification', text: '추가할 단계가 있나요?' },
    }),
  );
  await page.goto('/#/new');
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('이번만 과학 발표 제목을 써줘');
  await page.getByRole('button', { name: 'Send message' }).click();
  const pending = page.waitForRequest('**/api/workflow-proposals');
  await page.getByRole('button', { name: 'Open Editor', exact: true }).click();
  const body = (await pending).postDataJSON();
  expect(body.draftMethod).toEqual(method);
  expect(body.request).toBe(method.name);
  expect(body.clarifications).toBeUndefined();
  expect(JSON.stringify(body)).not.toContain('과학 발표');
});

test('only confirmed project excerpts follow chat into a draft', async ({
  page,
}, info) => {
  const { mkdir, writeFile } = await import('node:fs/promises');
  page.setDefaultTimeout(4000);
  const root = info.outputPath('Acme');
  await mkdir(root, { recursive: true });
  await writeFile(root + '/README.md', 'ALLOWED' + 'a'.repeat(3000) + 'TAIL');
  await writeFile(root + '/ignore.txt', 'NOT_SHARED');
  await writeFile(root + '/secrets.md', 'SECRET');
  await page.route('**/api/tools', (r) =>
    r.fulfill({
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
  const payloads: unknown[] = [];
  await page.route('**/api/flow-chat', (r) => {
    payloads.push(r.request().postDataJSON());
    return r.fulfill({ json: { answer: '작업 확인', method: null } });
  });
  await page.route('**/api/workflow-proposals', (r) => {
    payloads.push(r.request().postDataJSON());
    return r.fulfill({ json: { kind: 'proposal', definition } });
  });
  await page.goto('/#/new');
  const folder = page.locator('input[webkitdirectory]');
  await folder.setInputFiles(root);
  await expect(page.getByText('Acme/secrets.md')).toHaveCount(0);
  await page.getByRole('button', { name: 'Use name only' }).click();
  await expect(
    page.getByText('문서 점검', { exact: false }).first(),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Acme' }).click();
  await page.getByLabel('Acme/README.md').check();
  await expect(page.getByRole('button', { name: /Use files/ })).toBeEnabled();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Acme' }).click();
  await expect(page.getByLabel('Acme/README.md')).not.toBeChecked();
  await page.getByLabel('Acme/README.md').check();
  await expect(page.getByRole('button', { name: /Use files/ })).toBeEnabled();
  await page.getByRole('button', { name: /Use files/ }).click();
  expect(payloads).toHaveLength(0);
  await page
    .getByRole('group', { name: 'Examples' })
    .getByRole('button')
    .first()
    .click();
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(
    page.getByText('작업 확인', { exact: false }).first(),
  ).toBeVisible({ timeout: 4000 });
  await page.getByRole('button', { name: 'Create Flow', exact: true }).click();
  await expect.poll(() => payloads.length).toBe(2);
  for (const payload of payloads) {
    expect(payload).toMatchObject({
      sources: {
        project: 'Acme',
        files: [{ name: 'README.md', excerpt: 'ALLOWED' + 'a'.repeat(2993) }],
      },
    });
    expect(JSON.stringify(payload)).not.toMatch(
      /ignore.txt|NOT_SHARED|SECRET|TAIL/,
    );
  }
  await expect(page).toHaveURL(/design/, { timeout: 4000 });
});
test('local project memory distinguishes folders, checks changes and requires new approval', async ({
  page,
}) => {
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      configurable: true,
      value: async () => {
        const fs = await navigator.storage.getDirectory();
        const parent = await fs.getDirectoryHandle(
          sessionStorage.getItem('fixture') || 'one',
          { create: true },
        );
        return parent.getDirectoryHandle('Orbit', { create: true });
      },
    });
  });
  await page.goto('/#/new');
  const populate = async (other: boolean) =>
    page.evaluate(async (other) => {
      const fs = await navigator.storage.getDirectory();
      const parent = await fs.getDirectoryHandle(other ? 'two' : 'one', {
        create: true,
      });
      const dir = await parent.getDirectoryHandle('Orbit', { create: true });
      for (const name of other
        ? ['expenses.csv', 'income.csv']
        : ['README.md', 'AGENTS.md', 'Home.tsx', 'nav.spec.ts', 'secrets.md']) {
        const file = await dir.getFileHandle(name, { create: true });
        const writer = await file.createWritable();
        await writer.write('LOCAL-ONLY');
        await writer.close();
      }
    }, other);
  await populate(false);
  await populate(true);
  const button = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: true });
  await button('Select project').click();
  await expect(page.getByText(/테스트 1 · 화면 1/)).toBeVisible();
  await expect(page.getByText('Orbit/secrets.md')).toHaveCount(0);
  await page.getByLabel('Orbit/README.md').check();
  await page.getByLabel('Orbit/AGENTS.md').check();
  await page.getByLabel('Project description').fill('모바일 화면 점검');
  await page.getByLabel(/이 브라우저/).check();
  await button(/Use files/).click();
  await expect(button(/회귀 검증/)).toBeVisible();
  await expect(button(/화면 검토/)).toBeVisible();
  await expect(button(/작업 규칙 검토/)).toBeVisible();
  await page.evaluate(async () => {
    const fs = await navigator.storage.getDirectory();
    const parent = await fs.getDirectoryHandle('one');
    const dir = await parent.getDirectoryHandle('Orbit');
    await dir.removeEntry('AGENTS.md');
    const writer = await (
      await dir.getFileHandle('README.md')
    ).createWritable();
    await writer.write('new sample');
    await writer.close();
    sessionStorage.setItem('fixture', 'two');
  });
  await page.reload();
  await button('Recent · Orbit').click();
  await button('Reopen').click();
  await expect(page.getByLabel('Project description')).toHaveValue(
    '모바일 화면 점검',
  );
  await expect(page.getByText('변경됨')).toBeVisible();
  await expect(page.getByText(/찾지 못함.*AGENTS/)).toBeVisible();
  await expect(page.getByLabel(/Orbit\/README/)).not.toBeChecked();
  await expect(page.getByText('new sample')).toHaveCount(0);
  await button('Change folder').click();
  await expect(page.getByLabel('Orbit/income.csv')).toBeVisible();
  await expect(page.getByLabel('Project description')).toHaveValue('');
  await expect(page.getByLabel(/이 브라우저/)).not.toBeChecked();
  await expect(page.getByText(/찾지 못함/)).toHaveCount(0);
  await button('Use name only').click();
  await expect(button(/자료 대조/)).toBeVisible();
  await page.reload();
  await button('Recent · Orbit').click();
  await button('Forget').click();
  await expect(button('Select project')).toBeVisible();
  await page.reload();
  await expect(button('Select project')).toBeVisible();
});
test('project links use explicit Flow ids and copy only chosen evidence without sending', async ({
  page,
}, info) => {
  page.setDefaultTimeout(5000);
  const { mkdir, writeFile } = await import('node:fs/promises');
  const root = info.outputPath('Orbit');
  await mkdir(root, { recursive: true });
  await writeFile(root + '/README.md', 'project');
  const a = randomUUID(),
    b = randomUUID(),
    done = randomUUID(),
    waiting = randomUUID(),
    other = randomUUID();
  const savedAt = '2026-01-01T00:00:00Z';
  const library = [a, b, randomUUID()].map((id, i) => ({
    id,
    name: ['Alpha', 'Beta', 'Hidden'][i],
    version: 3,
    goal: '',
    favorite: false,
    project: 'Orbit',
    location: i === 2 ? 'trash' : 'active',
    savedAt,
  }));
  const base = { workflowId: a, workflowVersion: 2, recordedAt: savedAt };
  const rows = [
    { ...base, id: done, name: 'Prior', status: 'completed' },
    {
      ...base,
      id: waiting,
      name: 'Next',
      status: 'waiting',
      gateKind: 'review',
      gateStartsNextSession: true,
      recordedAt: '2026-01-02T00:00:00Z',
    },
    {
      ...base,
      id: other,
      workflowId: b,
      name: 'Doc',
      status: 'waiting',
      gateKind: 'review',
    },
  ];
  let sent = 0;
  page.on('request', (r) => {
    if (
      r.method() === 'POST' &&
      /\/(runs|workflow-proposals|flow-chat)$/.test(r.url())
    )
      sent++;
  });
  await page.route('**/api/library', (r) => r.fulfill({ json: library }));
  await page.route('**/api/runs', (r) => r.fulfill({ json: rows }));
  await page.route('**/api/runs/' + done + '/view', (r) =>
    r.fulfill({
      json: {
        summary: {
          ...base,
          id: done,
          status: 'completed',
          provider: 'codex',
          cliVersion: '1.0.0',
        },
        stepId: null,
        note: null,
        gate: null,
        results: ['result.md'],
      },
    }),
  );
  await page.route('**/api/runs/' + done + '/session-requests', (r) =>
    r.fulfill({
      json: {
        runId: done,
        round: 1,
        incoming: ['old instruction'],
        outgoing: ['follow-up only'],
      },
    }),
  );
  await page.route('**/api/runs/' + done + '/results/result.md', (r) =>
    r.fulfill({ body: 'EXCERPT do not copy this sentence' }),
  );
  await page.goto('/#/new');
  await page.locator('input[webkitdirectory]').setInputFiles(root);
  await page.getByText(/Link Flows/).click();
  await expect(page.getByLabel(/Hidden/)).toHaveCount(0);
  for (const name of [/Alpha · v3/, /Beta · v3/]) {
    const option = page.getByRole('checkbox', { name });
    await expect(option).not.toBeChecked();
    await option.check();
  }
  await page.getByRole('button', { name: 'Use project' }).click();
  const links = page.getByRole('region', { name: 'Linked Flows' });
  await expect(
    links.getByRole('link', { name: /다음 회차 승인/ }),
  ).toHaveAttribute('href', '#/runs/' + waiting);
  await expect(links.getByRole('link', { name: /문서 승인/ })).toHaveAttribute(
    'href',
    '#/runs/' + other,
  );
  const input = page.getByLabel('Message', { exact: true });
  const history = async () => {
    await links.getByRole('button', { name: 'History · Alpha' }).click();
    await expect(page.getByText(/Last completed/)).toHaveAttribute(
      'href',
      '#/runs/' + done,
    );
    await page
      .getByRole('button', { name: 'Details', exact: true })
      .last()
      .click();
  };
  await history();
  await page.getByRole('button', { name: 'follow-up only' }).click();
  await expect(input).toHaveValue('follow-up only');
  await input.clear();
  await history();
  await page.getByLabel('Result document').selectOption('result.md');
  await page
    .getByLabel('Document preview')
    .evaluate((el: HTMLTextAreaElement) => {
      el.focus();
      el.setSelectionRange(0, 7);
    });
  await expect(page.getByText(/선택 영역 · 7 /)).toBeVisible();
  await page.getByRole('button', { name: 'Use text' }).click();
  await expect(input).toHaveValue(/EXCERPT/);
  await expect(input).not.toHaveValue(
    /do not copy|old instruction|follow-up only/,
  );
  expect(sent).toBe(0);
});
