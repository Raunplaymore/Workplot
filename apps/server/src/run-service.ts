import { needsAstra } from './codex-modes.js';
import { requestContext as sessionRequestContext } from './session-request-handoff.js';
import {
  previousAttempts,
  describeTimeouts,
  type CommandCheck,
} from './timeout-history.js';
import { routeImprovements } from './improvement-router.js';
import { reserveQaPort } from './qa-port.js';
import { expandWorkflow } from './linked-workflow.js';
import { probeRecovery } from './recovery-probe.js';
import { verificationRecovery } from './verification-recovery.js';
import {
  recommendationTitle,
  reviewRecommendation,
  type ApprovedRecommendation,
} from './recommendation-review.js';
import { verifyGit, inspectGit } from './git-target.js';
import {
  AttachmentError,
  snapshotFiles,
  checkWorkspace,
} from './request-files.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { extname } from 'node:path';
import { createGitIntegration } from './git-integration.js';
import { CommitCheckError, manageWorktrees } from './git-worktree.js';
import type { GitTarget, RequestFiles } from '@studio/contracts';
import { createHash, randomUUID } from 'node:crypto';
import { constants, writeSync } from 'node:fs';
import {
  access,
  lstat,
  mkdir,
  open,
  realpath,
  writeFile,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  requiredInputFields,
  writableStep,
  workspaceBlockedNote,
  workFoldersOverlap,
  missingInputFields,
  orderedSteps,
  workflowPlan,
  runEventsSchema,
  type ResultPromptOrigin,
  type RunDecision,
  type RunInput,
  type RunMaterial,
  type RunView,
  type RetryCheckpoint,
  type PausedReview,
} from '@studio/contracts';
import { repeatsUnchangedChecks } from './repeated-checks.js';
import { discoveryBrief, shots } from './visual-discovery.js';
import { integrateUiSources } from './master-integration.js';
import {
  readUiSources,
  readUiWorkRecord,
  runUiWork,
  selectUiTask,
} from './ui-work.js';
import {
  boundProjectSkill,
  readDesignSkill,
  skillFolder,
} from './design-skills.js';
import {
  callContext,
  RunnerError,
  type DocumentRunner,
} from './document-runner.js';
import { agents } from './agents.js';
import {
  StoreConflict,
  RetrySlotBusy,
  StoreNotFound,
  type StudioStore,
} from './studio-store.js';

type Gate = NonNullable<RunView['gate']>;
type Document = { file: string; text: string };
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
type WriteScope = {
  path: string;
  repositoryId?: string;
  taskId?: string | null;
  master?: boolean;
};
type Execution = {
  writeScope?: WriteScope;
  view: RunView;
  controller: AbortController;
  decide?: (decision: RunDecision | undefined) => void;
  lastGate?: RunDecision;
  delegatedBrief?: string;
  redirected?: boolean;
  done?: Promise<void>;
  logDescriptor?: number;
  attempt?: { id: number; checks: CommandCheck[] };
  storageFailed?: boolean;
  review?: PausedReview;
  restored?: boolean;
  suspended?: boolean;
  sessionId: string | null;
  process: RunInput['process'];
};

function newExecution(
  summary: RunView['summary'],
  results: string[] = [],
  stepId: string | null = null,
): Execution {
  return {
    view: { summary, results, gate: null, stepId, note: null },
    controller: new AbortController(),
    sessionId: null,
    process: null,
  };
}

const terminal = new Set(['completed', 'stopped', 'failed', 'unknown']);
const failureText = {
  workspace_blocked: workspaceBlockedNote,
  mode_unavailable:
    '선택한 OpenAI 실행 모드를 확인할 수 없습니다. Codex 버전과 모델을 확인하세요.',
  timeout: 'Codex 응답 제한 시간에 도달했습니다.',
  quota: 'Codex 사용 한도에 도달했습니다.',
  ui_edit: '화면 작업본에서 변경 범위를 확인할 수 없습니다.',
  ui_browser:
    'Chromium으로 화면 작업본을 열지 못했습니다. 브라우저 설치와 작업본을 확인하세요.',
  ui_check: '화면 작업본의 타입 검사 또는 빌드가 실패했습니다.',
  review_changed:
    '승인 대기 당시의 문서와 일치하지 않아 검토를 복원할 수 없습니다.',
  claude_login:
    'Claude Code 로그인이 필요합니다. claude auth login 후 다시 실행하세요.',
  claude_cli:
    'Claude Code CLI를 실행할 수 없습니다. 설치와 연결 상태를 확인하세요.',
  claude_output: 'Claude Code 응답을 문서로 확인할 수 없습니다.',
  claude_timeout: 'Claude Code 응답 제한 시간에 도달했습니다.',
  claude_scope:
    'Claude Code 단계가 있는 Flow는 텍스트 자료만 지원합니다. 작업 폴더, 이미지, 화면 작업을 제외하세요.',
  login: '터미널에서 Codex의 ChatGPT 로그인을 확인하세요.',
  cli: 'Codex를 실행하지 못했습니다. 설치와 로그인 상태를 확인하세요.',
  output: 'Codex가 유효한 문서 또는 질문을 반환하지 않았습니다.',
  task_skill:
    '연결한 Codex 스킬을 읽을 수 없거나 저장 당시와 달라졌습니다. 스킬을 복원하거나 흐름에서 다시 연결하세요.',
  termination: 'Codex 프로세스 종료를 확인하지 못했습니다.',
};

export function createRunService(
  store: StudioStore,
  runner: DocumentRunner,
  root: string,
  expired: (id: string) => boolean,
) {
  const providers = agents(runner);
  const ownerId = randomUUID();
  const executions = new Map<string, Execution>();
  let closing = false;
  let integrationTail: Promise<void> = Promise.resolve();
  const integrationControllers = new Map<string, AbortController>();
  const integrating = new Map<
    string,
    Promise<ReturnType<StudioStore['integrationReport']>>
  >();
  async function checkedSources(id: string, step: string) {
    const files = await readUiSources(
      join(await folder(id), 'ui-' + step, 'src'),
    );
    if (store.uiDigest(id, step) !== hash(JSON.stringify(files)))
      throw new Error('검증 후 작업본 소스가 변경됐습니다.');
    return files;
  }
  function integrate(id: string) {
    if (store.masterStopped(id)) throw new StoreConflict();
    const pending = integrating.get(id);
    if (pending) return pending;
    const master = store.masterRun(id);
    if (!master) throw new StoreNotFound();
    const baseline = store.masterSources(id);
    if (
      !baseline ||
      master.children.some(
        (c) => store.run(c.runId).summary.status !== 'completed',
      )
    )
      throw new StoreConflict();
    const previous = store.integrationReport(id);
    if (previous?.status === 'verified' || previous?.status === 'unchanged')
      return Promise.resolve(previous);
    const controller = new AbortController();
    integrationControllers.set(id, controller);
    const work = integrationTail
      .then(async () => {
        try {
          controller.signal.throwIfAborted();
          const branches = [];
          for (const child of master.children) {
            const { summary, results } = store.run(child.runId);
            const def = store.executionDefinition(
              summary.workflowId,
              summary.workflowVersion,
            );
            const ui = orderedSteps(def)
              .filter((s) => s.kind === 'task' && s.tool === 'workplot-ui')
              .at(-1);
            if (ui && !results.includes(ui.id + '.md'))
              throw new StoreConflict();
            const files = ui
              ? await checkedSources(child.runId, ui.id)
              : baseline;
            branches.push({ id: child.taskId, files });
          }
          const report = await integrateUiSources(
            root,
            baseline,
            branches,
            controller.signal,
          );
          if (!controller.signal.aborted) store.saveIntegration(id, report);
          return report;
        } catch (e) {
          const report = {
            status: 'failed',
            reason: e instanceof Error ? e.message : '통합 실패',
          };
          if (!controller.signal.aborted) store.saveIntegration(id, report);
          return report;
        }
      })
      .finally(() => {
        integrating.delete(id);
        integrationControllers.delete(id);
      });
    integrationTail = work.then(
      () => {},
      () => {},
    );
    integrating.set(id, work);
    return work;
  }
  function occupied(execution: Execution) {
    const status = execution.view.summary.status;
    return !terminal.has(status) || status === 'unknown';
  }
  const gitIntegration = createGitIntegration(store);
  const worktrees = manageWorktrees(store, root);
  function writeScope(summary: RunView['summary']): WriteScope | undefined {
    const target = summary.requestFiles?.gitTarget;
    if (target)
      return {
        path: target.root,
        repositoryId: target.repositoryId,
        taskId: summary.developmentTaskId,
        master: Boolean(summary.master),
      };
    const path = summary.snapshotId
      ? store.requestWorkspace(summary.snapshotId)
      : summary.requestFiles?.workspace;
    return path ? { path } : undefined;
  }
  function blocked(scope?: WriteScope, owner?: RunView['summary']) {
    if (closing) return true;
    if (!scope) return false;
    return [...executions.values()].some((execution) => {
      const s = execution.view.summary;
      const other = execution.writeScope;
      if (
        !other ||
        !occupied(execution) ||
        s.id === owner?.id ||
        (owner?.master &&
          s.master?.runId === owner.master.runId &&
          s.status !== 'unknown')
      )
        return false;
      if (scope.repositoryId && other.repositoryId)
        return (
          Boolean(scope.taskId && scope.taskId === other.taskId) ||
          (scope.repositoryId === other.repositoryId &&
            Boolean(scope.master || other.master || s.status === 'unknown'))
        );
      return workFoldersOverlap(scope.path, other.path);
    });
  }
  function hasRetrySlot(summary: RunView['summary']) {
    return (
      !blocked(writeScope(summary), summary) &&
      (!summary.master || !store.masterStopped(summary.master.runId))
    );
  }
  async function verifyBinding(target: GitTarget, folder: string) {
    if (
      !store
        .bindings()
        .some(
          (b) =>
            b.serviceId === target.serviceId &&
            b.service === target.service &&
            b.path === target.path &&
            b.checkoutId === target.checkoutId &&
            b.repositoryId === target.repositoryId,
        )
    )
      throw new AttachmentError('등록한 서비스와 체크아웃을 다시 선택하세요.');
    await verifyGit(target, folder, true);
  }
  function track(execution: Execution) {
    execution.writeScope = writeScope(execution.view.summary);
    for (const [id, entry] of executions)
      if (!occupied(entry)) executions.delete(id);
    executions.set(execution.view.summary.id, execution);
  }

  function view(id: string): RunView {
    const active = executions.get(id);
    if (active?.view.summary.id === id && !expired(id)) return active.view;
    const { summary, results, retry } = store.run(id);
    if (summary.status === 'failed' && retry)
      return {
        summary,
        results,
        stepId: retry.stepId,
        failureId: retry.failureId,
        quotaRetryAt: retry.quotaRetryAt,
        timedOut: retry.timedOut,
        workspaceBlocked: retry.workspaceBlocked,
        note:
          retry.failureNote ?? (retry.timedOut ? failureText.timeout : null),
        gate: null,
      };
    if (terminal.has(summary.status))
      return { summary, results, stepId: null, note: null, gate: null };
    return {
      summary: { ...summary, status: 'unknown' },
      results,
      stepId: null,
      note: '서버가 이전 실행의 종료를 확인하지 못했습니다.',
      gate: null,
    };
  }

  function logEvent(
    execution: Execution,
    status: RunInput['status'],
    reviewCompleted = false,
  ) {
    const { results } = execution.view;
    if (execution.logDescriptor !== undefined) {
      writeSync(
        execution.logDescriptor,
        JSON.stringify({
          status,
          stepId: execution.view.stepId,
          results,
          gate: execution.view.gate?.kind ?? null,
          ...(reviewCompleted && { reviewCompleted: true }),
          ...(status === 'stopped' &&
            execution.view.summary.lastReview?.decision === 'decline' &&
            execution.view.stepId ===
              execution.view.summary.lastReview.stepId && {
              reviewDeclined: true,
            }),
          ...(status === 'failed' &&
            execution.view.note && { failureReason: execution.view.note }),
          at: new Date().toISOString(),
        }) + '\n',
      );
    }
  }
  function persist(
    execution: Execution,
    status: RunInput['status'],
    retry?: RetryCheckpoint,
    completedHashes?: string[],
  ) {
    const { summary, results } = execution.view;
    logEvent(execution, status);
    execution.view.summary = store.updateRun(summary.id, {
      status,
      results,
      sessionId: execution.sessionId,
      process: execution.process,
      retry,
      completedHashes,
    });
  }

  async function folder(id: string, create = false) {
    const realRoot = await realpath(resolve(root));
    const runs = join(realRoot, 'runs');
    if (create) await mkdir(runs, { recursive: true, mode: 0o700 });
    if (!(await lstat(runs)).isDirectory() || (await realpath(runs)) !== runs)
      throw new RunnerError('output');
    const directory = join(runs, id);
    if (create) await mkdir(directory, { mode: 0o700 });
    if (
      !(await lstat(directory)).isDirectory() ||
      (await realpath(directory)) !== directory
    )
      throw new RunnerError('output');
    return directory;
  }

  async function artifact(id: string, filename: string) {
    if (!view(id).results.includes(filename)) throw new StoreNotFound();
    let text = await readRunFile(id, filename);
    for (const edit of store.reviewEdits(id, filename)) {
      if (hash(text) !== edit.expected) throw new StoreConflict();
      text = edit.text;
    }
    return text;
  }
  async function verifiedRepair(
    id: string,
    failure: string,
    step: string,
    task: string,
    head: string,
  ) {
    const repairId = store.repairForFailure(id, failure, step);
    if (!repairId) return;
    const repair = store.run(repairId);
    const tree = store.worktree(task);
    if (
      repair.summary.status !== 'completed' ||
      repair.summary.developmentTaskId !== task ||
      tree?.head !== head ||
      tree.dirtyHash ||
      tree.pending
    )
      return;
    const file = 'verify-repair.md';
    const index = repair.results.indexOf(file);
    if (index < 0) return;
    const report = await artifact(repairId, file);
    if (
      hash(report) !== repair.completedHashes?.[index] ||
      report.split('\n')[0] !== '작업 브랜치 커밋 · ' + head
    )
      return;
    return (
      '검증 통과\n\n[복구 실행](#/runs/' +
      repairId +
      ')에서 현재 작업 브랜치 커밋 `' +
      head +
      '`의 후보 검사를 통과했습니다.'
    );
  }
  async function retryRepairReport(
    id: string,
    retry: RetryCheckpoint,
    task?: string,
  ) {
    const repairId = store.repairForFailure(id, retry.failureId, retry.stepId);
    if (!task || !repairId) return;
    const repair = store.run(repairId);
    const index = repair.results.indexOf('verify-repair.md');
    if (
      repair.summary.status !== 'completed' ||
      repair.summary.developmentTaskId !== task ||
      index < 0
    )
      return;
    const report = await artifact(repairId, 'verify-repair.md');
    if (hash(report) !== repair.completedHashes?.[index])
      throw new StoreConflict();
    return {
      repairId,
      report: report.slice(0, 4000),
      usage:
        '복구 관찰 자료다. 현재 변경과 실제 파일을 대조한 뒤 남은 일만 수행하고 현재 단계의 결과 문서를 반환한다.',
    };
  }
  async function hostRetryEvidence(
    runId: string,
    failureId: string,
    task: string,
  ) {
    const tree = store.worktree(task);
    if (!tree?.dirtyHash) return;
    const file = 'host-qa-' + failureId + '.json';
    try {
      const receipt = JSON.parse(await readRunFile(runId, file));
      if (
        receipt.run === runId &&
        receipt.failure === failureId &&
        receipt.head === tree.head &&
        receipt.dirtyHash === tree.dirtyHash &&
        typeof receipt.summary === 'string' &&
        receipt.summary.length <= 6000
      )
        return {
          file,
          summary: receipt.summary,
          head: tree.head,
          dirtyHash: tree.dirtyHash,
        };
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code !== 'ENOENT' &&
        !(error instanceof SyntaxError) &&
        !(error instanceof StoreNotFound)
      )
        throw error;
    }
  }
  const checkingPorts = new Set<string>();
  async function portEvidence(id: string) {
    const run = view(id);
    if (
      !terminal.has(run.summary.status) ||
      expired(id) ||
      !run.results.includes('change-evidence.md')
    )
      return;
    const text = await artifact(id, 'change-evidence.md').catch((error) => {
      if (error instanceof StoreNotFound) return '';
      throw error;
    });
    const line = text
      .split('\n')
      .find((s) =>
        /(?:QA 서버|루프백 포트|listen).{0,180}(?:EPERM|EACCES|EADDRINUSE)|(?:EPERM|EACCES|EADDRINUSE).{0,180}(?:QA 서버|루프백 포트|listen)/i.test(
          s,
        ),
      );
    if (!line) return;
    return {
      evidence: hash(text),
      reason: /EADDRINUSE/i.test(line)
        ? '검사 기록에서 QA 포트가 이미 사용 중이었습니다.'
        : '검사 기록에서 QA 서버의 로컬 포트 사용 권한이 거부됐습니다.',
    };
  }
  function portState(
    id: string,
    failure: { evidence: string; reason: string },
  ) {
    const last = store.portResult(id, failure.evidence);
    return {
      token: last?.token ?? failure.evidence,
      status: checkingPorts.has(id)
        ? ('checking' as const)
        : last?.passed
          ? ('passed' as const)
          : ('failed' as const),
      reason: last?.reason ?? failure.reason,
    };
  }
  async function uiHandoff(id: string, step: string) {
    if (expired(id)) return;
    const directory = join(await folder(id), 'ui-' + step);
    const record = (await readUiWorkRecord(directory))?.handoff;
    if (!record) return;
    return {
      status: record.status,
      baseline: {
        source: join(
          directory,
          record.status === 'verified' ? 'src' : 'before/src',
        ),
        digest: record.digest,
      },
    };
  }

  async function uiOutcomes({
    summary,
    results,
  }: RunView): Promise<RunView['uiOutcomes']> {
    if (
      summary.status !== 'completed' ||
      !results.length ||
      expired(summary.id)
    )
      return;
    const definition = store.executionDefinition(
      summary.workflowId,
      summary.workflowVersion,
    );
    const outcomes: NonNullable<RunView['uiOutcomes']> = [];
    for (const step of definition.steps) {
      const file = step.id + '.md';
      if (
        step.kind !== 'task' ||
        step.tool !== 'workplot-ui' ||
        !results.includes(file)
      )
        continue;
      try {
        const record = await uiHandoff(summary.id, step.id);
        if (record) outcomes.push({ file, status: record.status });
      } catch {
        outcomes.push({ file, status: 'unavailable' });
      }
    }
    return outcomes.length ? outcomes : undefined;
  }

  async function captureDirectory(id: string, file: string) {
    const { summary, results } = view(id);
    if (expired(id) || !results.includes(file)) throw new StoreNotFound();
    const definition = store.executionDefinition(
      summary.workflowId,
      summary.workflowVersion,
    );
    const step = definition.steps.find(
      (s) =>
        s.kind === 'task' && s.tool === 'workplot-ui' && s.id + '.md' === file,
    );
    if (!step) return null;
    return join(await folder(id), 'ui-' + step.id);
  }

  async function captureFile(directory: string, phase: string, image: string) {
    if (!shots.includes(image) || !['before', 'after'].includes(phase))
      throw new StoreNotFound();
    const parent = phase === 'before' ? join(directory, 'before') : directory;
    if ((await realpath(parent)) !== parent) throw new StoreNotFound();
    const handle = await open(
      join(parent, image),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const stat = await handle.stat();
      if (
        !stat.isFile() ||
        stat.nlink !== 1 ||
        stat.size < 8 ||
        stat.size > 10_000_000
      )
        throw new StoreNotFound();
      const signature = Buffer.alloc(8);
      await handle.read(signature, 0, 8, 0);
      if (signature.toString('hex') !== '89504e470d0a1a0a')
        throw new StoreNotFound();
      return handle;
    } catch (err) {
      await handle.close();
      throw err;
    }
  }

  async function readRunFile(id: string, filename: string, tail = false) {
    let handle;
    try {
      handle = await open(
        join(await folder(id), filename),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      const stat = await handle.stat();
      if (
        !stat.isFile() ||
        stat.nlink !== 1 ||
        stat.size === 0 ||
        (!tail && stat.size > 128_000)
      )
        throw new StoreNotFound();
      const bytes = Buffer.alloc(128_001);
      const offset = tail ? Math.max(0, stat.size - 128_000) : 0;
      const { bytesRead } = await handle.read(
        bytes,
        0,
        tail ? 128_000 : bytes.length,
        offset,
      );
      if (bytesRead === 0 || bytesRead > 128_000) throw new StoreNotFound();
      const content = bytes.subarray(0, bytesRead).toString('utf8');
      return offset ? content.slice(content.indexOf('\n') + 1) : content;
    } catch {
      throw new StoreNotFound();
    } finally {
      await handle?.close();
    }
  }

  function priorChecks(id: string, step: string) {
    const last = store.timeouts
      .attempts(id, step)
      .filter((a) => a.end !== null)
      .at(-1);
    if (!last?.checks) return [];
    return (JSON.parse(last.checks) as CommandCheck[]).map(
      ({ label, status }) => ({ label, status }),
    );
  }
  async function timeoutDetails(id: string, step: string) {
    const tracked = store.timeouts.attempts(id, step);
    const log = await readRunFile(id, 'events.jsonl', true).catch(() => '');
    const legacy = previousAttempts(
      log
        .trim()
        .split('\n')
        .filter(Boolean)
        .flatMap((line) => {
          try {
            return [JSON.parse(line)];
          } catch {
            return [];
          }
        }),
      step,
    ).filter(
      (a) => !tracked.length || (a.end !== null && a.end < tracked[0]!.begin),
    );
    return describeTimeouts([...legacy, ...tracked]);
  }
  async function timeoutReport(id: string) {
    const state = view(id);
    if (expired(id)) return [];
    const steps = new Set(store.timeouts.steps(id));
    if (state.timedOut && state.stepId) steps.add(state.stepId);
    const output = [];
    for (const step of steps) {
      const attempts = await timeoutDetails(id, step);
      if (!attempts.length) continue;
      const peers = await Promise.all(
        store.timeouts
          .peers(step)
          .filter((p) => p !== id && !expired(p))
          .map(async (run) => ({
            run,
            attempts: await timeoutDetails(run, step),
          })),
      );
      output.push({
        step,
        attempts,
        peers: peers
          .filter((p) => p.attempts.length)
          .map((p) => ({
            run: p.run,
            overlap: p.attempts.some((a) =>
              attempts.some((b) => a.begin < b.end && b.begin < a.end),
            ),
          })),
      });
    }
    return output;
  }
  function run(...args: Parameters<typeof executeRun>) {
    const { view } = args[0];
    return callContext.run(
      {
        isolatedGit: view.summary.isolatedGit,
        npmAttempts: new Set<string>(),
        useAstraCli: needsAstra(args[1], view.summary.modelSettings),
        get settings() {
          const step = args[1].steps.find((s) => s.id === view.stepId);
          return (
            (step?.kind === 'task' && step.modelSettings) ||
            view.summary.modelSettings
          );
        },
        check: (value) => {
          const attempt = args[0].attempt;
          if (!attempt) return;
          const checks = attempt.checks.filter((c) => c.key !== value.key);
          checks.push(value);
          attempt.checks = checks.slice(-64);
          try {
            store.timeouts.save(attempt.id, attempt.checks);
          } catch {
            args[0].storageFailed = true;
          }
        },
        record: (model, effort, usage) =>
          store.recordModel(
            view.summary.id,
            view.stepId ?? '작업',
            model,
            effort,
            usage,
          ),
      },
      () => executeRun(...args),
    );
  }
  async function executeRun(
    execution: Execution,
    definition: ReturnType<StudioStore['workflow']>['definition'],
    resume?: {
      stepId: string;
      documents: Map<string, Document>;
      fresh?: boolean;
      answerContext?: string;
      questionCount?: number;
      retryCheckpoint?: RetryCheckpoint;
      restore?: { checkpoint: PausedReview; ready: () => void };
    },
  ) {
    const { controller, view: state } = execution;
    const signal = controller.signal;
    const id = state.summary.id;
    let imageFolder: string | undefined;
    let log;
    let retryableTask = false;
    function closeAttempt(outcome: string) {
      if (execution.attempt)
        store.timeouts.finish(execution.attempt.id, outcome);
      execution.attempt = undefined;
    }
    let partialTree: Awaited<ReturnType<typeof worktrees.open>> | undefined;
    async function writeWithEvidenceRecovery(
      tree: Awaited<ReturnType<typeof worktrees.open>>,
      target: GitTarget,
      base: string | undefined,
      prompt: string,
      observe: Parameters<DocumentRunner['write']>[2],
      images: string[],
      documentOnly: boolean,
    ) {
      const before = store.worktree(tree.task)?.dirtyHash;
      try {
        return await runner.write(
          prompt,
          signal,
          observe,
          undefined,
          documentOnly,
          images,
          tree.path,
          false,
        );
      } catch (error) {
        if (
          !(error instanceof RunnerError && error.reason === 'timeout') ||
          signal.aborted
        )
          throw error;
        await worktrees.rememberChanges(tree);
        partialTree = undefined;
        const dirty = store.worktree(tree.task)?.dirtyHash;
        if (!dirty || dirty === before) throw error;
        const review = await runner.write(
          JSON.stringify({
            ...JSON.parse(prompt),
            evidenceRecovery:
              '작성 도중 시간 초과로 결과 문서가 누락됐다. 같은 작업본의 현재 diff와 이번 시도의 검사 기록을 읽어 원래 지침의 구현과 검증이 실제로 끝났는지 확인한다. 새 작업이나 재검사는 수행하지 않는다. 완료한 근거가 있으면 첫 줄에 정확히 기록 회수, 다음 줄부터 변경·검사 결과와 근거 파일 경로를 쓴다. 빠진 작업이나 근거가 있으면 첫 줄에 회수 보류를 쓴다.',
          }),
          signal,
          observe,
          undefined,
          true,
          images,
          tree.path,
          true,
        );
        signal.throwIfAborted();
        await worktrees.open(tree.task, target, base);
        if (
          review.kind !== 'document' ||
          !/^기록 회수\r?\n\s*\S/.test(review.text.trim())
        )
          throw error;
        return review;
      }
    }
    let answer = '',
      question = 0;
    const produced = resume?.documents ?? new Map<string, Document>();
    try {
      const material = store.run(id).material;
      const sessionLoop = definition.steps.some(
        (step) => step.kind === 'review' && step.startNextSession,
      );
      const mission = sessionLoop ? store.sessionMission(id) : '';
      const parent = state.summary.master;
      const masterPlan = parent && store.masterPlan(parent.planId);
      const masterContext =
        masterPlan && parent
          ? {
              masterTask: {
                ...parent,
                goal: masterPlan.goal,
                ...masterPlan.tasks.find((t) => t.id === parent.taskId),
              },
            }
          : {};
      const snapshot = state.summary.snapshotId
        ? store.requestSnapshot(state.summary.snapshotId)
        : undefined;
      const target = state.summary.requestFiles?.gitTarget;
      const isolated =
        state.summary.isolatedGit && state.summary.developmentTaskId && target;
      const workspace = snapshot?.workspace ?? target?.path;
      const references = snapshot?.refs.map(({ name, text }) =>
        text === undefined ? { name, kind: 'image' } : { name, text },
      );
      const images: string[] = [];
      for (const item of snapshot?.refs ?? []) {
        if (!item.image) continue;
        imageFolder ??= await mkdtemp(join(tmpdir(), 'workplot-references-'));
        const filename = join(imageFolder, images.length + extname(item.name));
        await writeFile(filename, Buffer.from(item.image, 'base64'), {
          mode: 0o600,
        });
        images.push(filename);
      }
      const taskRequest = state.summary.taskRequest;
      const roundContext = sessionRequestContext(store.pendingRequests(id));
      const requestContext = taskRequest
        ? {
            taskRequest,
            requestPolicy:
              '이번 작업 요청은 사용자가 지정한 과제다. 현재 단계의 역할과 승인 절차를 지키면서 이 과제를 수행한다. 후속 세션은 인계문을 참고해 같은 과제의 남은 수정이나 검증을 진행한다. 이미 충족했다면 완료 근거를 기록하고 종료를 권한다. 별도 과제를 고르지 않는다.',
          }
        : {};
      const recentSessions: {
        runId: string;
        results: Record<string, string>;
      }[] = [];
      const approved: ApprovedRecommendation[] = [];
      let priorId = state.summary.previousSessionId;
      const chainSteps = orderedSteps(definition);
      const recommendationIndex = chainSteps.findIndex(
        (s, i) =>
          s.kind === 'task' &&
          chainSteps[i + 1]?.kind === 'review' &&
          /추천 과제/.test(chainSteps[i + 1]!.title),
      );
      const recommendationStep = chainSteps[recommendationIndex];
      while (priorId && recentSessions.length < 5) {
        const prior = store.run(priorId);
        if (
          prior.summary.workflowId !== state.summary.workflowId ||
          prior.summary.workflowVersion !== state.summary.workflowVersion ||
          prior.summary.status !== 'completed'
        )
          break;
        const results: Record<string, string> = {};
        for (const file of new Set([
          recommendationStep && recommendationStep.id + '.md',
          'session-review.md',
          'verified-commit.md',
          'change-evidence.md',
          prior.results.at(-1),
        ])) {
          if (!file || !prior.results.includes(file) || expired(priorId))
            continue;
          const body = await artifact(priorId, file);
          if (
            hash(body) !== prior.completedHashes?.[prior.results.indexOf(file)]
          )
            continue;
          results[file] = body.slice(0, 950);
          if (recommendationStep && file === recommendationStep.id + '.md') {
            const title = recommendationTitle(body);
            if (title)
              approved.push({
                runId: priorId,
                title,
                document:
                  body.length <= 6000
                    ? body
                    : body.slice(0, 3000) + '\n…\n' + body.slice(-3000),
              });
          }
        }
        recentSessions.push({ runId: priorId, results });
        priorId = prior.summary.previousSessionId;
      }
      const recovery = verificationRecovery(recentSessions[0]);
      const missionContext = mission
        ? {
            originalMission: mission,
            sessionHandoff: state.summary.previousSessionId
              ? material?.source
              : undefined,
            missionPolicy:
              '인계문에는 달성한 결과와 근거, 시도한 접근과 확인한 실패 이유, 남은 범위와 다음 시작 지점을 기록한다. 확인하지 못한 원인은 미확인으로 둔다. 첫 세션의 originalMission이 전체 범위이고, 인계문은 이번 세션에서 먼저 수행할 과제다. 계획과 리뷰에서 이번 과제의 결과와 전체 미션의 남은 범위를 구분한다. 인계문을 작성할 때는 미검증 영역에서 원래 미션에 맞는 다음 과제를 고른다. 전체 미션 달성 여부는 확인한 근거로만 판단한다.',
          }
        : {};
      const append = resume && !resume.fresh;
      const directory = await folder(id, !append);
      const recoveryProbe =
        !append &&
        recovery &&
        definition.steps.some(
          (step) => step.kind === 'task' && step.tool === 'workplot-ui',
        )
          ? await probeRecovery(directory, recovery.originalEvidence, signal)
          : undefined;
      if (recoveryProbe) {
        images.push(
          ...recoveryProbe.captures.map((name) => join(directory, name)),
        );
        await writeFile(
          join(directory, 'verification-recovery.json'),
          JSON.stringify({ sourceRun: recovery?.sourceRun, ...recoveryProbe }),
          { mode: 0o600 },
        );
      }
      log = await open(
        join(directory, 'events.jsonl'),
        append
          ? constants.O_WRONLY |
              constants.O_APPEND |
              constants.O_NOFOLLOW |
              constants.O_NONBLOCK
          : 'ax',
        0o600,
      );
      const stat = await log.stat();
      if (!stat.isFile() || stat.nlink !== 1) throw new RunnerError('output');
      execution.logDescriptor = log.fd;
      if (resume?.fresh) {
        for (const { file, text } of produced.values()) {
          signal.throwIfAborted();
          await writeFile(join(directory, file), text, {
            flag: 'wx',
            mode: 0o600,
          });
          state.results = [...state.results, file];
        }
      }
      const restore = resume?.restore;
      if (restore) {
        const steps = orderedSteps(definition);
        const index = steps.findIndex(
          (s) => s.id === resume.stepId && s.kind === 'review',
        );
        const sources = steps.slice(0, index).filter((s) => s.kind === 'task');
        if (
          index < 0 ||
          sources.length !== state.results.length ||
          sources.length !== restore.checkpoint.documentHashes.length
        )
          throw new RunnerError('review_changed');
        for (const [i, source] of sources.entries()) {
          const file = source.id + '.md';
          if (state.results[i] !== file)
            throw new RunnerError('review_changed');
          const text = await artifact(id, file).catch(() => {
            throw new RunnerError('review_changed');
          });
          if (hash(text) !== restore.checkpoint.documentHashes[i])
            throw new RunnerError('review_changed');
          produced.set(source.id, { file, text });
        }
      } else if (resume) persist(execution, 'queued');
      let previous = [...produced.values()].at(-1);
      async function wait(
        kind: Gate['kind'],
        text: string,
        nextSession = false,
        form?: Gate['form'],
      ) {
        signal.throwIfAborted();
        const recovering =
          execution.restored && restore?.checkpoint.stepId === state.stepId;
        const parentId = state.summary.previousSessionId;
        let repeatsSession: string | undefined;
        if (nextSession && parentId) {
          const work = definition.steps.filter(
            (s) => s.kind === 'task' && s.tool === 'workplot-ui',
          );
          const parent = store.run(parentId);
          if (work.length && parent.summary.nextSessionId === id) {
            const comparisons = await Promise.all(
              work.map(async (s) => {
                const doc = produced.get(s.id);
                if (!doc || !parent.results.includes(doc.file)) return false;
                return repeatsUnchangedChecks(
                  doc.text,
                  await artifact(parentId, doc.file),
                );
              }),
            );
            if (comparisons.every(Boolean)) repeatsSession = parentId;
          }
        }
        signal.throwIfAborted();
        state.gate = {
          id: recovering ? restore!.checkpoint.gateId : randomUUID(),
          kind,
          text,
          ...(form && { form }),
          repeatsSession,
          ...(nextSession && { startNextSession: true as const }),
        };
        if (kind === 'review')
          execution.review = {
            gateId: state.gate.id,
            stepId: state.stepId!,
            documentHashes: [...produced.values()].map((doc) => hash(doc.text)),
          };
        if (!recovering) persist(execution, 'waiting');
        const decision = await new Promise<RunDecision | undefined>(
          (resolve) => {
            execution.decide = resolve;
            if (recovering) restore!.ready();
          },
        );
        state.gate = null;
        execution.review = undefined;
        signal.throwIfAborted();
        return decision;
      }
      const steps = orderedSteps(definition);
      const hasUiTask = steps.some(
        (step) => step.kind === 'task' && step.tool === 'workplot-ui',
      );
      const plan = workflowPlan(definition);
      const startIndex = resume
        ? steps.findIndex((step) => step.id === resume.stepId)
        : 0;
      let startSuccessor = false;
      for (let index = startIndex; index < steps.length; index++) {
        const step = steps[index]!;
        signal.throwIfAborted();
        state.stepId = step.id;
        if (step.kind === 'review') {
          if (previous && previous.text !== (await artifact(id, previous.file)))
            throw new RunnerError('output');
          const next = steps[index + 1];
          const detail =
            next?.kind === 'task'
              ? '\n다음 작업: ' + next.title + '\n' + next.instructions
              : '';
          if (
            step.startNextSession &&
            (!previous || previous.text.trim().length > 8000)
          )
            throw new RunnerError('output');
          const decision = await wait(
            'review',
            step.title + detail,
            step.startNextSession,
          );
          if (
            decision?.decision !== 'accept' &&
            !(step.startNextSession && decision?.decision === 'finish')
          ) {
            state.note = '검토에서 거절하여 다음 단계는 실행하지 않았습니다.';
            persist(execution, 'stopped');
            return;
          }
          if (previous && decision.decision === 'accept' && decision.edit)
            previous.text = decision.edit.text;
          if (previous && previous.text !== (await artifact(id, previous.file)))
            throw new RunnerError('output');
          if (!step.startNextSession) logEvent(execution, 'running', true);
          startSuccessor =
            !!step.startNextSession && decision?.decision === 'accept';
          continue;
        }
        answer = resume?.stepId === step.id ? (resume.answerContext ?? '') : '';
        for (
          question =
            resume?.stepId === step.id ? (resume.questionCount ?? 0) : 0;
          ;
          question++
        ) {
          signal.throwIfAborted();
          const documents = [];
          for (const source of plan.steps[index]!.inputs) {
            const document = produced.get(source);
            if (
              !document ||
              document.text !== (await artifact(id, document.file))
            )
              throw new RunnerError('output');
            documents.push({
              stepId: source,
              filename: document.file,
              text: document.text,
            });
          }
          signal.throwIfAborted();
          persist(execution, 'running');
          retryableTask = true;
          execution.attempt = {
            id: store.timeouts.start(
              id,
              step.id,
              [...executions.values()].filter(
                (e) => e.view.summary.status === 'running',
              ).length,
            ),
            checks: [],
          };
          const boundSkill = step.codexSkill;
          if (
            boundSkill?.folderKey &&
            boundSkill.folderKey !== definition.projectFolder?.folderKey
          )
            throw new RunnerError('task_skill');
          const skill =
            boundSkill &&
            (await (
              boundSkill.folderKey
                ? Promise.resolve().then(() =>
                    boundProjectSkill(
                      skillFolder(store.bindings(), definition.projectFolder!),
                      boundSkill,
                    ),
                  )
                : readDesignSkill(boundSkill.id)
            ).catch(() => {
              throw new RunnerError('task_skill');
            }));
          if (
            boundSkill &&
            (!skill ||
              skill.digest !== boundSkill.digest ||
              skill.title !== boundSkill.title)
          )
            throw new RunnerError('task_skill');
          signal.throwIfAborted();
          const evidence = steps
            .slice(0, index)
            .filter((s) => s.kind === 'task' && s.tool === 'workplot-ui')
            .map((s) => produced.get(s.id))
            .at(-1);
          const preceding = steps[index - 1];
          const approval =
            preceding?.kind === 'review' && previous
              ? {
                  reviewStepId: preceding.id,
                  decision: 'accept',
                  document: previous.file,
                  sha256: hash(previous.text),
                }
              : undefined;
          const tree = isolated
            ? await worktrees.open(
                state.summary.developmentTaskId!,
                isolated,
                state.summary.sessionGit?.base,
              )
            : undefined;
          const checkedRepair =
            tree &&
            step.tool === 'verified-commit' &&
            resume?.retryCheckpoint &&
            resume.stepId === step.id
              ? await verifiedRepair(
                  id,
                  resume.retryCheckpoint.failureId,
                  step.id,
                  tree.task,
                  tree.head,
                )
              : undefined;
          const hostQa =
            tree && resume?.retryCheckpoint && resume.stepId === step.id
              ? await hostRetryEvidence(
                  id,
                  resume.retryCheckpoint.failureId,
                  tree.task,
                )
              : undefined;
          const repairIncident =
            step.tool === 'verified-commit' && step.id === 'verify-repair'
              ? store.recoveryReport(id)
              : undefined;
          const sourceRun =
            repairIncident?.repair === id
              ? store.run(repairIncident.source)
              : undefined;
          if (
            sourceRun &&
            (sourceRun.summary.status !== 'failed' ||
              !sourceRun.retry ||
              store.repairForFailure(
                sourceRun.summary.id,
                sourceRun.retry.failureId,
                sourceRun.retry.stepId,
              ) !== id)
          )
            throw new AttachmentError(
              '원본 실패 상태가 바뀌어 이전 복구 작업을 중단했습니다.',
            );
          let timeoutReview = false;
          if (
            tree &&
            sourceRun?.retry?.timedOut &&
            sourceRun.summary.developmentTaskId === tree.task
          ) {
            const originalSteps = orderedSteps(
              store.executionDefinition(
                sourceRun.summary.workflowId,
                sourceRun.summary.workflowVersion,
              ),
            );
            const index = originalSteps.findIndex(
              (s) => s.id === sourceRun.retry!.stepId,
            );
            timeoutReview =
              index >= 0 &&
              writableStep(originalSteps[index]!, originalSteps) &&
              originalSteps
                .slice(index + 1)
                .some((s) => s.kind === 'task' && s.tool === 'verified-commit');
          }
          const previousChecks =
            resume?.retryCheckpoint && resume.stepId === step.id
              ? priorChecks(id, step.id)
              : [];
          const retryContext =
            resume?.retryCheckpoint && resume.stepId === step.id
              ? {
                  retryHandoff: {
                    runId: id,
                    workflowId: state.summary.workflowId,
                    workflowVersion: state.summary.workflowVersion,
                    resumeStepId: step.id,
                    failureId: resume.retryCheckpoint.failureId,
                    previousFailure: resume.retryCheckpoint.failureNote ?? null,
                    recoveryReport: store.recoveryReport(id),
                    ...(resume.retryCheckpoint.timedOut && {
                      repairEvidence: await retryRepairReport(
                        id,
                        resume.retryCheckpoint,
                        state.summary.developmentTaskId,
                      ),
                    }),
                    ...(previousChecks.length > 0 && {
                      previousChecks,
                      checkPolicy:
                        '직전 검사 기록은 재개 위치를 찾는 단서다. 작업 트리와 검사 대상이 같고 검증 결과가 남아 있을 때만 재사용한다. 중단된 검사와 변경 뒤 필요한 검사를 수행한다.',
                    }),
                    ...(tree && {
                      instructions: hostQa
                        ? '현재 diff와 호스트 QA 실측을 대조해 구현·검증 결과를 기록한다. 일치하면 기존 변경을 유지하고 이미 끝난 검사를 반복하지 않는다. 검증하지 않은 항목을 구분한다.'
                        : '실패 직전의 미커밋 변경과 검증 로그를 먼저 확인하고 남은 작업만 수행한다. 브라우저 권한이나 네이티브 빌드 환경 차단은 원인을 기록하고 동일한 명령을 반복하지 않는다.',
                    }),
                    ...(hostQa && { hostQa }),
                    verifiedResults: [
                      ...(resume.documents?.values() ?? []),
                    ].map((doc) => ({
                      file: doc.file,
                      sha256: hash(doc.text),
                    })),
                  },
                }
              : {};
          const gitWrite = tree && writableStep(step, steps);
          if (gitWrite) {
            try {
              await access(tree.path, constants.W_OK);
            } catch (error) {
              if (
                ['EACCES', 'EPERM', 'EROFS'].includes(
                  (error as NodeJS.ErrnoException).code ?? '',
                )
              )
                throw new RunnerError('workspace_blocked');
              throw error;
            }
          }
          if (target && !tree)
            throw new AttachmentError(
              '이 실행은 원본 폴더를 직접 사용한 이전 버전입니다. 기존 결과와 원본 변경을 확인한 뒤 독립 개발 작업을 새로 시작하세요.',
            );
          const observer = () => {
            let callId: number | undefined;
            const observe: Parameters<DocumentRunner['write']>[2] = ({
              pid,
              sessionId,
            }) => {
              if (pid) execution.process = { ownerId, pid };
              if (sessionId) execution.sessionId = sessionId;
              try {
                if (state.summary.developmentTaskId) {
                  if (pid) callId = store.startCall(id, step.id, pid);
                  if (sessionId && callId)
                    store.identifyCall(callId, sessionId);
                }
                persist(execution, 'running');
              } catch {
                execution.storageFailed = true;
                controller.abort();
              }
            };
            return observe;
          };
          const runner = providers.forStep(step);
          const observe = observer();
          const source =
            evidence?.text ?? material?.source ?? definition.input ?? '';
          const field = step.questionSet?.[question];
          if (field && step.questionSet) {
            let text = field.prompt;
            if (field.adaptive) {
              const phrasing = await runner.write(
                JSON.stringify({
                  instructions:
                    '질문 세트의 이번 문항을 앞선 실제 답에 맞춰 한국어 질문 한 개로 구체화한다. 답을 대신 작성하거나 다른 질문을 덧붙이지 않는다. 첫 문항에 이전 회차 인계가 있으면 첫 보완 과제를 질문한다. 결과는 질문 문장만 document로 돌려준다.',
                  field,
                  answers: answer,
                  material: source,
                  inputDocuments: documents,
                }),
                signal,
                observe,
                undefined,
                true,
              );
              if (!phrasing.text.trim()) throw new RunnerError('output');
              text = phrasing.text.trim();
            }
            closeAttempt('question');
            const response = await wait('question', text, false, {
              index: question,
              total: step.questionSet.length,
              field,
            });
            if (response?.decision !== 'answer')
              throw new RunnerError('output');
            answer +=
              JSON.stringify({ question: text, answer: response.answer }) +
              '\n';
            continue;
          }
          let taskSelection;
          if (
            !workspace &&
            !taskRequest &&
            index === 0 &&
            !state.summary.previousSessionId &&
            source.trim() === definition.input?.trim() &&
            source.startsWith(discoveryBrief + '\n') &&
            hasUiTask
          ) {
            const recent = [];
            for (const row of store.listRuns()) {
              if (
                row.id === id ||
                row.workflowId !== state.summary.workflowId ||
                expired(row.id)
              )
                continue;
              const names = store.run(row.id).results;
              const name = [
                'session-review.md',
                'change-evidence.md',
                'session-plan.md',
              ].find((file) => names.includes(file));
              if (!name) continue;
              recent.push({
                run: row.id,
                result: (await artifact(row.id, name)).slice(0, 1400),
              });
              if (recent.length === 5) break;
            }
            taskSelection = await selectUiTask(
              directory,
              source,
              recent,
              signal,
              observe,
            );
          }
          const prompt = JSON.stringify({
            ...masterContext,
            ...retryContext,
            approval,
            ...requestContext,
            ...roundContext,
            ...(references?.length && { readOnlyReferences: references }),
            task: step.title,
            workflow: plan,
            ...missionContext,
            ...(recovery && {
              verificationRecovery: { ...recovery, hostProbe: recoveryProbe },
            }),
            ...(recentSessions.length && {
              recentSessions,
              priorApprovedRecommendations: approved.map((item) => item.title),
              continuityPolicy:
                '서버의 최근 회차 기록을 사용해 이미 시도한 행동과 새 과제를 구분한다. 기록 위치를 사용자에게 다시 묻지 않는다. 이미 승인한 실험을 반복 제안하지 않는다. 기존 관찰의 남은 범위에서 구체적으로 다른 행동과 산출물을 정한다.',
              ...(step.id === recommendationStep?.id && {
                recommendationFormat:
                  '추천을 한 줄에 추천 과제 · 제목 형식으로 표시한다. 같은 과제를 다른 제목으로 바꾸지 않는다.',
              }),
            }),
            currentStepId: step.id,
            instructions: timeoutReview
              ? '원본 작성 단계가 시간 초과됐다. 현재 작업 폴더의 diff와 보존된 검사 기록을 확인해 같은 단계부터 안전하게 재개할 수 있는지 판정한다. 재개할 근거가 있으면 첫 줄에 정확히 원본 재시도 가능, 없으면 복구 보류라고 쓴다. 확인한 파일·검사 경로와 남은 작업을 구체적으로 남긴다. 이 판정은 재시도만 허용한다. 제품 변경 검증과 커밋은 원본의 후속 노드가 수행한다.'
              : step.instructions,
            documentFormat:
              'Markdown 문서는 주제가 바뀔 때 빈 줄로 문단을 나눈다. 연속된 검사 결과나 단계는 항목마다 한 줄의 목록으로 쓴다. 전후 비교는 소제목으로 구분한다. 사용자가 지정한 출력 형식, 인용 원문, 표, 코드와 diff의 줄바꿈은 보존한다.',
            ...(skill && {
              taskSkill: {
                name: skill.title,
                instructions: skill.instructions,
              },
              skillUse:
                '현재 단계에서 이 스킬의 지침을 문서 작성에 적용하세요. 작업의 허용된 도구와 권한은 그대로입니다.',
            }),
            skill:
              step.skill === 'source-check'
                ? '제공된 자료의 사실을 보존하고, 필수 정보가 빠지거나 충돌하면 질문하세요.'
                : '',
            source,
            ...(taskSelection && {
              taskSelection,
              selectionPolicy:
                '이번 실행에서 직접 캡처한 화면의 finding과 최근 회차 대조를 계획의 근거로 삼으세요. 선택한 과제, 위치, 이유와 확인 기준을 전달하세요. file이 none이면 발견 근거 부족을 그대로 보고하세요.',
            }),
            ...((material || evidence) && {
              sourcePolicy: evidence
                ? '이번 실행의 실제 작업 기록과 inputDocuments가 판정 근거다. 계획과 예상을 관찰 결과로 취급하지 않는다.'
                : step.tool === 'market-calendar'
                  ? '여행 조건은 source, 운영일은 이번 공식 달력 조회 결과에서 확인하세요.'
                  : '이번 실행의 사실은 source에서만 가져오세요. 작업 지침에 든 이전 사례나 예시의 상호·주소·영업시간은 재사용하지 마세요.',
            }),
            ...(step.inputFrom === undefined
              ? { priorDocument: documents[0]?.text ?? '' }
              : { inputDocuments: documents }),
            answer,
            ...(workspace && { workFolder: tree?.path ?? workspace }),
            response: evidence
              ? '이번 실행의 실제 구현·검증 기록을 사용해 현재 단계의 문서를 완성한다. 미확인 항목은 미검증으로 표시하고 사용자에게 검증 결과를 요구하지 않는다. 브라우저 실측 행이 있으면 이전 문서의 미실행·0/6 표기를 폐기한다. 통과한 시나리오를 다음 과제로 다시 제안하지 않는다. 미달이면 재현된 너비·파일·관찰값에 맞는 수정 한 가지를 제안한다. 현재 검사가 모두 통과해도 전체 미션에 남은 범위가 있으면 다음 탐색 대상을 제안한다. 전체 합격 기준이 근거로 확인될 때 종료를 권한다.'
              : step.tool === 'market-calendar'
                ? '이번 단계는 read_market_calendar MCP 도구를 실제로 호출해 대상 월의 운영일을 확인하세요. 달력 응답만 운영일의 근거로 사용하고, 대상 날짜·출처·조회 시각과 개별 점포 예외를 Markdown으로 작성하세요. 실패하면 운영일 미확인으로 표시하세요.'
                : '업무 목표와 완료 기준을 참고해 현재 단계만 수행하세요. 전달받은 문서는 입력 자료입니다. 파일·명령·웹 도구를 사용하지 마세요. Markdown 본문은 kind document, 꼭 필요한 확인 질문만 kind question으로 반환하세요.',
          });
          partialTree = gitWrite ? tree : undefined;
          const calendar =
            step.tool === 'market-calendar' ? step.tool : undefined;
          const localFolder =
            step.improvementRoutes || step.tool === 'workplot-ui' || !hasUiTask
              ? workspace
              : undefined;
          const workFolder =
            !step.improvementRoutes && calendar
              ? undefined
              : (tree?.path ??
                (localFolder ? await checkWorkspace(localFolder) : undefined));
          const readOnlyWorkspace = Boolean(tree && !gitWrite);
          let response = step.improvementRoutes
            ? await routeImprovements(
                step.improvementRoutes,
                prompt,
                signal,
                (input, branchSignal, phase) =>
                  runner.write(
                    input,
                    branchSignal,
                    observer(),
                    undefined,
                    true,
                    phase === 'review' ? images : undefined,
                    phase === 'review' ? workFolder : undefined,
                    true,
                  ),
              )
            : checkedRepair
              ? { kind: 'document' as const, text: checkedRepair }
              : step.tool === 'workplot-ui' && !workspace
                ? await runUiWork(
                    JSON.stringify({
                      ...missionContext,
                      ...(recovery && {
                        verificationRecovery: {
                          ...recovery,
                          hostProbe: recoveryProbe,
                        },
                      }),
                      ...masterContext,
                      ...retryContext,
                      approval,
                      ...requestContext,
                      ...roundContext,
                      ...(references?.length && {
                        readOnlyReferences: references,
                      }),
                      goal:
                        taskRequest ??
                        material?.source ??
                        definition.input ??
                        '',
                      ...(taskRequest && { source }),
                      instructions: step.instructions,
                      documents,
                    }),
                    signal,
                    observe,
                    {
                      directory,
                      referenceImages: images,
                      ...(parent && {
                        initialSources: evidence
                          ? await checkedSources(id, evidence.file.slice(0, -3))
                          : store.masterSources(parent.runId),
                      }),
                      discoveryMission:
                        !roundContext.roundRequests?.length &&
                        !taskRequest &&
                        state.summary.previousSessionId &&
                        material?.source.startsWith(discoveryBrief + '\n')
                          ? [mission, material.source].join('\n\n')
                          : undefined,
                      stepId: step.id,
                      guardHandoff: sessionLoop,
                      baseline: state.summary.previousSessionId
                        ? (
                            await uiHandoff(
                              state.summary.previousSessionId,
                              step.id,
                            )
                          )?.baseline
                        : undefined,
                    },
                  )
                : tree &&
                    gitWrite &&
                    isolated &&
                    steps
                      .slice(index + 1)
                      .some(
                        (s) =>
                          s.kind === 'task' && s.tool === 'verified-commit',
                      )
                  ? await writeWithEvidenceRecovery(
                      tree,
                      isolated,
                      state.summary.sessionGit?.base,
                      prompt,
                      observe,
                      images,
                      !!evidence,
                    )
                  : await runner.write(
                      prompt,
                      signal,
                      observe,
                      calendar,
                      !!evidence,
                      images,
                      workFolder,
                      readOnlyWorkspace,
                    );
          if (
            step.id === recommendationStep?.id &&
            approved.length &&
            response.kind === 'document'
          ) {
            for (let attempt = 0; ; attempt++) {
              const overlap = await reviewRecommendation(
                runner,
                approved,
                response.text,
                signal,
                observe,
              );
              if (!overlap) break;
              if (attempt >= 2) throw new RunnerError('output');
              response = await runner.write(
                JSON.stringify({
                  ...JSON.parse(prompt),
                  rejectedDraft: response.text,
                  correction: overlap,
                  instructions:
                    step.instructions +
                    ' 이전 추천과 다른 사용자 결과 또는 산출물을 제공하는 후보를 선택하고, 기존 과제와의 실질적 차이를 설명한다.',
                }),
                signal,
                observe,
                undefined,
                true,
              );
              if (response.kind !== 'document') throw new RunnerError('output');
            }
          }
          signal.throwIfAborted();
          if (response.kind === 'question') {
            if (partialTree) await worktrees.rememberChanges(partialTree);
            partialTree = undefined;
            if (evidence || step.questionSet || question >= 2)
              throw new RunnerError('output');
            retryableTask = false;
            closeAttempt('question');
            const decision = await wait('question', response.text);
            if (decision?.decision !== 'answer')
              throw new RunnerError('output');
            answer +=
              JSON.stringify({
                question: response.text,
                answer: decision.answer,
              }) + '\n';
            continue;
          }
          if (!response.text.trim() || response.text.length > 32_000)
            throw new RunnerError('output');
          partialTree = undefined;
          let commitNote = '';
          if (step.tool === 'verified-commit') {
            if (timeoutReview && tree && isolated) {
              await worktrees.open(
                tree.task,
                isolated,
                state.summary.sessionGit?.base,
              );
              if (
                response.text.trim().split(/\r?\n/, 1)[0] !== '원본 재시도 가능'
              )
                throw new AttachmentError(
                  '원본 재시도 보류 · ' + response.text.trim().slice(0, 350),
                );
              commitNote = '작성 단계 복구 · 원본 재시도만 허용';
            } else if (checkedRepair && tree && isolated) {
              const confirmed = await worktrees.open(
                tree.task,
                isolated,
                state.summary.sessionGit?.base,
              );
              if (
                confirmed.head !== tree.head ||
                store.worktree(tree.task)?.dirtyHash
              )
                throw new StoreConflict();
              commitNote = '복구 실행에서 검증된 커밋 · ' + tree.head;
            } else if (!tree) commitNote = 'Git 작업 폴더 미지정 · 커밋 생략';
            else {
              const archived = [];
              for (const source of steps.slice(0, index)) {
                if (
                  source.kind === 'task' &&
                  source.tool === 'workplot-ui' &&
                  produced.has(source.id)
                ) {
                  const name = await worktrees.archiveInspectionRecord(
                    tree,
                    directory,
                    source.id,
                  );
                  if (name) archived.push(name);
                }
              }
              if (archived.length && !store.worktree(tree.task)?.dirtyHash)
                commitNote = '제품 변경 없음 · 커밋 생략';
              else if (
                response.text.trim().split(/\r?\n/, 1)[0] !== '검증 통과'
              ) {
                await worktrees.rememberChanges(tree);
                if (store.worktree(tree.task)?.dirtyHash)
                  throw new AttachmentError(
                    '검증을 통과하지 못해 변경이 작업 폴더에 남아 있습니다. 검증 결과를 확인하고 이 커밋 단계를 다시 실행하세요.',
                  );
                commitNote = '세션 검증 미충족 · 커밋 생략';
              } else {
                const sha = await worktrees.checkpoint(
                  tree,
                  id,
                  step.id,
                  signal,
                  (log) =>
                    writeFile(join(directory, step.id + '.log'), log, {
                      mode: 0o600,
                    }),
                );
                commitNote = sha
                  ? '작업 브랜치 커밋 · ' + sha
                  : '변경 없음 · 커밋 생략';
              }
              if (archived.length)
                commitNote +=
                  '\n점검 원문 보존 · ' +
                  archived.map((name) => 'worktree-records/' + name).join(', ');
            }
          } else if (gitWrite) {
            if (
              steps
                .slice(index + 1)
                .some((s) => s.kind === 'task' && s.tool === 'verified-commit')
            )
              await worktrees.rememberChanges(tree);
            else await worktrees.checkpoint(tree, id, step.id);
            signal.throwIfAborted();
          }
          if (parent && !tree && step.tool === 'workplot-ui') {
            const files = await readUiSources(
              join(directory, 'ui-' + step.id, 'src'),
            );
            store.recordUiDigest(id, step.id, hash(JSON.stringify(files)));
          }
          const file = step.id + '.md';
          const text =
            (commitNote ? commitNote + '\n\n' : '') + response.text + '\n';
          retryableTask = false;
          await writeFile(join(directory, file), text, {
            flag: 'wx',
            mode: 0o600,
          });
          state.results = [...state.results, file];
          if ((await artifact(id, file)) !== text)
            throw new RunnerError('output');
          previous = { file, text };
          produced.set(step.id, previous);
          closeAttempt('done');
          persist(execution, 'running');
          break;
        }
      }
      signal.throwIfAborted();
      if (!previous || (await artifact(id, previous.file)) !== previous.text)
        throw new RunnerError('output');
      signal.throwIfAborted();
      const finish = () =>
        persist(
          execution,
          'completed',
          undefined,
          [...produced.values()].map((doc) => hash(doc.text)),
        );
      if (startSuccessor) {
        const child = store.recordNextSession(
          id,
          execution.redirected && execution.delegatedBrief
            ? execution.delegatedBrief
            : execution.delegatedBrief
              ? execution.delegatedBrief +
                '\n\n' +
                previous.text
                  .trim()
                  .slice(0, 7800 - execution.delegatedBrief.length)
              : previous.text.trim(),
          finish,
          execution.redirected,
          'waiting',
          previous.text,
        );
        launch(child, definition);
      } else {
        finish();
        if (parent) gitIntegration.submit(parent.runId);
        if (
          parent &&
          !store.masterStopped(parent.runId) &&
          store.masterSources(parent.runId) &&
          store
            .masterRun(parent.runId)
            ?.children.every(
              (c) => store.run(c.runId).summary.status === 'completed',
            )
        )
          void integrate(parent.runId);
      }
    } catch (error) {
      if (execution.suspended) return;
      state.gate = null;
      if (partialTree)
        await worktrees.rememberChanges(partialTree).catch(() => {});
      const reason = error instanceof RunnerError ? error.reason : 'output';
      const status =
        reason === 'termination' || execution.storageFailed
          ? 'unknown'
          : signal.aborted
            ? 'stopped'
            : 'failed';
      state.note =
        status === 'stopped'
          ? '작업이 중단됐습니다.'
          : error instanceof RunnerError
            ? error.exitSignal
              ? `Codex 프로세스가 ${error.exitSignal} 신호로 종료됐습니다.`
              : error.deadline === 'idle'
                ? '4분 동안 Codex의 명령 성공 또는 파일 변경 완료 기록이 없어 개발 작업을 중단했습니다.'
                : error.deadline === 'maximum'
                  ? 'Codex 개발 작업이 한 호출의 최대 실행 시간인 8분에 도달했습니다.'
                  : (error.detail ?? failureText[reason])
            : error instanceof CommitCheckError
              ? error.summary
              : error instanceof AttachmentError
                ? error.message
                : null;
      if (execution.storageFailed)
        state.note = '실행 정보를 저장하지 못했습니다. 종료 상태를 확인하세요.';
      try {
        closeAttempt(reason === 'timeout' ? 'timeout' : status);
        const retry =
          status === 'failed' && retryableTask && state.stepId
            ? {
                failureId: randomUUID(),
                ...(state.note && { failureNote: state.note.slice(0, 400) }),
                ...(reason === 'workspace_blocked' && {
                  workspaceBlocked: true as const,
                }),
                ...(reason === 'timeout' && { timedOut: true as const }),
                ...(error instanceof RunnerError &&
                  error.quotaRetryAt && { quotaRetryAt: error.quotaRetryAt }),
                ...(answer && {
                  answerContext: answer,
                  questionCount: question,
                }),
                stepId: state.stepId,
                documentHashes: [...produced.values()].map((doc) =>
                  hash(doc.text),
                ),
              }
            : undefined;
        persist(execution, status, retry);
        if (retry) {
          state.failureId = retry.failureId;
          state.timedOut = retry.timedOut;
          state.workspaceBlocked = retry.workspaceBlocked;
          state.quotaRetryAt = retry.quotaRetryAt;
        }
      } catch {
        state.summary = { ...state.summary, status: 'unknown' };
        state.note = '저장소 오류로 종료 상태를 기록하지 못했습니다.';
      }
    } finally {
      execution.logDescriptor = undefined;
      await log?.close().catch(() => {});
      if (imageFolder) await rm(imageFolder, { recursive: true, force: true });
    }
  }

  function launch(
    summary: RunView['summary'],
    definition: ReturnType<StudioStore['workflow']>['definition'],
  ) {
    const execution = newExecution(summary);
    track(execution);
    execution.done = run(execution, definition);
    return execution.view;
  }

  return {
    async restoreReview() {
      const ids = store.pausedReviews();
      for (const id of ids) {
        const {
          summary,
          results,
          pausedReview: checkpoint,
          sessionId,
        } = store.run(id);
        if (!checkpoint) continue;
        const execution = newExecution(summary, results, checkpoint.stepId);
        execution.restored = true;
        execution.sessionId = sessionId;
        const definition = store.executionDefinition(
          summary.workflowId,
          summary.workflowVersion,
        );
        track(execution);
        let restored!: () => void;
        const ready = new Promise<void>((resolve) => {
          restored = resolve;
        });
        execution.done = run(execution, definition, {
          stepId: checkpoint.stepId,
          documents: new Map(),
          restore: { checkpoint, ready: restored },
        });
        await Promise.race([ready, execution.done]);
        if (summary.master && store.masterStopped(summary.master.runId))
          await this.stop(id);
      }
    },
    view,
    timeoutReport,
    async resultPromptOrigin(
      id: string,
      file: string,
    ): Promise<ResultPromptOrigin> {
      const current = store.run(id);
      const seen = new Set<string>();
      let record = current;
      let resultHash: string | undefined;
      for (;;) {
        const { summary, results, completedHashes } = record;
        const resultIndex = results.indexOf(file);
        if (
          seen.has(summary.id) ||
          summary.workflowId !== current.summary.workflowId ||
          summary.status !== 'completed' ||
          resultIndex < 0
        )
          throw new StoreNotFound();
        seen.add(summary.id);
        const digest = hash(await artifact(summary.id, file));
        if (
          (completedHashes && completedHashes[resultIndex] !== digest) ||
          (resultHash && resultHash !== digest)
        )
          throw new StoreConflict();
        resultHash = digest;

        const { workflowId, workflowVersion, origin } = summary;
        const { definition } = store.workflow(workflowId, workflowVersion);
        const linkedSteps = new Map<
          string,
          { callId: string; stepId: string }
        >();
        const execution = expandWorkflow(
          workflowId,
          definition,
          store.workflow,
          (runtimeId, callId, stepId) =>
            linkedSteps.set(runtimeId, { callId, stepId }),
        );
        const task = execution.steps.find((step) => step.id + '.md' === file);
        if (task?.kind !== 'task') throw new StoreNotFound();
        if (origin) {
          const steps = orderedSteps(execution);
          const index = steps.indexOf(task);
          const restart = steps.findIndex((step) => step.id === origin.stepId);
          if (index < 0 || restart < 0) throw new StoreNotFound();
          if (index < restart) {
            record = store.run(origin.runId);
            continue;
          }
        }

        const linked = linkedSteps.get(task.id);
        const call = definition.steps.find(
          (step) => step.id === linked?.callId,
        );
        const ref = call?.kind === 'task' ? call.workflowRef : undefined;
        if (linked && !ref) throw new StoreNotFound();
        return {
          runId: summary.id,
          ...(ref && { workflowId: ref.id }),
          version: ref?.version ?? workflowVersion,
          stepId: linked?.stepId ?? task.id,
          instructions: task.instructions,
        };
      }
    },
    async failureEvidence(id: string, step: string) {
      const state = store.run(id);
      const log =
        state.retry && state.retry.stepId === step
          ? await readRunFile(id, step + '.log', true).catch(() => '')
          : '';
      const last = state.results.at(-1);
      const text = last ? await artifact(id, last).catch(() => '') : '';
      const history = await timeoutReport(id);
      const checks = priorChecks(id, step);
      return [
        history.length
          ? '시간 초과 기록 ' + JSON.stringify(history).slice(0, 2000)
          : '',
        checks.length ? '직전 검사 ' + JSON.stringify(checks) : '',
        log.slice(-4200),
        text.slice(0, 1400),
      ]
        .filter(Boolean)
        .join('\n');
    },
    launchRepair(
      id: string,
      flow: string,
      source: ReturnType<StudioStore['run']>,
      text: string,
      model: string,
    ) {
      const s = source.summary;
      const isolated =
        s.isolatedGit &&
        !s.master &&
        s.developmentTaskId &&
        store.worktree(s.developmentTaskId)?.ready;
      const version = store.workflow(flow);
      const summary = store.recordRun(
        {
          workflowId: flow,
          workflowVersion: version.version,
          cliVersion: s.cliVersion,
          status: 'queued',
          sessionId: null,
          process: null,
          results: [],
          material: { name: '실패 복구 · ' + s.id.slice(0, 8), source: text },
          modelSettings: { model, effort: 'high' },
          ...(isolated && {
            isolatedGit: true,
            developmentTaskId: s.developmentTaskId,
            sessionGit: s.sessionGit,
            requestFiles: {
              workspace: s.requestFiles!.workspace,
              gitTarget: s.requestFiles!.gitTarget,
              references: [],
            },
          }),
        },
        id,
      );
      return launch(summary, version.definition);
    },
    slotSettings: () => ({
      limit: null,
      cores: availableParallelism(),
      availableGiB: Math.round((process.availableMemory() / 2 ** 30) * 10) / 10,
    }),
    hasRetrySlot,
    list: () =>
      store
        .listRuns((id) => executions.get(id)?.view.stepId)
        .map((row) => {
          const active = executions.get(row.id);
          return {
            ...row,
            occupiesSlot: !!active && occupied(active),
            activeStepId:
              active?.view.summary.id === row.id
                ? (active.view.stepId ?? undefined)
                : undefined,
            writeFolder: active?.writeScope?.path,
            ...(active?.view.summary.id === row.id &&
              active.view.gate && {
                gateKind: active.view.gate.kind,
                gateStartsNextSession: active.view.gate.startNextSession,
              }),
            status:
              active?.view.summary.id === row.id
                ? active.view.summary.status
                : terminal.has(row.status)
                  ? row.status
                  : ('unknown' as const),
          };
        }),
    artifact,
    async captureList(id: string, file: string) {
      const directory = await captureDirectory(id, file);
      if (!directory) return [];
      const images = [];
      for (const image of shots) {
        const phases = [];
        for (const phase of ['before', 'after']) {
          const handle = await captureFile(directory, phase, image).catch(
            () => null,
          );
          if (handle) {
            await handle.close();
            phases.push(phase);
          }
        }
        if (phases.length) images.push({ image, phases });
      }
      return images;
    },
    async capture(id: string, file: string, phase: string, image: string) {
      const directory = await captureDirectory(id, file);
      if (!directory) throw new StoreNotFound();
      const handle = await captureFile(directory, phase, image).catch(() => {
        throw new StoreNotFound();
      });
      try {
        return await handle.readFile();
      } finally {
        await handle.close();
      }
    },
    preserveQuotaReview(id: string, gateId: string) {
      const active = executions.get(id);
      if (
        active?.view.summary.id !== id ||
        active.review?.gateId !== gateId ||
        !active.decide
      )
        throw new StoreConflict();
      store.saveReview(id, active.review);
      active.restored = true;
    },
    async restartHandoff(id: string, configure: (childId: string) => void) {
      const parent = store.run(id);
      const { summary, results } = parent;
      store.allowUse(summary.workflowId);
      const definition = store.executionDefinition(
        summary.workflowId,
        summary.workflowVersion,
      );
      const gate = definition.steps.find(
        (s) => s.id === summary.lastReview?.stepId,
      );
      const file = results.at(-1);
      if (
        expired(id) ||
        summary.status !== 'completed' ||
        summary.nextSessionId ||
        summary.master ||
        summary.lastReview?.decision !== 'finish' ||
        gate?.kind !== 'review' ||
        !gate.startNextSession ||
        !file
      )
        throw new StoreConflict();
      const text = await artifact(id, file);
      if (
        hash(text) !== parent.completedHashes?.at(-1) ||
        !text.trim() ||
        text.trim().length > 8000
      )
        throw new StoreConflict();
      if (blocked(writeScope(summary), summary)) throw new RetrySlotBusy();
      const child = store.recordNextSession(
        id,
        text.trim(),
        configure,
        false,
        'completed',
      );
      return launch(child, definition);
    },
    async portCheck(id: string) {
      const failure = await portEvidence(id);
      return failure && portState(id, failure);
    },
    async retryPort(id: string, token: string) {
      const failure = await portEvidence(id);
      if (!failure) throw new StoreConflict();
      const current = portState(id, failure);
      if (current.status !== 'failed' || current.token !== token)
        throw new StoreConflict();
      checkingPorts.add(id);
      try {
        let reason = '워크플롯 호스트에서 QA 전용 포트를 열고 해제했습니다.',
          passed = false;
        try {
          const lease = await reserveQaPort();
          lease.release();
          passed = true;
        } catch (error) {
          reason =
            'QA 포트 재검사 실패 · ' +
            ((error as NodeJS.ErrnoException).code ?? '사용 가능한 포트 없음');
        }
        store.savePortResult(
          id,
          failure.evidence,
          randomUUID(),
          passed,
          reason,
        );
      } finally {
        checkingPorts.delete(id);
      }
      return portState(id, failure);
    },
    async reviewHistory(id: string, file: string) {
      await artifact(id, file);
      return {
        original: await readRunFile(id, file),
        edits: store.reviewEdits(id, file),
      };
    },
    async reviewedArtifact(id: string, gateId: string, file: string) {
      const active = executions.get(id);
      const text = await artifact(id, file);
      const index = active?.view.results.indexOf(file) ?? -1;
      if (
        active?.view.summary.id !== id ||
        active.review?.gateId !== gateId ||
        index < 0 ||
        hash(text) !== active.review.documentHashes[index]
      )
        throw new StoreConflict();
      return text;
    },
    async events(id: string) {
      view(id);
      const log = await readRunFile(id, 'events.jsonl', true);
      return runEventsSchema.parse(
        log
          .trimEnd()
          .split('\n')
          .filter(Boolean)
          .slice(-100)
          .map((line) => JSON.parse(line)),
      );
    },
    uiHandoff,
    uiOutcomes,
    async start(
      id: string,
      workflowId: string,
      version: number,
      material?: RunMaterial,
      taskRequest?: string,
      requestFiles?: RequestFiles,
      modelSettings?: RunView['summary']['modelSettings'],
      beforeRecord?: () => void,
    ) {
      function existing() {
        try {
          const found = view(id);
          if (
            found.summary.workflowId !== workflowId ||
            found.summary.workflowVersion !== version ||
            JSON.stringify(found.summary.modelSettings) !==
              JSON.stringify(modelSettings) ||
            found.summary.taskRequest !== taskRequest ||
            JSON.stringify(found.summary.requestFiles) !==
              JSON.stringify(requestFiles) ||
            JSON.stringify(store.run(id).material) !== JSON.stringify(material)
          )
            throw new StoreConflict();
          return found;
        } catch (error) {
          if (!(error instanceof StoreNotFound)) throw error;
        }
      }
      const existingRun = existing();
      if (existingRun) return existingRun;
      store.allowUse(workflowId);
      const isolatedId = requestFiles?.gitTarget ? id : undefined;
      const definition = store.executionDefinition(workflowId, version);
      if (
        !definition.steps.some((step) => step.kind === 'task') ||
        definition.steps.some(
          (step) => step.kind === 'task' && step.agent === 'unassigned',
        )
      )
        throw new RunnerError('output');
      const snapshot = requestFiles
        ? await snapshotFiles(requestFiles)
        : undefined;
      const target = requestFiles?.gitTarget;
      const handoff = requestFiles?.handoff;
      if (handoff) {
        if (
          !target ||
          !snapshot ||
          !definition.steps.some((s) => writableStep(s, definition.steps))
        )
          throw new AttachmentError(
            '수정 가능한 개발 흐름과 Git 작업 폴더가 필요합니다.',
          );
        const parent = store.run(handoff.runId);
        const index = parent.results.indexOf(handoff.file);
        if (
          parent.summary.status !== 'completed' ||
          index < 0 ||
          expired(handoff.runId)
        )
          throw new StoreConflict();
        const text = await artifact(handoff.runId, handoff.file);
        if (hash(text) !== parent.completedHashes?.[index])
          throw new StoreConflict();
        snapshot.refs.push({ name: handoff.file, text });
      }
      if (target && !snapshot?.workspace)
        throw new AttachmentError('등록한 대상 폴더를 확인하세요.');
      const cliVersion = await providers.ready(
        definition,
        modelSettings,
        !!snapshot?.workspace || !!snapshot?.refs.some((r) => r.image),
      );
      if (snapshot?.workspace) {
        if (target) {
          await verifyBinding(target, snapshot.workspace);
        } else if (await inspectGit(snapshot.workspace))
          throw new AttachmentError('Git 작업은 먼저 실행 대상을 확인하세요.');
      }
      const duplicate = existing();
      if (duplicate) return duplicate;
      const scope: WriteScope | undefined = target
        ? {
            path: target.root,
            repositoryId: target.repositoryId,
            taskId: isolatedId,
          }
        : snapshot?.workspace
          ? { path: snapshot.workspace }
          : undefined;
      if (blocked(scope)) throw new RetrySlotBusy();
      const record: RunInput = {
        developmentTaskId: isolatedId,
        isolatedGit: target ? true : undefined,
        requestFiles,
        snapshotId: snapshot ? id : undefined,
        workflowId,
        workflowVersion: version,
        material,
        taskRequest,
        modelSettings,
        cliVersion,
        status: 'queued',
        sessionId: null,
        process: null,
        results: [],
      };
      beforeRecord?.();
      const summary = snapshot
        ? store.recordWithSnapshot(record, id, snapshot)
        : store.recordRun(record, id);
      return launch(summary, definition);
    },
    async verifiedCapture(id: string, name: string) {
      if (!shots.includes(name)) throw new StoreNotFound();
      const report = store.integrationReport(id);
      if (!report?.verifiedStage || !report.directory)
        throw new StoreNotFound();
      const base = resolve(root, 'master-integrations');
      const directory = resolve(report.directory);
      if (
        !/^candidate-[a-zA-Z0-9]+$/.test(directory.slice(base.length + 1)) ||
        !directory.startsWith(base + '/')
      )
        throw new StoreNotFound();
      const stage = resolve(report.verifiedStage);
      if (
        ![join(directory, 'stage-1'), join(directory, 'stage-2')].includes(
          stage,
        )
      )
        throw new StoreNotFound();
      const file = join(stage, name);
      if ((await realpath(file).catch(() => null)) !== file)
        throw new StoreNotFound();
      const handle = await open(
        file,
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      try {
        return await handle.readFile();
      } finally {
        await handle.close();
      }
    },
    integrate,
    requestGitIntegration: gitIntegration.request,
    integrating: (id: string) =>
      integrating.has(id) || gitIntegration.pending(id),
    recoverIntegrations() {
      gitIntegration.recover();
      for (const id of store.unreportedUiMasters()) void integrate(id);
    },
    async startMaster(id: string, planId: string, target?: GitTarget) {
      const existing = () => {
        const row = store.masterRun(id);
        if (store.masterStopped(id)) throw new StoreConflict();
        if (
          row &&
          (row.planId !== planId ||
            JSON.stringify(
              store.run(row.children[0]!.runId).summary.requestFiles?.gitTarget,
            ) !== JSON.stringify(target))
        )
          throw new StoreConflict();
        return row;
      };
      const prior = existing();
      if (prior) return prior;
      const plan = store.masterPlan(planId);
      if (plan.tasks.length !== 2 || plan.tasks.some((t) => t.dependsOn.length))
        throw new RangeError('two_independent_tasks_required');
      const branches = plan.tasks.map((task) => {
        const wf = store.workflow(
          task.workflow.id,
          task.workflow.version,
        ).definition;
        const definition = store.executionDefinition(
          task.workflow.id,
          task.workflow.version,
        );
        store.allowUse(task.workflow.id);
        if (
          !definition.steps.some((s) => s.kind === 'task') ||
          definition.steps.some(
            (s) =>
              (s.kind === 'task' && s.agent === 'unassigned') ||
              (s.kind === 'review' && s.startNextSession),
          )
        )
          throw new RangeError('unsupported_child_workflow');
        const source = wf.input ?? '';
        if (missingInputFields(requiredInputFields(wf), source).length)
          throw new RangeError('missing_material');
        return {
          taskId: task.id,
          workflowId: task.workflow.id,
          version: task.workflow.version,
          definition,
        };
      });
      if (target) await verifyBinding(target, target.path);
      const baseline =
        !target &&
        branches.some((b) =>
          b.definition.steps.some(
            (s) => s.kind === 'task' && s.tool === 'workplot-ui',
          ),
        )
          ? await readUiSources()
          : undefined;
      const version = await Promise.all(
        branches.map((b) => providers.ready(b.definition, undefined, !!target)),
      );
      const duplicate = existing();
      if (duplicate) return duplicate;
      const scope = target
        ? { path: target.root, repositoryId: target.repositoryId, master: true }
        : undefined;
      if (blocked(scope)) throw new RetrySlotBusy();
      const master = store.recordMasterRun(
        id,
        planId,
        version,
        branches,
        baseline,
        target,
      );
      for (const [index, child] of master.children.entries())
        launch(store.run(child.runId).summary, branches[index]!.definition);
      return master;
    },
    async rerun(id: string, stepId: string, instructions: string) {
      const source = store.run(id);
      const { workflowId, workflowVersion } = source.summary;
      if (expired(id) || source.summary.status !== 'completed')
        throw new StoreConflict();
      const { definition } = store.workflow(workflowId, workflowVersion);
      const original = definition.steps.find((step) => step.id === stepId);
      if (
        original?.kind !== 'task' ||
        original.workflowRef ||
        original.instructions === instructions
      )
        throw new StoreConflict();
      original.instructions = instructions;
      const expanded = store.executionDefinition(workflowId, workflowVersion);
      const steps = orderedSteps(expanded);
      let index = steps.findIndex((step) => step.id === stepId);
      const target = steps[index];
      if (target?.kind !== 'task' || target.instructions === instructions)
        throw new StoreConflict();
      target.instructions = instructions;
      while (index > 0 && steps[index - 1]?.kind === 'review') index--;
      const documents = new Map<string, Document>();
      for (const step of steps.slice(0, index)) {
        if (step.kind !== 'task') continue;
        const file = step.id + '.md';
        if (source.results[documents.size] !== file) throw new StoreConflict();
        const text = await artifact(id, file);
        if (
          source.completedHashes &&
          source.completedHashes[documents.size] !== hash(text)
        )
          throw new StoreConflict();
        documents.set(step.id, { file, text });
      }
      const cliVersion = await providers.ready(
        expanded,
        source.summary.modelSettings,
      );
      if (blocked(writeScope(source.summary), source.summary))
        throw new RetrySlotBusy();
      const summary = store.recordRerun(
        {
          workflowId,
          workflowVersion: workflowVersion + 1,
          cliVersion,
          status: 'queued',
          sessionId: null,
          process: null,
          results: [],
          origin: { runId: id, stepId },
          material: source.material,
          taskRequest: source.summary.taskRequest,
          modelSettings: source.summary.modelSettings,
          isolatedGit: source.summary.isolatedGit,
          developmentTaskId: source.summary.developmentTaskId,
          sessionGit: source.summary.sessionGit,
          requestFiles: source.summary.requestFiles,
          snapshotId: source.summary.snapshotId,
        },
        workflowVersion,
        definition,
      );
      const startStep = steps[index]!.id;
      const execution = newExecution(summary, [], startStep);
      track(execution);
      execution.done = run(execution, expanded, {
        stepId: startStep,
        documents,
        fresh: true,
      });
      return execution.view;
    },
    async retry(id: string, failureId: string, authorized = () => true) {
      const record = store.run(id);
      const { retry, results, summary } = record;
      const eligible = () => {
        if (!hasRetrySlot(summary)) throw new RetrySlotBusy();
        return authorized() && store.run(id).retry?.failureId === failureId;
      };
      if (!retry || summary.status !== 'failed' || !eligible())
        throw new StoreConflict();
      const definition = store.executionDefinition(
        summary.workflowId,
        summary.workflowVersion,
      );
      const steps = orderedSteps(definition);
      const index = steps.findIndex(
        (s) => s.id === retry.stepId && s.kind === 'task',
      );
      const sources = steps.slice(0, index).filter((s) => s.kind === 'task');
      if (
        index < 0 ||
        sources.length !== results.length ||
        sources.length !== retry.documentHashes.length
      )
        throw new StoreConflict();
      const documents = new Map<string, Document>();
      for (const [i, source] of sources.entries()) {
        const file = source.id + '.md';
        if (results[i] !== file) throw new StoreConflict();
        const text = await artifact(id, file);
        if (hash(text) !== retry.documentHashes[i]) throw new StoreConflict();
        documents.set(source.id, { file, text });
      }
      const directory = await folder(id);
      try {
        await lstat(join(directory, retry.stepId + '.md'));
        throw new StoreConflict();
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      if (
        (await providers.ready(definition, summary.modelSettings)) !==
          summary.cliVersion ||
        !eligible()
      )
        throw new StoreConflict();
      const execution = newExecution(summary, results, retry.stepId);
      persist(execution, 'queued');
      track(execution);
      execution.done = run(execution, definition, {
        stepId: retry.stepId,
        documents,
        answerContext: retry.answerContext,
        questionCount: retry.questionCount,
        retryCheckpoint: retry,
      });
      return execution.view;
    },
    decide(
      id: string,
      decision: RunDecision,
      delegatedBrief?: string,
      redirect = false,
    ) {
      const active = executions.get(id);
      if (active?.view.summary.id !== id || active.controller.signal.aborted)
        throw new StoreConflict();
      if (
        active.lastGate?.gateId === decision.gateId &&
        JSON.stringify(active.lastGate) === JSON.stringify(decision)
      )
        return active.view;
      const gate = active.view.gate;
      if (
        !gate ||
        gate.id !== decision.gateId ||
        !active.decide ||
        (decision.decision === 'finish' && !gate.startNextSession) ||
        (gate.kind === 'question') !== (decision.decision === 'answer')
      )
        throw new StoreConflict();
      if (
        decision.decision === 'answer' &&
        gate.form?.field.kind === 'choice' &&
        !gate.form.field.choices?.includes(decision.answer) &&
        (gate.form.field.required || decision.answer !== '응답 생략')
      )
        throw new StoreConflict();
      if (
        (decision.decision === 'accept' || decision.decision === 'answer') &&
        blocked(active.writeScope, active.view.summary)
      )
        throw new RetrySlotBusy();
      if (gate.startNextSession && decision.decision === 'accept')
        store.handoffTree(active.view.summary);
      if (gate.kind === 'review' && decision.decision !== 'answer') {
        const receipt = {
          gateId: gate.id,
          stepId: active.view.stepId!,
          decision: decision.decision,
          at: new Date().toISOString(),
        };
        const edit = decision.decision === 'accept' ? decision.edit : undefined;
        if (
          edit &&
          (gate.startNextSession ||
            edit.file !== active.view.results.at(-1) ||
            edit.expected !== active.review?.documentHashes.at(-1) ||
            Buffer.byteLength(edit.text) > 128000)
        )
          throw new StoreConflict();
        const lastReview = store.recordReviewDecision(
          id,
          receipt,
          !!active.restored,
          edit,
        );
        active.view.summary = { ...active.view.summary, lastReview };
        active.restored = false;
      }
      active.redirected = Boolean(
        (redirect || gate.repeatsSession) &&
        decision.decision === 'accept' &&
        delegatedBrief,
      );
      active.delegatedBrief =
        delegatedBrief ??
        (gate.repeatsSession && decision.decision === 'accept'
          ? '접근 변경: 이전 두 세션에서 소스 변경 없이 같은 검사 결과가 반복됐다. 미달 동작이 있으면 실제 처리 함수와 화면 파일을 먼저 대조한다. 직전 후보 파일이 그 동작을 소유하지 않으면 다른 파일을 선택한다. 수정 후 같은 검사로 전후를 비교하고 재현이 안 되면 첫 미션의 미검증 항목을 선택한다.'
          : undefined);
      active.lastGate = decision;
      const resolve = active.decide;
      active.decide = undefined;
      active.view.gate = null;
      resolve(decision);
      return active.view;
    },
    async stopMaster(id: string) {
      const master = store.masterRun(id);
      if (!master) throw new StoreNotFound();
      store.closeMaster(id);
      integrationControllers.get(id)?.abort();
      await Promise.all([
        gitIntegration.stop(id),
        ...master.children.map((child) => this.stop(child.runId)),
        integrating.get(id),
      ]);
      return { stopped: true };
    },
    async stop(id: string) {
      const active = executions.get(id);
      if (
        active?.view.summary.id !== id ||
        terminal.has(active.view.summary.status)
      )
        return view(id);
      const execution = active;
      execution.controller.abort();
      execution.decide?.(undefined);
      execution.decide = undefined;
      await execution.done;
      return execution.view;
    },
    async close() {
      closing = true;
      await Promise.all(
        [...executions.values()].map(async (active) => {
          if (
            active?.review &&
            active.decide &&
            active.view.gate?.kind === 'review'
          ) {
            store.saveReview(active.view.summary.id, active.review);
            active.suspended = true;
          }
          await this.stop(active.view.summary.id);
        }),
      );
      await integrationTail;
      await gitIntegration.close();
    },
  };
}
