import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  persistentModel,
  type ModelSettings,
  type WorkflowDefinition,
} from '@studio/contracts';

export function codexProfile(settings?: ModelSettings) {
  const execution = settings?.execution;
  if (!execution) return undefined;
  switch (execution.provider) {
    case 'openai':
      return { effort: execution.mode, limitMs: execution.minutes * 60000 };
    default:
      throw Error('Unsupported execution provider');
  }
}
export function assessmentSettings(
  settings?: ModelSettings,
): ModelSettings | undefined {
  return settings?.execution
    ? { model: settings.model, effort: 'high' }
    : settings;
}

const bundled =
  '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
const exec = promisify(execFile);
export function supportsPersistent(models: unknown) {
  return (
    Array.isArray(models) &&
    models.some(
      (m) =>
        m?.slug === persistentModel &&
        Array.isArray(m.supported_reasoning_levels) &&
        m.supported_reasoning_levels.some(
          (l: { effort: string }) => l?.effort === 'persistent',
        ),
    )
  );
}
async function discover() {
  for (const command of process.platform === 'darwin'
    ? ['codex', bundled]
    : ['codex']) {
    try {
      const { stdout } = await exec(command, ['debug', 'models', '--bundled'], {
        timeout: 5000,
        maxBuffer: 8 * 1024 * 1024,
        env: { HOME: process.env.HOME, PATH: process.env.PATH },
      });
      if (supportsPersistent(JSON.parse(stdout).models)) return command;
    } catch {
      continue;
    }
  }
  return undefined;
}
let cached: Promise<string | undefined> | undefined;
export const astraCommand = () => (cached ??= discover());
export async function executionModes() {
  return (await astraCommand())
    ? [
        {
          provider: 'openai',
          model: persistentModel,
          mode: 'persistent',
          label: 'Persistent',
        },
      ]
    : [];
}
export function needsAstra(flow: WorkflowDefinition, settings?: ModelSettings) {
  return (
    settings?.model === persistentModel ||
    flow.steps.some(
      (s) => s.kind === 'task' && s.modelSettings?.model === persistentModel,
    )
  );
}
