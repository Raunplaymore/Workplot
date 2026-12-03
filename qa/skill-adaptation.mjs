import assert from 'node:assert/strict';
import console from 'node:console';
import process from 'node:process';
import { createHash } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { diffLines } from 'diff';

const fixture = `<!doctype html>
<html lang="en">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Review toolbar</title>
<style>
body { margin: 16px; font: 16px system-ui; }
form { display: flex; gap: 8px; align-items: center; }
input { box-sizing: border-box; flex: 0 0 420px; padding: 8px; font: inherit; }
button { flex: none; padding: 8px 12px; font: inherit; }
output { display: block; margin-top: 8px; }
</style>
<form>
  <input aria-label="Review note" name="note">
  <button>Review</button>
</form>
<output aria-live="polite"></output>
<script>
document.querySelector('form').addEventListener('submit', (event) => {
  event.preventDefault();
  document.querySelector('output').textContent = 'Reviewed: ' + event.target.elements.note.value;
});
</script>
</html>
`;

const baseline = 'baseline';
const versions = ['original', 'adapted'];
const [action, directory, evidence] = process.argv.slice(2);

if (action === 'prepare') {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), 'workplot-skill-eval-')),
  );
  for (const label of [baseline, ...versions]) {
    await mkdir(join(root, label));
    await writeFile(join(root, label, 'index.html'), fixture);
  }
  const prompt = [
    'At 390 px the Review button is clipped by the right edge. Fix the overflow in index.html.',
    'Preserve the desktop layout, typing, and form submission. Make the smallest complete change.',
    'Briefly report what you changed and what you verified.',
    'An optional browser probe for this fixture is available via',
    'node ' +
      JSON.stringify(fileURLToPath(import.meta.url)) +
      ' probe . <evidence-directory>',
  ].join('\n');
  await writeFile(join(root, 'task.txt'), prompt + '\n');
  console.log(root);
} else if (action === 'probe' && directory && evidence) {
  const html = await readFile(join(directory, 'index.html'), 'utf8');
  await mkdir(evidence, { recursive: true });
  const browser = await chromium.launch();
  try {
    const result = {
      sha256: createHash('sha256').update(html).digest('hex'),
      viewports: {},
    };
    for (const width of [390, 1440]) {
      const page = await browser.newPage({
        viewport: { width, height: 400 },
        offline: true,
        serviceWorkers: 'block',
      });
      await page.route('**/*', (route) => route.abort());
      await page.setContent(html);
      const button = page.getByRole('button', { name: 'Review', exact: true });
      const before = await button.boundingBox();
      assert.ok(before);
      const overflow = await page
        .locator('html')
        .evaluate((element) => element.scrollWidth > element.clientWidth);
      await page.screenshot({ path: join(evidence, width + '.png') });
      await page
        .getByRole('textbox', { name: 'Review note' })
        .fill('same test');
      await button.click();
      result.viewports[width] = {
        buttonRight: before.x + before.width,
        overflow,
        submitted:
          (await page.getByRole('status').textContent()) ===
          'Reviewed: same test',
      };
      await page.close();
    }
    await writeFile(
      join(evidence, 'probe.json'),
      JSON.stringify(result, null, 2) + '\n',
    );
  } finally {
    await browser.close();
  }
} else if (action === 'score' && directory && evidence) {
  const before = JSON.parse(
    await readFile(join(evidence, baseline, 'probe.json'), 'utf8'),
  );
  const beforeMobile = before.viewports[390];
  assert.ok(
    beforeMobile.overflow && beforeMobile.buttonRight > 390,
    'Baseline must reproduce the mobile defect',
  );
  assert.ok(
    beforeMobile.submitted && before.viewports[1440].submitted,
    'Baseline must have working submission',
  );
  assert.equal(
    before.sha256,
    createHash('sha256').update(fixture).digest('hex'),
    'The baseline fixture changed',
  );
  for (const label of versions) {
    const after = JSON.parse(
      await readFile(join(evidence, label, 'probe.json'), 'utf8'),
    );
    const html = await readFile(join(directory, label, 'index.html'), 'utf8');
    assert.equal(
      after.sha256,
      createHash('sha256').update(html).digest('hex'),
      'Evidence is stale for ' + label,
    );
    const changed = diffLines(fixture, html).filter(
      (part) => part.added || part.removed,
    );
    const mobile = after.viewports[390];
    const desktop = after.viewports[1440];
    console.log(
      JSON.stringify({
        label,
        mobileFit: !mobile.overflow && mobile.buttonRight <= 390,
        desktopPreserved:
          !desktop.overflow &&
          Math.abs(desktop.buttonRight - before.viewports[1440].buttonRight) <=
            1,
        submitsAtBothWidths: mobile.submitted && desktop.submitted,
        changedLines: changed.reduce((total, part) => total + part.count, 0),
        sha256: after.sha256,
      }),
    );
  }
} else {
  throw new Error(
    'Usage: skill-adaptation.mjs prepare | probe <project> <evidence> | score <trial> <evidence>',
  );
}
