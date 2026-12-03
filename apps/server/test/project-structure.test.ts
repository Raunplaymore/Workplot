import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import type { WorkflowVersion } from '@studio/contracts';
import { buildApp } from '../src/app.js';
import {
  projectStructure,
  structureDetail,
  structureSearch,
} from '../src/project-structure.js';

vi.mock('../src/design-skills.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/design-skills.js')>()),
  projectStructureCatalog: async () => ({ skills: [], plugins: [] }),
}));

const hash = (text: string) => createHash('sha256').update(text).digest('hex');

it('maps declared package hooks and skill links while tracking exact saved sources', async () => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), 'workplot-structure-')),
  );
  const skillDir = '.agents/skills/review';
  const instructions = [
    '---',
    'name: review',
    '---',
    '',
    '| Command | Reference |',
    '| --- | --- |',
    '| `audit` | [Guide](reference/audit.md) |',
    '',
    '[Missing](missing.md) · [Outside](../../other.md) · [Alias](alias.md)',
    '',
    '```md',
    '[Example](sample.md)',
    '```',
  ].join('\n');
  const original = '[Back](../SKILL.md)';
  async function save(file: string, text: string) {
    const target = join(root, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text);
  }
  try {
    await save(skillDir + '/SKILL.md', instructions);
    await save(skillDir + '/reference/audit.md', original);
    await save(skillDir + '/agents/reviewer.toml', 'name = "reviewer"');
    await save('.codex/agents/editor.toml', 'name = "editor"');
    await save('.codex/other.md', 'Outside');
    await symlink(
      join(root, '.codex/other.md'),
      join(root, skillDir, 'alias.md'),
    );
    await save(
      '.codex-plugin/plugin.json',
      JSON.stringify({ name: 'demo', hooks: './hooks/events.json' }),
    );
    await save(
      'hooks/events.json',
      JSON.stringify({
        hooks: {
          SessionStart: [
            {
              matcher: 'startup',
              hooks: [
                {
                  type: 'command',
                  command: 'node hooks/start.js --secret-private-argument',
                },
              ],
            },
          ],
        },
      }),
    );
    await save('hooks/start.js', 'throw new Error("must never be executed")');
    const { tree, sources } = await projectStructure(root);
    const skill = tree.project.find((item) => item.kind === 'skill')!;
    expect(skill.children?.map((item) => item.name)).toEqual(['reviewer']);
    expect(
      tree.project
        .filter((item) => item.kind === 'agent')
        .map((item) => item.name),
    ).toEqual(['editor']);
    const hook = tree.project.find((item) => item.kind === 'plugin')
      ?.children?.[0];
    const declaration = await structureDetail(
      sources.get(hook!.id)!,
      undefined,
      [],
      'test',
    );
    expect(declaration.path).toBe('hooks/events.json');
    expect(declaration.hook).toEqual({
      event: 'SessionStart',
      matcher: 'startup',
      actions: [{ type: 'command', target: 'hooks/start.js' }],
    });
    expect(declaration.text).not.toContain('private-argument');

    const search = (await structureSearch(tree, sources)).filter(
      (item) => item.parents[0] === 'Project',
    );
    expect(search.filter((item) => item.file)).toMatchObject([
      {
        name: 'audit.md',
        file: 'reference/audit.md',
        parents: ['Project', 'review'],
        terms: ['Guide', 'audit'],
      },
    ]);
    expect(search.find((item) => item.name === 'SessionStart')).toMatchObject({
      parents: ['Project', 'demo'],
      matcher: 'startup',
      terms: ['hooks/start.js'],
    });
    expect(JSON.stringify(search)).not.toContain('private-argument');

    const source = sources.get(skill.id)!;
    const review = (id: string, folderKey: string, skillId: string) =>
      ({
        id,
        version: 2,
        definition: {
          name: 'Audit',
          steps: [
            {
              id: 'audit',
              title: 'Review',
              kind: 'task',
              codexSkill: {
                id: skillId,
                digest: hash(instructions),
                folderKey,
                reference: {
                  file: 'reference/audit.md',
                  digest: hash(original),
                },
              },
            },
          ],
        },
      }) as WorkflowVersion;
    const versions = [
      review('current', 'test', skill.id),
      review('different-folder', 'elsewhere', skill.id),
      review('same-name', 'test', hash('other')),
    ];
    const details = await structureDetail(source, undefined, versions, 'test');
    expect(
      details.relations.map((item) => [
        item.label,
        item.command,
        item.available,
      ]),
    ).toEqual([
      ['Guide', 'audit', true],
      ['Missing', undefined, false],
      ['Outside', undefined, false],
      ['Alias', undefined, false],
    ]);
    expect(details.usedIn.map((use) => use.id)).toEqual(['current']);
    const audit = await structureDetail(
      source,
      'reference/audit.md',
      versions,
      'test',
    );
    expect(audit.relations[0]).toMatchObject({
      file: 'SKILL.md',
      available: true,
    });
    expect(audit.usedIn[0]?.sourceChanged).toBe(false);
    expect(audit.skillSource).toEqual({
      digest: hash(instructions),
      referenceDigest: hash(original),
    });
    await save(skillDir + '/reference/audit.md', 'New guidance');
    const edited = await structureDetail(
      source,
      'reference/audit.md',
      versions,
      'test',
    );
    expect(edited.usedIn[0]?.sourceChanged).toBe(true);
    expect(edited.skillSource?.referenceDigest).toBe(hash('New guidance'));
    await rm(join(root, skillDir, 'reference/audit.md'));
    expect(
      (await structureDetail(source, undefined, versions, 'test')).usedIn[0]
        ?.sourceChanged,
    ).toBe(true);
    await expect(
      structureDetail(source, 'alias.md', versions, 'test'),
    ).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('exports a copy and updates only a reviewed project skill without losing its files', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'workplot-adapt-')));
  const app = await buildApp(
    join(root, 'test.sqlite'),
    undefined,
    undefined,
    undefined,
    async () => ({
      body: '# Review\n\nCheck the changed screen in a browser.',
    }),
  );
  const host = '127.0.0.1:4310';
  const browser = { host, origin: 'http://' + host };
  const catalogHome = join(root, 'codex-home');
  const installed = join(catalogHome, 'skills/installed');
  vi.stubEnv('CODEX_HOME', catalogHome);
  const folder = join(root, '.agents/skills/review');
  const file = join(folder, 'SKILL.md');
  const original =
    '---\nname: review\ndescription: Review work.\nlicense: LICENSE.md\n---\n\n# Review\n';
  try {
    await mkdir(installed, { recursive: true });
    const installedText =
      '---\nname: installed\ndescription: Read-only fixture.\n---\n\n# Installed\n';
    await writeFile(join(installed, 'SKILL.md'), installedText);
    await mkdir(folder, { recursive: true });
    await writeFile(file, original);
    await writeFile(join(folder, 'LICENSE.md'), 'Project fixture license');
    execFileSync('git', ['init', '-q', root]);
    execFileSync('git', [
      '-C',
      root,
      '-c',
      'user.name=QA',
      '-c',
      'user.email=qa@example.test',
      'commit',
      '-qm',
      'fixture',
      '--allow-empty',
    ]);
    const session = await app.inject({
      method: 'POST',
      url: '/api/session',
      headers: { ...browser, 'x-studio-client': 'browser' },
    });
    const headers = {
      ...browser,
      cookie: session.cookies
        .map((cookie) => cookie.name + '=' + cookie.value)
        .join('; '),
    };
    const git = await app.inject({
      method: 'POST',
      url: '/api/git/targets',
      headers,
      payload: { path: root, service: 'QA' },
    });
    expect(git.statusCode).toBe(200);
    const { serviceId, checkoutId } = git.json();
    const { tree } = await projectStructure(root);
    const target = {
      id: tree.project.find((entry) => entry.kind === 'skill')!.id,
      serviceId,
      checkoutId,
      folderKey: hash(root),
      digest: hash(original),
    };
    const url = '/api/project-skill-adaptation';

    const denied = await app.inject({
      method: 'POST',
      url,
      headers: browser,
      payload: { ...target, action: 'draft', request: 'Check the screen' },
    });
    expect(denied.statusCode).toBe(401);
    const draft = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { ...target, action: 'draft', request: 'Check the screen' },
    });
    expect(draft.statusCode, draft.body).toBe(200);
    expect(draft.json()).toMatchObject({
      name: 'review-project',
      original: '# Review',
    });

    const payload = { ...target, action: 'export', body: draft.json().body };
    const archive = await app.inject({ method: 'POST', url, headers, payload });
    expect(archive.statusCode).toBe(200);
    expect(archive.headers['content-disposition']).toContain(
      'review-project.tar.gz',
    );
    const exported = join(root, 'export.tar.gz');
    await writeFile(exported, archive.rawPayload);
    expect(
      execFileSync('tar', ['-xOzf', exported, 'review-project/SKILL.md'], {
        encoding: 'utf8',
      }),
    ).toBe(
      original.replace('name: review', 'name: review-project') +
        '\nCheck the changed screen in a browser.\n',
    );
    expect(
      execFileSync('tar', ['-xOzf', exported, 'review-project/LICENSE.md'], {
        encoding: 'utf8',
      }),
    ).toBe('Project fixture license');
    expect(await readFile(file, 'utf8')).toBe(original);

    const installedId = tree.user.find(
      (entry) => entry.name === 'installed',
    )!.id;
    const deniedUpdate = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: {
        ...payload,
        id: installedId,
        digest: hash(installedText),
        action: 'update',
      },
    });
    expect(deniedUpdate.statusCode).toBe(403);
    expect(await readFile(join(installed, 'SKILL.md'), 'utf8')).toBe(
      installedText,
    );

    const modified = original + '\n[Guide](references/guide.md)\n';
    const update = { ...payload, action: 'update' };
    await mkdir(join(folder, 'references'));
    const reference = join(folder, 'references/guide.md');
    await writeFile(reference, 'Keep this guide.');
    await writeFile(file, modified);
    expect(
      (
        await app.inject({ method: 'POST', url, headers, payload: update })
      ).json(),
    ).toEqual({ error: 'skill_changed' });

    const nextTarget = { ...target, digest: hash(modified) };
    const nextDraft = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { ...nextTarget, action: 'draft', request: 'Check the screen' },
    });
    expect(nextDraft.json()).toMatchObject({
      originalName: 'review',
      updatePath: '.agents/skills/review/SKILL.md',
      canExport: false,
    });
    expect(
      (
        await app.inject({
          method: 'POST',
          url,
          headers,
          payload: { ...payload, ...nextTarget },
        })
      ).json(),
    ).toEqual({ error: 'standalone_skill_required' });
    const approved = {
      ...nextTarget,
      action: 'update',
      body: draft.json().body + '\n\n[Guide](references/guide.md)',
    };
    const updates = await Promise.all(
      [approved, approved].map((submission) =>
        app.inject({ method: 'POST', url, headers, payload: submission }),
      ),
    );
    const saved = updates.find((response) => response.statusCode === 200);
    expect(updates.map((response) => response.statusCode).sort()).toEqual([
      200, 409,
    ]);
    const backup = saved!.json().backup;
    expect(await readFile(join(folder, backup), 'utf8')).toBe(modified);
    expect(await readFile(file, 'utf8')).toBe(
      original.replace('# Review\n', approved.body + '\n'),
    );
    expect(await readFile(reference, 'utf8')).toBe('Keep this guide.');
    expect(await readFile(join(folder, 'LICENSE.md'), 'utf8')).toBe(
      'Project fixture license',
    );
  } finally {
    vi.unstubAllEnvs();
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
