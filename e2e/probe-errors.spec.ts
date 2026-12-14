import { expect, test } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checkDocumentSwitching } from '../apps/server/src/document-probe.js';

for (const missing of ['index.html', 'assets/main.js', 'assets/main.css']) {
  test(
    'an incomplete build rejects only the document probe for ' + missing,
    async () => {
      const work = test.info().outputPath('incomplete');
      await mkdir(work, { recursive: true });
      if (missing !== 'index.html')
        await writeFile(
          join(work, 'index.html'),
          missing.endsWith('.js')
            ? '<script src="/assets/main.js"></script>'
            : '<link rel="stylesheet" href="/assets/main.css">',
        );
      await expect(
        checkDocumentSwitching(work, AbortSignal.timeout(12000), work),
      ).rejects.toMatchObject({ code: 'ENOENT', path: join(work, missing) });
    },
  );
}
