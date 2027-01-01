import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, realpath, readFile, lstat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import type { CliItemEvent } from './codex-deadline.js';

export async function seedLockedPackages(
  content: string,
  destination: string,
  shared = join(homedir(), '.npm'),
  limit = Infinity,
) {
  let bytes = 0;
  const lock = JSON.parse(content) as {
    packages?: Record<string, { integrity?: string }>;
  };
  const digests = new Set(
    Object.values(lock.packages ?? {}).map((p) => p.integrity),
  );
  for (const integrity of digests) {
    const m = /^(sha512|sha256|sha1)-([A-Za-z0-9+/]+=*)$/.exec(integrity ?? '');
    if (!m) continue;
    const hex = Buffer.from(m[2]!, 'base64').toString('hex');
    if (
      hex.length !==
      ({ sha512: 128, sha256: 64, sha1: 40 } as Record<string, number>)[m[1]!]
    )
      continue;
    const path = join(
      '_cacache',
      'content-v2',
      m[1]!,
      hex.slice(0, 2),
      hex.slice(2, 4),
      hex.slice(4),
    );
    const target = join(destination, path);

    try {
      const source = join(shared, path);
      if ((await realpath(source)) !== source) continue;
      const info = await lstat(source);
      if (!info.isFile()) continue;
      bytes += info.size;
      if (bytes > limit)
        throw Error('잠금 파일의 오프라인 캐시가 1 GiB를 초과합니다.');
      await mkdir(dirname(target), { recursive: true });
      await copyFile(
        source,
        target,
        constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL,
      );
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
}

export async function isolatedNpm(
  workspace: string,
  scratch: string,
  writable: boolean,
  shared = join(homedir(), '.npm'),
) {
  const cache = join(scratch, 'npm');
  const lock = join(workspace, 'package-lock.json');
  let lockKey = workspace;
  const status = await lstat(lock).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
  });
  if (
    writable &&
    status?.isFile() &&
    status.size <= 8 * 1024 * 1024 &&
    (await realpath(lock)) === lock
  ) {
    const content = await readFile(lock, 'utf8');
    lockKey += ':' + createHash('sha256').update(content).digest('hex');
    try {
      await seedLockedPackages(content, cache, shared, 1024 ** 3);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  const paths: Record<string, string> = {
    '/': 'read',
    [workspace]: writable ? 'write' : 'read',
  };
  for (const name of ['.git', '.agents', '.codex'])
    paths[join(workspace, name)] = 'read';
  paths[shared] = 'deny';
  const canonical = await realpath(shared).catch(() => shared);
  paths[canonical] = 'deny';
  const table = (values: Record<string, string>) =>
    '{' +
    Object.entries(values)
      .map(([key, value]) => JSON.stringify(key) + '=' + JSON.stringify(value))
      .join(',') +
    '}';
  const env = {
    npm_config_offline: 'true',
    npm_config_cache: cache,
    npm_config_fetch_retries: '0',
    npm_config_audit: 'false',
    npm_config_fund: 'false',
    npm_config_userconfig: '/dev/null',
    npm_config_logs_max: '0',
  };
  return {
    lockKey,
    env,
    args: [
      '-c',
      'approval_policy="never"',
      '-c',
      'default_permissions="workplot_git"',
      '-c',
      'permissions.workplot_git.filesystem=' + table(paths),
      '-c',
      'permissions.workplot_git.network.enabled=false',
      '-c',
      'shell_environment_policy.set=' + table(env),
      '--disable',
      'request_permissions_tool',
    ],
  };
}

export function installLimit(attempts = new Set<string>(), key = 'default') {
  return (event: CliItemEvent | null) => {
    if (
      event?.type !== 'item.started' ||
      event.item?.type !== 'command_execution'
    )
      return false;
    const installs = event.item.command?.match(
      /\bnpm\s+(?:--[\w=-]+\s+)*(?:ci|install|i|clean-install)\b/g,
    );
    if (!installs?.length) return false;
    const repeated = attempts.has(key) || installs.length > 1;
    attempts.add(key);
    return repeated;
  };
}
