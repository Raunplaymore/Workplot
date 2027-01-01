import { AsyncLocalStorage } from 'node:async_hooks';
import type { CallUsage, ModelSettings } from '@studio/contracts';
import type { CommandCheck } from './timeout-history.js';
import type { DeadlineReason } from './codex-deadline.js';
export const callContext = new AsyncLocalStorage<{
  settings?: ModelSettings;
  useAstraCli?: boolean;
  isolatedGit?: boolean;
  npmAttempts?: Set<string>;
  skillTrial?: { projectRoot: string };
  check?: (value: CommandCheck) => void;
  record: (model: string, effort: string, usage?: CallUsage) => void;
}>();
export class RunnerError extends Error {
  constructor(
    public readonly reason:
      | 'claude_login'
      | 'claude_cli'
      | 'claude_scope'
      | 'claude_output'
      | 'claude_timeout'
      | 'quota'
      | 'login'
      | 'mode_unavailable'
      | 'cli'
      | 'output'
      | 'workspace_blocked'
      | 'timeout'
      | 'termination'
      | 'task_skill'
      | 'review_changed'
      | 'ui_edit'
      | 'ui_check'
      | 'ui_browser',
    public readonly exitSignal?: string,
    public readonly quotaRetryAt?: number,
    public readonly deadline?: DeadlineReason,
    public readonly detail?: string,
  ) {
    super(reason);
  }
}

export interface DocumentRunner {
  ready(astra?: boolean): Promise<string>;
  write(
    prompt: string,
    signal: AbortSignal,
    observe: (info: { pid?: number; sessionId?: string }) => void,
    tool?: 'market-calendar',
    documentOnly?: boolean,
    images?: readonly string[],
    workspace?: string,
    readOnlyWorkspace?: boolean,
  ): Promise<{ kind: 'document' | 'question'; text: string }>;
}
