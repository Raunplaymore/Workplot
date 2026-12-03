import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  lstatSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {
  lstat,
  mkdtemp,
  mkdir,
  readdir,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const skillSourceParts = /^(---\r?\n)([\s\S]*?\r?\n)(---\r?\n)([\s\S]+)$/;
export function skillDescription(source: string) {
  const header = skillSourceParts.exec(source)?.[2];
  const value = header?.match(
    /^description:[ \t]*(.*)((?:\r?\n[ \t]+[^\r\n]*)*)/m,
  );
  if (!value) return;
  const text = value[1]!.trim();
  return /^[>|][-+]?$/u.test(text)
    ? value[2]!
        .trim()
        .split(/\r?\n/)
        .map((line) => line.trim())
        .join(' ')
    : text;
}

const nameField = /^name: ([a-z0-9]+(?:-[a-z0-9]+)*)\r?$/m;

export function skillVariant(source: string) {
  const parts = skillSourceParts.exec(source);
  const originalName = parts?.[2]?.match(nameField)?.[1];
  const description = skillDescription(source);
  if (
    !parts ||
    !originalName ||
    originalName.length > 64 ||
    !description ||
    description.length > 1024
  )
    return;
  const name = originalName.slice(0, 56).replace(/-$/, '') + '-project';
  const license = parts[2]!.match(/^license: (.+)$/m)?.[1]?.trim();
  return {
    name,
    originalName,
    originalFrontmatter: parts[1]! + parts[2]! + parts[3]!,
    license,
    frontmatter:
      parts[1]! +
      parts[2]!.replace(nameField, (line) =>
        line.replace('name: ' + originalName, 'name: ' + name),
      ) +
      parts[3]!,
    body: parts[4]!.trim(),
  };
}

export async function skillArchive(
  variant: NonNullable<ReturnType<typeof skillVariant>>,
  body: string,
  license: { filename: string; text: string } | undefined,
) {
  const root = await mkdtemp(join(tmpdir(), 'workplot-skill-'));
  try {
    const folder = join(root, variant.name);
    await mkdir(folder, { mode: 0o700 });
    await writeFile(
      join(folder, 'SKILL.md'),
      variant.frontmatter + '\n' + body.trim() + '\n',
    );
    if (license) await writeFile(join(folder, license.filename), license.text);
    const { stdout } = await promisify(execFile)(
      'tar',
      ['-czf', '-', '-C', root, variant.name],
      { encoding: 'buffer', maxBuffer: 512 * 1024, timeout: 5000 },
    );
    return stdout;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export class SkillUpdateConflict extends Error {}

export const skillBackupName = /^\.workplot-skill-[a-f0-9-]{36}\.md$/;

export function projectSkillText(frontmatter: string, body: string) {
  const newline = frontmatter.endsWith('\r\n') ? '\r\n' : '\n';
  return frontmatter + newline + body.replace(/\r?\n/g, newline) + newline;
}

export function replaceProjectSkill(
  file: string,
  expected: string,
  revised: string,
) {
  const original = Buffer.from(expected);
  function verifySource() {
    const info = lstatSync(file);
    if (
      !info.isFile() ||
      info.size !== original.length ||
      realpathSync(file) !== file ||
      !readFileSync(file).equals(original)
    ) {
      throw new SkillUpdateConflict();
    }
    return info.mode & 0o777;
  }

  const mode = verifySource();
  const directory = dirname(file);
  const base = '.workplot-skill-' + randomUUID();
  const temporary = join(directory, base + '.tmp');
  const backup = base + '.md';
  const backupPath = join(directory, backup);

  writeFileSync(temporary, revised, { flag: 'wx', mode: 0o600 });
  let backedUp = false;
  let applied = false;
  try {
    chmodSync(temporary, mode);
    writeFileSync(backupPath, original, { flag: 'wx', mode: 0o600 });
    backedUp = true;
    verifySource();
    renameSync(temporary, file);
    applied = true;
    return backup;
  } finally {
    if (!applied) {
      rmSync(temporary, { force: true });
      if (backedUp) rmSync(backupPath, { force: true });
    }
  }
}

export async function projectSkillVersions(file: string) {
  const directory = dirname(file);
  const names = await readdir(directory);
  const versions: { backup: string; savedAt: string }[] = [];
  for (const name of names) {
    if (!skillBackupName.test(name)) continue;
    const info = await lstat(join(directory, name)).catch(() => undefined);
    if (info?.isFile() && info.size <= 256 * 1024)
      versions.push({ backup: name, savedAt: info.mtime.toISOString() });
  }
  return versions
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    .slice(0, 50);
}

export async function readProjectSkillVersion(file: string, backup: string) {
  if (!skillBackupName.test(backup)) throw new SkillUpdateConflict();
  const path = join(dirname(file), backup);
  const info = await lstat(path);
  if (
    !info.isFile() ||
    info.size > 256 * 1024 ||
    (await realpath(path)) !== path
  )
    throw new SkillUpdateConflict();
  const bytes = readFileSync(path);
  const text = bytes.toString('utf8');
  if (!Buffer.from(text).equals(bytes)) throw new SkillUpdateConflict();
  return text;
}
