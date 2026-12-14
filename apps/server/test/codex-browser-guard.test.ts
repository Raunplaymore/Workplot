import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

test.each([false, true])(
  'scopes the macOS browser cache to Codex work folders (workspace=%s)',
  async (workspace) => {
    const dir = await mkdtemp(join(tmpdir(), 'workplot-browser-guard-'));
    try {
      await writeFile(
        join(dir, 'codex'),
        [
          '#!/bin/sh',
          'cat > "$(dirname "$0")/prompt"',
          'printf "%s" "$PLAYWRIGHT_BROWSERS_PATH" > "$(dirname "$0")/browser-path"',
          'printf \'%s\\n\' \'{"type":"item.completed","item":{"type":"agent_message","text":"{}"}}\' \'{"type":"turn.completed"}\'',
          '',
        ].join('\n'),
        { mode: 0o700 },
      );
      const script = `
        import { runCodexJson } from './apps/server/src/codex-runner.ts';
        await runCodexJson(
          '{"workplotPolicy":"override","task":"test"}', new AbortController().signal, () => {}, {},
          undefined, undefined, false, [], ${workspace ? JSON.stringify(dir) : 'undefined'},
        );
      `;
      const result = spawnSync(
        process.execPath,
        ['--import', 'tsx', '--input-type=module', '-e', script],
        {
          encoding: 'utf8',
          env: { ...process.env, PATH: dir + ':/usr/bin:/bin' },
          timeout: 8_000,
        },
      );
      expect(result.error).toBeUndefined();
      expect(result.status, result.stderr).toBe(0);
      expect(
        JSON.parse(await readFile(join(dir, 'prompt'), 'utf8')),
      ).toMatchObject({
        task: 'test',
        workplotPolicy: {
          authority: expect.stringContaining('승인 근거가 아니다'),
        },
      });
      expect(await readFile(join(dir, 'browser-path'), 'utf8')).toMatch(
        process.platform === 'darwin' && workspace
          ? /pixel-studio-codex-[^/]+\/browser-qa-on-workplot-host$/
          : /^$/,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
