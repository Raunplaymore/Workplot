import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

async function readStructuredResponse(itemType: string, complete = true) {
  const dir = await mkdtemp(join(tmpdir(), 'workplot-codex-output-'));
  const events = [
    { type: 'thread.started', thread_id: 'test' },
    { type: 'turn.started' },
    { type: 'item.started', item: { type: itemType } },
    { type: 'item.completed', item: { type: itemType } },
    {
      type: 'item.completed',
      item: { type: 'agent_message', text: '{"file":"none"}' },
    },
    ...(complete ? [{ type: 'turn.completed' }] : []),
  ];
  try {
    await writeFile(
      join(dir, 'codex'),
      "#!/bin/sh\ncat >/dev/null\ncat <<'WORKPLOT_EVENTS'\n" +
        events.map((event) => JSON.stringify(event)).join('\n') +
        '\nWORKPLOT_EVENTS\n',
      { mode: 0o700 },
    );
    const script = `
      import { runCodexJson } from './apps/server/src/codex-runner.ts';
      try {
        const result = await runCodexJson('test', new AbortController().signal, () => {}, {});
        console.log(JSON.stringify(result));
      } catch (error) {
        console.log(JSON.stringify({ reason: error.reason, detail: error.detail }));
      }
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
    return JSON.parse(result.stdout);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('accepts a structured response with Codex planning progress', async () => {
  await expect(readStructuredResponse('todo_list')).resolves.toEqual({
    file: 'none',
  });
});

test('rejects unexpected tool events and responses without a completed turn', async () => {
  await expect(readStructuredResponse('command_execution')).resolves.toEqual({
    reason: 'output',
    detail: 'Codex 응답에 지원하지 않는 이벤트가 있습니다 (command_execution).',
  });
  await expect(readStructuredResponse('reasoning', false)).resolves.toEqual({
    reason: 'output',
    detail: 'Codex 응답에 완료 이벤트가 없습니다.',
  });
});
