import { createHash } from 'node:crypto';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from 'node:path';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import type { Nodes } from 'mdast';
import { z } from 'zod';
import type {
  ProjectStructure,
  StructureDetail,
  StructureEntry,
  StructureSearchItem,
  WorkflowVersion,
} from '@studio/contracts';
import { projectStructureCatalog } from './design-skills.js';
import { skillBackupName, skillDescription } from './skill-adaptation.js';

const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const inside = (root: string, path: string) => {
  const name = relative(root, path);
  return name !== '..' && !name.startsWith('../') && !isAbsolute(name);
};
const codexHome = () =>
  resolve(process.env.CODEX_HOME || join(homedir(), '.codex'));

async function entries(path: string) {
  if ((await realpath(path).catch(() => '')) !== path) return [];
  return (await readdir(path, { withFileTypes: true }).catch(() => [])).sort(
    (a, b) => a.name.localeCompare(b.name),
  );
}

async function permittedFile(root: string, path: string) {
  if (!inside(root, path) || (await realpath(path).catch(() => '')) !== path)
    return false;
  const info = await stat(path).catch(() => null);
  return Boolean(info?.isFile() && info.size <= 256 * 1024);
}

async function read(root: string, path: string) {
  if (!(await permittedFile(root, path))) throw new Error('Source unavailable');
  return readFile(path, 'utf8');
}

export function projectSkillUpdatePath(
  { file, root, entry }: Source,
  cwd: string,
) {
  if (entry.kind !== 'skill' || basename(file) !== 'SKILL.md' || root !== cwd)
    return;
  const path = relative(cwd, file);
  if (/^(?:\.agents\/skills|\.codex\/skills|skills)\//.test(path)) return path;
}

export async function adaptationSource(source: Source, cwd: string) {
  const { file, root, entry } = source;
  if (entry.kind !== 'skill' || basename(file) !== 'SKILL.md') return;
  const updatePath = projectSkillUpdatePath(source, cwd);
  const folder = dirname(file);
  const files = await readdir(folder);
  const text = await read(root, file);
  const standalone =
    files.every(
      (name) =>
        ['SKILL.md', 'LICENSE', 'LICENSE.md', 'LICENSE.txt'].includes(name) ||
        skillBackupName.test(name),
    ) && !markdownReferences(text, 'SKILL.md').length;
  if (!standalone && !updatePath) return;
  const ownLicense = files.find((name) => name.startsWith('LICENSE'));
  const plugin = join(root, '.codex-plugin', 'plugin.json');
  const licenseFile = ownLicense
    ? join(folder, ownLicense)
    : (await permittedFile(root, plugin))
      ? join(root, 'LICENSE')
      : undefined;
  const license =
    licenseFile && (await read(root, licenseFile).catch(() => undefined));
  return {
    text,
    file,
    updatePath,
    standalone,
    license:
      licenseFile && license
        ? { filename: basename(licenseFile), text: license }
        : undefined,
  };
}

const manifestSchema = z.object({
  name: z.string(),
  version: z.string().optional(),
  hooks: z.string().or(z.record(z.string(), z.unknown())).optional(),
});
const hooksSchema = z.object({
  hooks: z.record(z.string(), z.array(z.unknown())),
});
const hookGroupSchema = z.object({
  matcher: z.string().optional(),
  hooks: z.array(
    z.object({
      type: z.string(),
      command: z.string().optional(),
    }),
  ),
});

type Source = {
  entry: StructureEntry;
  root: string;
  file: string;
  hook?: StructureDetail['hook'];
};

export async function projectStructure(cwd: string) {
  const root = await realpath(cwd);
  if (root !== cwd) throw new Error('Project folder changed');
  const home = codexHome();
  const cache = join(home, 'plugins', 'cache');
  const sources = new Map<string, Source>();
  const tree: ProjectStructure = {
    project: [],
    user: [],
    catalogUnavailable: false,
  };
  const packages = new Map<string, StructureEntry>();
  const catalog = await projectStructureCatalog(cwd).catch(() => {
    tree.catalogUnavailable = true;
    return { skills: [], plugins: [] };
  });

  function register(
    kind: StructureEntry['kind'],
    name: string,
    file: string,
    owner: string,
    id = digest(kind + '\0' + file),
    hook?: StructureDetail['hook'],
  ) {
    const entry: StructureEntry = {
      id,
      kind,
      name,
      path: relative(owner, file),
    };
    sources.set(id, { entry, root: owner, file, hook });
    return entry;
  }

  async function agents(folder: string, owner: string, extension: string) {
    return (await entries(folder))
      .filter((item) => item.isFile() && item.name.endsWith(extension))
      .map((item) =>
        register(
          'agent',
          basename(item.name, extension),
          join(folder, item.name),
          owner,
        ),
      );
  }

  async function hooks(config: unknown, file: string, owner: string) {
    const parsed = hooksSchema.safeParse(config);
    if (!parsed.success) return [];
    const rows: StructureEntry[] = [];
    for (const [event, groups] of Object.entries(parsed.data.hooks)) {
      for (const [index, raw] of groups.entries()) {
        const parsedGroup = hookGroupSchema.safeParse(raw);
        if (!parsedGroup.success) continue;
        const group = parsedGroup.data;
        const actions = await Promise.all(
          group.hooks.map(async (action) => {
            const filenames =
              action.command?.match(
                /[a-zA-Z0-9_./-]+\.(?:[cm]?js|py|sh|ps1)\b/g,
              ) ?? [];
            for (const name of filenames) {
              const target = resolve(owner, name);
              if (await permittedFile(owner, target)) {
                return { type: action.type, target: relative(owner, target) };
              }
            }
            return { type: action.type, target: null };
          }),
        );
        rows.push(
          register(
            'hook',
            event,
            file,
            owner,
            digest([file, event, index].join('\0')),
            {
              event,
              matcher: group.matcher ?? null,
              actions,
            },
          ),
        );
      }
    }
    return rows;
  }

  async function plugin(folder: string, destination: StructureEntry[]) {
    const found = packages.get(folder);
    if (found) return found;
    const file = join(folder, '.codex-plugin', 'plugin.json');
    const manifest = await read(folder, file)
      .then((text) => manifestSchema.parse(JSON.parse(text)))
      .catch(() => null);
    if (!manifest) return;
    const entry = register('plugin', manifest.name, file, folder);
    let hookFile = file;
    let configuration: unknown = manifest.hooks;
    if (typeof manifest.hooks === 'string') {
      hookFile = resolve(folder, manifest.hooks);
      if (hookFile.endsWith('.json')) {
        configuration = await read(folder, hookFile)
          .then((text) => JSON.parse(text))
          .catch(() => null);
      }
    }
    const children = [
      ...(await agents(join(folder, 'agents'), folder, '.toml')),
      ...(await hooks(configuration, hookFile, folder)),
    ];
    const result = { ...entry, children };
    packages.set(folder, result);
    destination.push(result);
    return result;
  }

  const rootPlugin = await plugin(root, tree.project);
  for (const installed of catalog.plugins) {
    const [name, marketplace] = installed.id.split('@');
    if (name && marketplace && installed.localVersion) {
      await plugin(
        join(cache, marketplace, name, installed.localVersion),
        tree.user,
      );
    }
  }
  const foundSkills = new Set<string>();
  for (const skill of catalog.skills) {
    const file = skill.local ? resolve(root, skill.source) : skill.source;
    const userSkills = join(homedir(), '.agents', 'skills');
    const scope = skill.local
      ? root
      : inside(userSkills, file)
        ? userSkills
        : home;
    if (!(await permittedFile(scope, file))) continue;
    const packagePath = inside(cache, file)
      ? join(cache, ...relative(cache, file).split('/').slice(0, 3))
      : null;
    const parent = packagePath
      ? await plugin(packagePath, tree.user)
      : rootPlugin && skill.local && inside(join(root, 'skills'), file)
        ? rootPlugin
        : undefined;
    const destination =
      parent?.children ?? (skill.local ? tree.project : tree.user);
    const entry = register(
      'skill',
      skill.title,
      file,
      packagePath ?? scope,
      skill.id,
    );
    entry.children = await agents(
      join(dirname(file), 'agents'),
      packagePath ?? scope,
      '.toml',
    );
    destination.push(entry);
    foundSkills.add(file);
  }

  for (const [scope, destination, dirs] of [
    [root, tree.project, ['.agents/skills', '.codex/skills']],
    [home, tree.user, ['skills']],
  ] as const) {
    for (const dir of dirs) {
      for (const item of await entries(join(scope, dir))) {
        if (!item.isDirectory()) continue;
        const file = join(scope, dir, item.name, 'SKILL.md');
        if (foundSkills.has(file) || !(await permittedFile(scope, file)))
          continue;
        const name =
          /^name:\s*([^\r\n]+)/m
            .exec(await read(scope, file).catch(() => ''))?.[1]
            ?.trim() || item.name;
        const entry = register(
          'skill',
          name,
          file,
          scope,
          digest(name + '\0' + file),
        );
        entry.children = await agents(
          join(dirname(file), 'agents'),
          scope,
          '.toml',
        );
        destination.push(entry);
        foundSkills.add(file);
      }
    }
  }
  tree.project.push(
    ...(await agents(join(root, '.codex', 'agents'), root, '.toml')),
    ...(await agents(join(root, '.claude', 'agents'), root, '.md')),
  );
  tree.user.push(...(await agents(join(home, 'agents'), home, '.toml')));
  const localHooks = join(root, '.codex', 'hooks.json');
  const localConfig: unknown = await read(root, localHooks)
    .then((text) => JSON.parse(text))
    .catch(() => null);
  tree.project.push(...(await hooks(localConfig, localHooks, root)));
  return { tree, sources };
}

type Reference = Omit<StructureDetail['relations'][number], 'available'>;

function markdownReferences(text: string, currentFile: string) {
  const ast = fromMarkdown(text, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  const urls = new Map<string, string>();
  const links: Reference[] = [];
  function walk(node: Nodes, visitor: (node: Nodes) => void) {
    visitor(node);
    if ('children' in node)
      for (const child of node.children) walk(child, visitor);
  }
  walk(ast, (node) => {
    if (node.type === 'definition') urls.set(node.identifier, node.url);
  });
  function visit(node: Nodes, command?: string) {
    if (node.type === 'table') {
      const heading = node.children[0]?.children[0]?.children[0];
      const commands =
        heading?.type === 'text' && /^commands?$/i.test(heading.value.trim());
      for (const row of node.children) {
        const first = row.children[0]?.children[0];
        visit(
          row,
          commands && first?.type === 'inlineCode' ? first.value : undefined,
        );
      }
      return;
    }
    if (node.type === 'link' || node.type === 'linkReference') {
      const url = node.type === 'link' ? node.url : urls.get(node.identifier);
      const raw = url?.split(/[?#]/, 1)[0];
      if (!raw || /^[a-z][a-z0-9+.-]*:/i.test(raw) || isAbsolute(raw)) return;
      let path: string;
      try {
        path = decodeURIComponent(raw);
      } catch {
        return;
      }
      if (!/\.md$/i.test(path) || path.includes('\\') || path.includes('\0'))
        return;
      const file = join(dirname(currentFile), path);
      const label =
        node.children
          .map((child) =>
            child.type === 'text' || child.type === 'inlineCode'
              ? child.value
              : '',
          )
          .join('') || basename(file);
      links.push({
        file,
        label,
        line: node.position?.start.line ?? 1,
        command,
      });
    }
    if ('children' in node)
      for (const child of node.children) visit(child, command);
  }
  visit(ast);
  return links;
}

async function sourceRelations(text: string, base: string, target: string) {
  return Promise.all(
    markdownReferences(text, relative(base, target)).map(async (link) => ({
      ...link,
      available: await permittedFile(base, resolve(base, link.file)),
    })),
  );
}

export async function structureSearch(
  tree: ProjectStructure,
  sources: Map<string, Source>,
) {
  async function index(
    items: StructureEntry[],
    parents: string[],
  ): Promise<StructureSearchItem[]> {
    const result: StructureSearchItem[] = [];
    for (const { children, ...entry } of items) {
      const source = sources.get(entry.id);
      if (!source) continue;
      const row: StructureSearchItem = {
        entry,
        name: entry.name,
        path: entry.path,
        parents,
      };
      if (source.hook) {
        row.matcher = source.hook.matcher ?? 'Any';
        row.terms = source.hook.actions.flatMap((action) =>
          action.target ? [action.target] : [],
        );
      }
      const descendants = [...parents, entry.name];
      const matches = [row];
      if (entry.kind === 'skill') {
        const text = await read(source.root, source.file).catch(() => '');
        const base = dirname(source.file);
        const documents = new Map<string, StructureSearchItem>();
        for (const ref of await sourceRelations(text, base, source.file)) {
          if (!ref.available || ref.file === basename(source.file)) continue;
          const terms = [ref.label, ...(ref.command ? [ref.command] : [])];
          const found = documents.get(ref.file);
          if (found) {
            found.terms = [...new Set([...(found.terms ?? []), ...terms])];
          } else {
            documents.set(ref.file, {
              entry,
              name: basename(ref.file),
              path: ref.file,
              parents: descendants,
              file: ref.file,
              terms,
            });
          }
        }
        matches.push(...documents.values());
      }
      if (children?.length)
        matches.push(...(await index(children, descendants)));
      result.push(...matches);
    }
    return result;
  }
  const scopes = await Promise.all([
    index(tree.project, ['Project']),
    index(tree.user, ['User']),
  ]);
  return scopes.flat();
}

export async function structureDetail(
  source: Source,
  file: string | undefined,
  versions: WorkflowVersion[],
  folderKey: string,
) {
  const base = dirname(source.file);
  const target = file ? resolve(base, file) : source.file;
  if (
    file &&
    (source.entry.kind !== 'skill' ||
      !/\.md$/i.test(file) ||
      !inside(base, target))
  ) {
    throw new Error('Unknown source');
  }
  const text = source.hook
    ? JSON.stringify(source.hook, null, 2)
    : await read(source.root, target);
  const changes = new Map<string, string | null>();
  const skillDigest =
    source.entry.kind === 'skill'
      ? digest(
          target === source.file ? text : await read(source.root, source.file),
        )
      : null;
  const referenceDigest = skillDigest && file ? digest(text) : undefined;
  if (file && referenceDigest) changes.set(file, referenceDigest);
  const usedIn: StructureDetail['usedIn'] = [];
  if (skillDigest)
    for (const { id, version, definition } of versions) {
      for (const step of definition.steps) {
        const skill = step.kind === 'task' ? step.codexSkill : undefined;
        if (
          skill?.id !== source.entry.id ||
          (skill.folderKey && skill.folderKey !== folderKey)
        )
          continue;
        const ref = skill.reference;
        if (file && ref?.file !== file) continue;
        let sourceChanged = skill.digest !== skillDigest;
        if (ref) {
          if (!changes.has(ref.file)) {
            const path = resolve(base, ref.file);
            changes.set(
              ref.file,
              inside(base, path)
                ? await read(source.root, path)
                    .then(digest)
                    .catch(() => null)
                : null,
            );
          }
          sourceChanged ||= changes.get(ref.file) !== ref.digest;
        }
        usedIn.push({
          id,
          name: definition.name,
          version,
          step: step.id,
          title: step.title,
          sourceChanged,
        });
      }
    }
  const relations =
    source.entry.kind === 'skill'
      ? await sourceRelations(text, base, target)
      : [];
  return {
    text,
    path: relative(source.root, target),
    skillDescription: skillDigest && !file ? skillDescription(text) : undefined,
    skillSource: skillDigest
      ? { digest: skillDigest, referenceDigest }
      : undefined,
    relations,
    usedIn,
    hook: source.hook,
  } satisfies StructureDetail;
}
