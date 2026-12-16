import type { WorkflowDefinition, ModelSettings } from '@studio/contracts';
import { needsAstra } from './codex-modes.js';
import { RunnerError, type DocumentRunner } from './document-runner.js';
import { claudeRunner } from './claude-runner.js';

export function providerFor(flow: WorkflowDefinition) {
  const tasks = flow.steps.filter((s) => s.kind === 'task');
  return tasks.some((s) => s.agent === 'claude')
    ? tasks.every((s) => s.agent === 'claude')
      ? 'claude'
      : 'mixed'
    : 'codex';
}
export function agents(codex: DocumentRunner, claude = claudeRunner) {
  return {
    forStep: (step: { agent?: string }) => {
      if (step.agent === 'unassigned') throw new RunnerError('output');
      return step.agent === 'claude' ? claude : codex;
    },
    async ready(
      flow: WorkflowDefinition,
      settings?: ModelSettings,
      files = false,
    ) {
      const provider = providerFor(flow);
      if (provider === 'codex') return codex.ready(needsAstra(flow, settings));
      if (
        files ||
        flow.steps.some(
          (s) =>
            s.kind === 'task' &&
            (s.tool === 'workplot-ui' || s.improvementRoutes),
        )
      )
        throw new RunnerError('claude_scope');
      const version = await claude.ready();
      return provider === 'claude'
        ? version
        : [await codex.ready(needsAstra(flow, settings)), version].join(' / ');
    },
  };
}
