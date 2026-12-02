import { createHash } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import type { WorkflowVersion } from '@studio/contracts';
import {
  projectStructure,
  structureDetail,
  structureSearch,
} from '../src/project-structure.js';

vi.mock('../src/design-skills.js', () => ({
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
