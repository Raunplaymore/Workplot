import { createContext, useContext, useState, useRef, useEffect } from 'react';
import { Bot } from 'lucide-react';
import {
  agentListSchema,
  type AgentItem,
  type RunList,
} from '@studio/contracts';
import { localJson } from './local-request';
import { NativeDialog } from './NativeDialog';
import styles from './AgentActivity.module.css';

export function useAgents(connected: boolean) {
  const path = '/agent-grants';
  const [agents, setAgents] = useState<AgentItem[]>();

  const [revision, refresh] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!connected) return;
    let controller: AbortController;
    const load = () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      void localJson(agentListSchema, path, 'GET', undefined, request.signal)
        .then((rows) => {
          if (request.signal.aborted) return;
          setAgents(rows);
          setFailed(false);
        })
        .catch(() => {
          if (!request.signal.aborted) setFailed(true);
        });
    };
    load();
    const timer = window.setInterval(load, 15000);
    window.addEventListener('focus', load);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
    };
  }, [revision, connected]);

  return { agents: connected && !failed ? agents : undefined, failed, refresh };
}
export const AgentContext = createContext<ReturnType<typeof useAgents>>({
  agents: undefined,
  failed: false,
  refresh: () => {},
});
export function AgentMark({
  labels,
  access = false,
  hint,
}: {
  labels: string[];
  access?: boolean;
  hint?: string;
}) {
  if (!labels.length) return null;
  const title =
    (access ? 'Access' : 'Requested by') + ' · ' + labels.join(', ');
  return (
    <span className={styles.mark} title={title} aria-label={title} role="img">
      <Bot size={14} aria-hidden />
      <span>
        {access ? hint : labels[0]}
        {!hint &&
          labels.length > 1 &&
          (access ? labels.length : ' +' + (labels.length - 1))}
      </span>
    </span>
  );
}
export function FlowAccess({ id, version }: { id: string; version: number }) {
  const { agents } = useContext(AgentContext);
  const pins =
    agents?.flatMap((a) =>
      a.flows
        .filter((f) => f.flowId === id)
        .map((f) => ({
          version: f.version,
          label:
            a.label +
            ' · v' +
            f.version +
            ' · ' +
            (a.maxRuns - a.used) +
            ' runs left',
        })),
    ) ?? [];
  const versions = [...new Set(pins.map((p) => p.version))];
  return (
    <AgentMark
      access
      labels={pins.map((p) => p.label)}
      hint={
        versions.some((v) => v !== version)
          ? versions.map((v) => 'v' + v).join(', ')
          : undefined
      }
    />
  );
}
export function agentStepLabels(
  rows: RunList | null,
  id: string,
  version: number,
  step: string,
) {
  return (
    rows?.flatMap((r) =>
      r.requestedByAgent &&
      r.workflowId === id &&
      r.workflowVersion === version &&
      r.activeStepId === step &&
      (r.status === 'running' || r.status === 'waiting')
        ? [r.requestedByAgent]
        : [],
    ) ?? []
  );
}
export function AgentActivity({ rows }: { rows: RunList | null }) {
  const { agents, failed } = useContext(AgentContext);
  const ref = useRef<HTMLDialogElement>(null);
  const active =
    rows?.filter(
      (r) =>
        r.requestedByAgent &&
        ['running', 'waiting', 'queued'].includes(r.status),
    ) ?? [];
  const pending = active.filter(
    (r) => r.status === 'waiting' && r.gateKind,
  ).length;
  const recent = agents?.filter(
    (a) => a.lastCall && Date.now() - a.lastCall < 300000,
  ).length;
  const status = pending
    ? 'Pending · ' + pending
    : active.length
      ? 'Active · ' + active.length
      : recent
        ? 'Recent · ' + recent
        : failed
          ? 'Unavailable'
          : 'Access · ' + (agents?.length ?? 0);
  const names = new Set(
    active.length
      ? active.map((r) => r.requestedByAgent)
      : agents?.map((a) => a.label),
  );
  const name = names.size === 1 ? [...names][0] : undefined;
  const visible = !!(active.length || agents?.length || failed);
  return (
    <>
      {visible && (
        <button
          type="button"
          aria-label={'Agent activity · ' + status}
          aria-haspopup="dialog"
          title="Agent activity"
          className={styles.trigger}
          data-state={
            pending ? 'pending' : active.length || recent ? 'recent' : 'idle'
          }
          onClick={() => ref.current?.showModal()}
        >
          <Bot size={15} />
          {name && <span>{name}</span>}
          {status}
        </button>
      )}
      <NativeDialog
        className={styles.dialog}
        ref={ref}
        aria-label="Agent activity"
      >
        <header>
          <strong>Agent activity</strong>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label="Close"
          >
            ×
          </button>
        </header>
        {!rows && <p>실행 상태 확인 중…</p>}
        {active.map((r) => (
          <a
            key={r.id}
            href={'#/runs/' + r.id}
            onClick={() => ref.current?.close()}
          >
            <AgentMark labels={[r.requestedByAgent!]} />
            <span>
              {r.name} · v{r.workflowVersion}
            </span>
            <small>
              {r.gateKind === 'question'
                ? 'Answer'
                : r.gateStartsNextSession
                  ? 'Next session'
                  : r.gateKind === 'review'
                    ? 'Review document'
                    : r.status}
            </small>
          </a>
        ))}
        <h3>Access</h3>
        {failed
          ? '권한 확인 실패'
          : !agents?.length
            ? '활성 권한 없음'
            : agents.map((a) => (
                <section key={a.id}>
                  <strong>{a.label}</strong> · {a.maxRuns - a.used} runs left
                  <div>
                    {a.flows.map((f) => f.name + ' · v' + f.version).join(', ')}
                  </div>
                  <small>
                    {a.lastCall
                      ? '마지막 호출 ' +
                        new Date(a.lastCall).toLocaleString('ko-KR')
                      : '호출 기록 없음'}
                  </small>
                </section>
              ))}
        {!!recent && !active.length && <p>최근 5분 내 도구 호출 기준입니다.</p>}
        <a href="#/settings" onClick={() => ref.current?.close()}>
          Settings → Agents
        </a>
      </NativeDialog>
    </>
  );
}
