import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
async function setup(page: Page) {
  page.setDefaultTimeout(5000);
  await page.context().addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () => {
        const fs = await navigator.storage.getDirectory();
        const parent = await fs.getDirectoryHandle(
          sessionStorage.getItem('folder') || 'a',
          { create: true },
        );
        const root = await parent.getDirectoryHandle('Orbit', { create: true });
        const writer = await (
          await root.getFileHandle('notes.md', { create: true })
        ).createWritable();
        await writer.write('PRIVATE NOTES');
        await writer.close();
        return root;
      },
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/new');
  await button(page, 'Select project').click();
  await page.getByText(/Link Flows/).click();
  await page.getByRole('checkbox', { name: /모퉁이서점/ }).check();
  await page.getByLabel(/이 브라우저/).check();
  await button(page, 'Use project').click();
  await expect(
    page.getByRole('region', { name: 'Linked Flows' }),
  ).toBeVisible();
  await page.reload();
}
async function reopen(page: Page) {
  await button(page, 'Recent · Orbit').click();
  await button(page, 'Reopen').click();
  await expect(page.getByLabel('Orbit/notes.md')).toBeVisible();
}
test('recommends the linked version only in the same directory', async ({
  page,
}) => {
  await setup(page);
  await reopen(page);
  const suggestion = page.getByText('이 폴더에 연결한 Flow');
  await expect(suggestion).toBeVisible();
  await expect(page.getByText('PRIVATE NOTES')).toHaveCount(0);
  await expect(page.getByLabel('Orbit/notes.md')).not.toBeChecked();
  await page.screenshot({ path: test.info().outputPath('after.png') });
  await page.evaluate(() => sessionStorage.setItem('folder', 'b'));
  await button(page, 'Change folder').click();
  await expect(suggestion).toHaveCount(0);
  await expect(page.getByLabel(/이 브라우저/)).not.toBeChecked();
  await expect(page.getByText(/Link Flows/)).toContainText('0/3');
  await page.evaluate(() => sessionStorage.setItem('folder', 'a'));
  await button(page, 'Change folder').click();
  await expect(suggestion).toBeVisible();
  const key = await page.evaluate(async () => {
    const [flow] = await (await fetch('/api/library')).json();
    const key = 'workplot.material.' + flow.id + '.' + flow.version;
    sessionStorage.setItem(
      key,
      JSON.stringify({ name: '', paste: 'OTHER PROJECT', answers: {} }),
    );
    return key;
  });
  await button(page, 'New input').click();
  await expect(
    page.getByRole('textbox', { name: '이번 작업 자료', exact: true }),
  ).toHaveValue('');
  await expect(button(page, 'Start run')).toBeDisabled();
  await page
    .getByRole('textbox', { name: '이번 작업 자료', exact: true })
    .fill('ORBIT');
  await button(page, 'Close').click();
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), key),
  ).toContain('OTHER PROJECT');
});
test('pause, resume and forget invalidate other tabs and persist after reload', async ({
  page,
  context,
}) => {
  await setup(page);
  const other = await context.newPage();
  await other.goto('/#/new');
  await reopen(other);
  const suggestion = other.getByText('이 폴더에 연결한 Flow');
  await expect(suggestion).toBeVisible();
  await button(page, 'Recent · Orbit').click();
  await button(page, 'Pause').click();
  await expect(suggestion).toHaveCount(0);
  await other.reload();
  await button(other, 'Memory paused').click();
  await button(other, 'Change folder').click();
  await expect(other.getByLabel('Orbit/notes.md')).toBeVisible();
  await expect(other.getByLabel(/이 브라우저/)).toHaveCount(0);
  await expect(suggestion).toHaveCount(0);
  await button(other, 'Resume').click();
  await reopen(other);
  await expect(suggestion).toBeVisible();
  await button(page, 'Recent · Orbit').click();
  await button(page, 'Forget').click();
  await expect(suggestion).toHaveCount(0);
  await expect(button(other, 'Select project')).toBeVisible();
  await other.reload();
  await button(other, 'Select project').click();
  await expect(other.getByLabel('Orbit/notes.md')).toBeVisible();
  await expect(suggestion).toHaveCount(0);
  expect(
    await other.evaluate(
      async () =>
        new Promise<boolean>((resolve) => {
          const request = indexedDB.open('workplot.project');
          request.onsuccess = () => {
            const read = request.result
              .transaction('recent')
              .objectStore('recent')
              .get('last');
            read.onsuccess = () => resolve(read.result === undefined);
            request.result.close();
          };
        }),
    ),
  ).toBe(true);
});
test('suppresses stale or trashed links and allows dismissal', async ({
  page,
}) => {
  await setup(page);
  await reopen(page);
  await button(page, 'Dismiss').click();
  await button(page, 'Change folder').click();
  await expect(page.getByText('이 폴더에 연결한 Flow')).toHaveCount(0);
  for (const change of [{ version: 2 }, { location: 'trash' }]) {
    await page.reload();
    await button(page, 'Recent · Orbit').click();
    await page.route('**/api/library', async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      await route.fulfill({
        json: data.map((item: object) => ({ ...item, ...change })),
      });
    });
    await button(page, 'Reopen').click();
    await expect(page.getByLabel('Orbit/notes.md')).toBeVisible();
    await expect(page.getByText('이 폴더에 연결한 Flow')).toHaveCount(0);
    await expect(page.getByText(/Link Flows/)).toContainText('0/3');
    await page.unroute('**/api/library');
  }
});

test('forget wins against a delayed lookup in another tab', async ({
  page,
  context,
}) => {
  await setup(page);
  const other = await context.newPage();
  await other.goto('/#/new');
  await button(other, 'Recent · Orbit').click();
  let notify!: () => void, finish!: () => void;
  const ready = new Promise<void>((resolve) => {
    notify = resolve;
  });
  const release = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await other.route('**/api/library', async (route) => {
    const response = await route.fetch();
    notify();
    await release;
    await route.fulfill({ response });
  });
  await button(other, 'Reopen').click();
  await ready;
  await button(page, 'Recent · Orbit').click();
  await button(page, 'Forget').click();
  await expect(button(other, 'Select project')).toBeVisible();
  finish();
  await other.waitForLoadState('networkidle');
  await expect(other.getByRole('dialog')).toHaveCount(0);
  await button(other, 'Select project').click();
  await expect(other.getByText(/Link Flows/)).toContainText('0/3');
});
