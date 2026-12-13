import { createHash, randomUUID } from 'node:crypto';
import {
  mkdtemp,
  mkdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { expect, test, vi } from 'vitest';
import { runCodexJson } from '../src/codex-runner.js';
import { checkDocumentSwitching } from '../src/document-probe.js';
import { createRunService } from '../src/run-service.js';
import { openStudioStore } from '../src/studio-store.js';
import {
  improvesBrowserChecks,
  readUiSources,
  runUiWork,
} from '../src/ui-work.js';

vi.mock('../src/codex-runner.js', async (load) => ({
  ...(await load<typeof import('../src/codex-runner.js')>()),
  runCodexJson: vi.fn(),
}));
vi.mock('../src/document-probe.js', () => ({
  checkDocumentSwitching: vi.fn(),
}));

const target = '390px Enter 문서 A';
const evidence = (reached: boolean, existing = true) =>
  [
    '브라우저 실측: ' +
      target +
      ' · ' +
      (reached ? '통과' : '미달') +
      ' · 본문 선택',
    '브라우저 실측: 1440px 문서 제목 · ' +
      (existing ? '통과' : '미달') +
      ' · 제목 표시',
  ].join('\n');

test('a target must pass on comparable checks while prior passes still pass', () => {
  expect(improvesBrowserChecks(evidence(false), evidence(true), target)).toBe(
    true,
  );
  expect(
    improvesBrowserChecks(evidence(false), evidence(true), undefined),
  ).toBe(false);
  expect(improvesBrowserChecks(evidence(false), evidence(false), target)).toBe(
    false,
  );
  expect(
    improvesBrowserChecks(evidence(false), evidence(true, false), target),
  ).toBe(false);
  expect(
    improvesBrowserChecks(
      evidence(false),
      evidence(true).replace('제목 ·', '강조 ·'),
      target,
    ),
  ).toBe(false);
});

test('requires complete measurements even when the target passes', () => {
  const after = evidence(true);
  expect(
    improvesBrowserChecks(
      evidence(false),
      after.split('\n').reverse().join('\n'),
      target,
    ),
  ).toBe(true);
  for (const verdict of ['측정 불가', '미실행']) {
    const missing = '\n브라우저 실측: 추가 항목 · ' + verdict + ' · 확인 필요';
    expect(
      improvesBrowserChecks(evidence(false) + missing, after + missing, target),
    ).toBe(false);
  }
  expect(
    improvesBrowserChecks(
      [evidence(false), evidence(false)].join('\n'),
      after + '\n' + after,
      target,
    ),
  ).toBe(false);
});

test('a held candidate preserves its edit and hands off the passing input instead', async () => {
  const dir = await realpath(
    await mkdtemp(join(tmpdir(), 'workplot-ui-handoff-')),
  );
  const db = new Database(':memory:');
  const store = openStudioStore(db);
  const runs = createRunService(
    store,
    { ready: vi.fn(), write: vi.fn() },
    dir,
    () => false,
  );
  try {
    await symlink(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
    const workflow = store.createWorkflow({
      name: '화면 검증',
      steps: [
        {
          id: 'ui',
          kind: 'task',
          tool: 'workplot-ui',
          title: '검사',
          instructions: '검사',
          position: { x: 0, y: 0 },
        },
      ],
      links: [],
    });
    const sources = {
      'Label.tsx': 'export const name = "초안";\n',
      'main.tsx': 'export {};\n',
    };
    const probe = vi.mocked(checkDocumentSwitching);
    probe
      .mockResolvedValueOnce(evidence(false))
      .mockResolvedValueOnce(evidence(true))
      .mockResolvedValueOnce(evidence(true))
      .mockResolvedValueOnce(evidence(true, false));
    const model = vi.mocked(runCodexJson);
    model
      .mockResolvedValueOnce({
        file: 'Label.tsx',
        reason: '재현',
        check: target,
      })
      .mockResolvedValueOnce({
        edits: [{ before: '초안', after: '검증 통과' }],
        reason: '수정',
      })
      .mockResolvedValueOnce({
        file: 'Label.tsx',
        reason: '두 번째 후보',
        check: 'none',
      })
      .mockResolvedValueOnce({
        edits: [{ before: '검증 통과', after: '회귀 후보' }],
        reason: '확인',
      });
    const run = async (input: {
      initialSources?: typeof sources;
      baseline?: { source: string; digest: string };
    }) => {
      const id = randomUUID();
      store.recordRun(
        {
          workflowId: workflow.id,
          workflowVersion: 1,
          status: 'completed',
          cliVersion: '1.0.0',
          sessionId: null,
          process: null,
          results: ['ui.md'],
        },
        id,
      );
      const directory = join(dir, 'runs', id);
      await mkdir(directory, { recursive: true });
      const result = await runUiWork(
        id,
        new AbortController().signal,
        vi.fn(),
        {
          ...input,
          directory,
          guardHandoff: true,
          stepId: 'ui',
        },
      );
      const handoff = await runs.uiHandoff(id, 'ui');
      expect(await runs.uiOutcomes(runs.view(id))).toEqual([
        { file: 'ui.md', status: handoff?.status },
      ]);
      return { directory, result, handoff: (await runs.uiHandoff(id, 'ui'))! };
    };

    const verified = await run({ initialSources: sources });
    expect(verified.handoff.status).toBe('verified');
    expect(verified.result.text).toContain('수정 작업본 인계');
    const held = await run({ baseline: verified.handoff.baseline });
    expect(held.handoff.status).toBe('held');
    expect(held.result.text).toContain('기존 기준 작업본 유지');
    expect(held.handoff.baseline.digest).toBe(verified.handoff.baseline.digest);
    expect(await readUiSources(held.handoff.baseline.source)).toEqual(
      await readUiSources(verified.handoff.baseline.source),
    );
    expect(
      await readFile(join(held.directory, 'ui-ui/src/Label.tsx'), 'utf8'),
    ).toContain('회귀 후보');
    expect(
      await readFile(join(held.directory, 'ui-ui/change.patch'), 'utf8'),
    ).toContain('회귀 후보');

    const legacyDirectory = join(dir, 'runs', randomUUID());
    await mkdir(join(legacyDirectory, 'ui-ui'), { recursive: true });
    await writeFile(
      join(legacyDirectory, 'ui-ui/record.json'),
      JSON.stringify({ fingerprint: 'legacy', text: '기존 검증 기록' }),
    );
    expect(
      await runs.uiHandoff(basename(legacyDirectory), 'ui'),
    ).toBeUndefined();
    expect(held.handoff.baseline.digest).toBe(
      createHash('sha256')
        .update(
          JSON.stringify(await readUiSources(held.handoff.baseline.source)),
        )
        .digest('hex'),
    );
  } finally {
    await runs.close();
    db.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 30000);
