import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type {
  DesignSkill,
  WorkflowDefinition,
  GitTarget,
  TaskSkill,
} from '@studio/contracts';

const project = fileURLToPath(new URL('../../../', import.meta.url));
const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

type Entry = {
  name: string;
  description: string;
  path: string;
  enabled: boolean;
  scope: string;
};

const localPlugins = z.object({
  marketplaces: z.array(
    z.object({
      plugins: z.array(
        z.object({
          id: z.string().regex(/^[\w.-]+@[\w.-]+$/),
          localVersion: z
            .string()
            .regex(/^[\w.+-]+$/)
            .nullable(),
          installed: z.boolean(),
        }),
      ),
    }),
  ),
});
type CatalogSkill = Pick<Entry, 'description' | 'scope' | 'path'> & {
  id: string;
  title: string;
};

async function discover(cwd: string, includePlugins = false) {
  const child = spawn('codex', ['app-server'], {
    cwd,
    timeout: 10000,
    killSignal: 'SIGKILL',
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  // A CLI that exits during its handshake also closes the input pipe.
  child.stdin.on('error', () => {});
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const send = (message: object) =>
    child.stdin.write(JSON.stringify(message) + '\n');
  let skills: CatalogSkill[] | undefined;
  try {
    await once(child, 'spawn');
    send({
      method: 'initialize',
      id: 1,
      params: { clientInfo: { name: 'workplot', version: '0.1' } },
    });
    for await (const line of lines) {
      const reply = JSON.parse(line);
      if (reply.id === 3 && skills) {
        const plugins = localPlugins.safeParse(reply.result);
        return {
          skills,
          plugins: plugins.success
            ? plugins.data.marketplaces.flatMap((m) =>
                m.plugins.filter((p) => p.installed && p.localVersion),
              )
            : [],
        };
      }
      if (reply.error) throw new Error('Codex skill discovery failed');
      if (reply.id === 1) {
        send({ method: 'initialized' });
        send({ method: 'skills/list', id: 2, params: { cwds: [cwd] } });
      }
      if (reply.id === 2) {
        const entries: Entry[] = reply.result.data[0].skills;
        skills = entries
          .filter(
            (e) =>
              e.enabled &&
              isAbsolute(e.path) &&
              basename(e.path) === 'SKILL.md',
          )
          .map((e) => ({
            id: sha256(e.name + '\0' + e.path),
            title: e.name,
            description: e.description,
            scope: e.scope,
            path: e.path,
          }));
        if (!includePlugins) return { skills, plugins: [] };
        send({
          method: 'plugin/list',
          id: 3,
          params: { cwds: [cwd], marketplaceKinds: ['local'] },
        });
      }
    }
    if (skills) return { skills, plugins: [] };
    throw new Error('Codex skill discovery stopped');
  } finally {
    lines.close();
    child.stdin.destroy();
    child.kill();
  }
}

const pending = new Map<string, Promise<CatalogSkill[]>>();
function inventory(cwd = project) {
  let result = pending.get(cwd);
  if (!result) {
    result = discover(cwd)
      .then(({ skills }) => skills)
      .finally(() => pending.delete(cwd));
    pending.set(cwd, result);
  }
  return result;
}

type Folder = NonNullable<WorkflowDefinition['projectFolder']>;
export function skillFolder(
  bindings: Pick<GitTarget, 'serviceId' | 'checkoutId' | 'path'>[],
  folder: Pick<Folder, 'serviceId' | 'checkoutId' | 'folderKey'>,
) {
  const binding = bindings.find(
    (b) =>
      b.serviceId === folder.serviceId &&
      b.checkoutId === folder.checkoutId &&
      sha256(b.path) === folder.folderKey,
  );
  if (!binding) throw new Error('Project folder unavailable');
  return binding.path;
}

function catalogEntries(cwd: string, entries: CatalogSkill[]) {
  return entries.map(({ id, title, description, path }) => {
    const local = relative(cwd, path);
    const inProject = !local.startsWith('../') && !isAbsolute(local);
    return {
      id,
      title,
      description,
      local: inProject,
      source: inProject ? local : path,
    };
  });
}

export async function projectCatalog(cwd: string) {
  return catalogEntries(cwd, await inventory(cwd));
}

export async function projectStructureCatalog(cwd: string) {
  const { skills, plugins } = await discover(cwd, true);
  return { skills: catalogEntries(cwd, skills), plugins };
}

export async function projectSkill(cwd: string, id: string, file?: string) {
  const entry = (await inventory(cwd)).find((s) => s.id === id);
  if (!entry) throw new Error('Skill unavailable');
  const instructions = await readFile(entry.path, 'utf8');
  const references = [
    ...new Set(
      Array.from(
        instructions.matchAll(
          /\]\((?:\.\/)?((?:reference|references)\/[\w./-]+\.md)\)/g,
        ),
        (m) => m[1]!,
      ).filter((name) => !name.split('/').includes('..') && name.length <= 256),
    ),
  ];
  const info = {
    id,
    title: entry.title,
    digest: sha256(instructions),
    instructions,
    references,
  };
  if (!file) return { ...info, document: null };
  if (!references.includes(file)) throw new Error('Unknown reference');
  const base = await realpath(dirname(entry.path));
  const path = await realpath(join(base, file));
  if (
    !path.startsWith(base + '/') ||
    !(await stat(path)).isFile() ||
    (await stat(path)).size > 128000
  )
    throw new Error('Invalid reference');
  const text = await readFile(path, 'utf8');
  return { ...info, document: { file, text, digest: sha256(text) } };
}

export async function boundProjectSkill(cwd: string, binding: TaskSkill) {
  const skill = await projectSkill(cwd, binding.id, binding.reference?.file);
  if (
    skill.digest !== binding.digest ||
    skill.title !== binding.title ||
    skill.document?.digest !== binding.reference?.digest
  )
    throw new Error('Skill changed');
  return {
    ...skill,
    instructions:
      skill.instructions +
      (skill.document
        ? '\n\n' + skill.document.file + '\n' + skill.document.text
        : ''),
  };
}

export async function listDesignSkills() {
  return (await inventory()).map(({ id, title, description, scope }) => ({
    id,
    title,
    description,
    scope,
  }));
}

export async function readDesignSkill(
  id: string,
): Promise<DesignSkill | undefined> {
  const entry = (await inventory()).find((item) => item.id === id);
  if (!entry) return;
  const { path, ...summary } = entry;
  let instructions: string;
  try {
    instructions = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  return { ...summary, digest: sha256(instructions), instructions };
}
