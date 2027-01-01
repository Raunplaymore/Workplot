import { it, expect } from 'vitest';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
  realpathSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { isolatedNpm, installLimit } from '../src/offline-npm.js';

it('limits installation attempts within an invocation', () => {
  const attempts = new Set<string>();
  const check = installLimit(attempts);
  const start = (command: string) =>
    check({
      type: 'item.started',
      item: { type: 'command_execution', command },
    });
  expect(start('npm ci --offline')).toBe(false);
  expect(start('npm run build')).toBe(false);
  expect(start('npm install')).toBe(true);
  const event = {
    type: 'item.started',
    item: { type: 'command_execution', command: 'npm ci' },
  };
  expect(installLimit(attempts)(event)).toBe(true);
  expect(installLimit(attempts, 'other-lock')(event)).toBe(false);
});

it('restores only locked offline dependencies, builds and discards twelve independent scratch caches', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'wp-npm-')));
  try {
    const shared = join(root, 'shared'),
      workspace = join(root, 'work');
    const write = (path: string, data: string | Buffer) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, data);
    };
    write(
      join(root, 'package/package.json'),
      '{"name":"sample","version":"1.0.0"}',
    );
    write(join(root, 'package/index.js'), 'module.exports=42');
    const bytes = execFileSync('tar', ['-czf', '-', 'package'], { cwd: root });
    const digest = createHash('sha512').update(bytes).digest(),
      hex = digest.toString('hex');
    const path = join(
      '_cacache/content-v2/sha512',
      hex.slice(0, 2),
      hex.slice(2, 4),
      hex.slice(4),
    );
    write(join(shared, path), bytes);
    write(join(shared, '_cacache/extra'), 'unrelated');
    write(join(workspace, '.git'), 'protected');
    const manifest = {
      name: 'fixture',
      version: '1.0.0',
      dependencies: { sample: '1.0.0' },
      scripts: {
        build: 'node -e "process.exit(require(\'sample\')===42?0:1)"',
      },
    };
    write(join(workspace, 'package.json'), JSON.stringify(manifest));
    write(
      join(workspace, 'package-lock.json'),
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': manifest,
          'node_modules/sample': {
            version: '1.0.0',
            resolved: 'https://registry.npmjs.org/sample/-/sample-1.0.0.tgz',
            integrity: 'sha512-' + digest.toString('base64'),
          },
        },
      }),
    );
    for (let i = 0; i < 12; i++) {
      const scratch = join(root, 'scratch-' + i);
      const { env, args } = await isolatedNpm(workspace, scratch, true, shared);
      expect(readFileSync(join(env.npm_config_cache, path)).equals(bytes)).toBe(
        true,
      );
      expect(existsSync(join(env.npm_config_cache, '_cacache/extra'))).toBe(
        false,
      );
      if (i === 0 || i === 11) {
        const options = { cwd: workspace, env: { ...process.env, ...env } };
        const command = 'npm ci --offline --ignore-scripts && npm run build';
        if (process.env.WP_SANDBOX_TEST)
          execFileSync(
            'codex',
            [
              ...args,
              'sandbox',
              '/bin/sh',
              '-c',
              'test ! -r "' +
                shared +
                '/_cacache/extra" && ! (echo x >> .git) 2>/dev/null && ' +
                command,
            ],
            options,
          );
        else execFileSync('/bin/sh', ['-c', command], options);
        rmSync(join(workspace, 'node_modules'), { recursive: true });
      }
      rmSync(scratch, { recursive: true });
      expect(existsSync(scratch)).toBe(false);
    }
    expect(readFileSync(join(shared, path)).equals(bytes)).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
