// Workplot workspace shell and shared status bar.
import { useEffect, useRef, useState } from 'react';
import { healthSchema, toolsSchema, type ToolStatus } from '@studio/contracts';
import {
  ArrowUpRight,
  CircleAlert,
  ClipboardCheck,
  RotateCw,
  Wrench,
} from 'lucide-react';
import {
  EditorSettings,
  loadEditorPreferences,
  persistEditorPreferences,
  resetEditorPanelWidth,
} from './EditorSettings';
import { RunDetailDialog } from './RunDetailDialog';
import styles from './App.module.css';
import { WorkflowStudio, type RunListSnapshot } from './WorkflowStudio';

export function App() {
  const [connection, setConnection] = useState<
    'checking' | 'connected' | 'offline'
  >('checking');
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const [runList, setRunList] = useState<RunListSnapshot>({
    rows: null,
    error: '',
  });
  const [showApprovals, setShowApprovals] = useState(false);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editorPreferences, setEditorPreferences] = useState(
    loadEditorPreferences,
  );
  const [panelWidthRevision, setPanelWidthRevision] = useState(0);
  const connected = connection === 'connected';
  const pending =
    connected && !runList.error
      ? (runList.rows?.filter(
          (row) =>
            row.status === 'waiting' &&
            row.gateKind === 'review' &&
            !row.quotaRetryAt,
        ) ?? [])
      : [];
  const reviewUrl = (id: string) => '#/runs/' + id + '/review';
  const [tools, setTools] = useState<ToolStatus[] | null>(null);
  const [toolsError, setToolsError] = useState(false);
  const toolsPanel = useRef<HTMLDetailsElement>(null);
  const toolsTitle = useRef<HTMLHeadingElement>(null);

  const codexStatus = useRef<HTMLLIElement>(null);
  const toolsMessage = useRef<HTMLParagraphElement>(null);

  function showTools() {
    if (toolsPanel.current) toolsPanel.current.open = true;
    const target =
      codexStatus.current ?? toolsMessage.current ?? toolsTitle.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  }

  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    void fetch('/api/tools', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('도구 확인 실패');
        const result = toolsSchema.parse(await response.json());
        if (!controller.signal.aborted) {
          setTools(result);
          setToolsError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setToolsError(true);
      });
    return () => controller.abort();
  }, [connected]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    function check() {
      void fetch('/api/health', {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]),
      })
        .then(async (response) => {
          if (!response.ok) throw new Error('서버 응답 오류');
          healthSchema.parse(await response.json());
          if (!controller.signal.aborted) setConnection('connected');
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setConnection('offline');
            setTools(null);
            setRunList({ rows: null, error: '' });
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setRetrying(false);
            timer = setTimeout(check, 5000);
          }
        });
    }
    check();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [attempt]);

  return (
    <div className={styles.app}>
      <WorkflowStudio
        connected={connected}
        runList={runList}
        setRunList={setRunList}
        onShowTools={showTools}
        onEditorVisible={setEditorVisible}
        editorPreferences={editorPreferences}
        panelWidthRevision={panelWidthRevision}
        codexAvailable={
          tools?.some(
            (tool) => tool.id === 'codex' && tool.status === 'detected',
          ) ?? false
        }
      />
      <footer
        className={styles.footer}
        data-action={connection === 'offline' || pending.length > 0}
        data-editor={editorVisible}
      >
        <div className={styles.statusBar}>
          <span
            className={styles.connection}
            data-state={connection}
            role="status"
          >
            {connection === 'offline' ? (
              <CircleAlert size={15} aria-hidden="true" />
            ) : (
              <span className={styles.dot} aria-hidden="true" />
            )}
            {retrying
              ? '로컬 서버 다시 확인 중…'
              : {
                  checking: '로컬 서버 확인 중',
                  connected: '로컬 서버 연결됨',
                  offline: '로컬 서버에 연결할 수 없음',
                }[connection]}
          </span>
          {connection === 'offline' && (
            <button
              type="button"
              className={styles.statusAction}
              disabled={retrying}
              onClick={() => {
                setRetrying(true);
                setAttempt((previous) => previous + 1);
              }}
            >
              <RotateCw size={15} aria-hidden="true" /> Reconnect
            </button>
          )}
          {pending.length > 0 && (
            <div className={styles.approval}>
              <span role="status">승인 대기 {pending.length}건</span>
              {pending.length === 1 ? (
                <a
                  className={styles.statusAction}
                  href={reviewUrl(pending[0]!.id)}
                  aria-label={'Review · ' + pending[0]!.name}
                >
                  <ClipboardCheck size={15} aria-hidden="true" /> Review
                </a>
              ) : (
                <button
                  type="button"
                  className={styles.statusAction}
                  aria-haspopup="dialog"
                  onClick={() => setShowApprovals(true)}
                >
                  <ClipboardCheck size={15} aria-hidden="true" /> Review
                </button>
              )}
            </div>
          )}
        </div>
        {showApprovals && (
          <RunDetailDialog
            title="Pending approvals"
            close={() => setShowApprovals(false)}
          >
            {pending.length > 0 ? (
              <ul className={styles.approvalList} role="list">
                {pending.map((row) => (
                  <li key={row.id}>
                    <a
                      href={reviewUrl(row.id)}
                      onClick={() => setShowApprovals(false)}
                    >
                      <span>
                        {row.name}
                        <small>
                          v{row.workflowVersion} · {row.id.slice(0, 8)}
                        </small>
                      </span>
                      <ArrowUpRight size={16} aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status">
                {connected && !runList.error && runList.rows
                  ? '승인 대기가 없습니다.'
                  : '승인 대기 상태를 확인할 수 없습니다.'}
              </p>
            )}
          </RunDetailDialog>
        )}
        <div className={styles.footerTools}>
          {editorVisible && (
            <EditorSettings
              preferences={editorPreferences}
              change={(next) => {
                persistEditorPreferences(next);
                setEditorPreferences(next);
              }}
              resetWidth={() => {
                resetEditorPanelWidth();
                setPanelWidthRevision((value) => value + 1);
              }}
            />
          )}
          <details className={styles.tools} ref={toolsPanel}>
            <summary title="Agent tools" aria-label="Agent tools">
              <Wrench
                className={styles.toolsIcon}
                size={16}
                aria-hidden="true"
              />
              <span className={styles.toolsLabel}>Agent tools</span>
            </summary>
            <section id="agent-tools-panel" aria-labelledby="tools-title">
              <h2 id="tools-title" ref={toolsTitle} tabIndex={-1}>
                내 에이전트 도구
              </h2>
              <p>
                설치를 먼저 확인하고, 실행할 때 Codex의 ChatGPT 로그인 상태를
                확인합니다.
              </p>
              {toolsError || connection === 'offline' ? (
                <p ref={toolsMessage} tabIndex={-1} role="alert">
                  도구 정보를 가져올 수 없습니다. 서버 연결을 확인하세요.
                </p>
              ) : tools === null ? (
                <p ref={toolsMessage} tabIndex={-1} role="status">
                  설치된 도구 확인 중…
                </p>
              ) : (
                <ul>
                  {tools.map((tool) => (
                    <li
                      key={tool.id}
                      ref={tool.id === 'codex' ? codexStatus : undefined}
                      tabIndex={tool.id === 'codex' ? -1 : undefined}
                    >
                      <strong>
                        {tool.id === 'claude' ? 'Claude Code' : 'Codex'}
                      </strong>
                      <span>
                        {tool.status === 'detected'
                          ? `설치 확인 · ${tool.version}`
                          : tool.status === 'not_found'
                            ? '서버에서 찾지 못함'
                            : '버전 확인 실패'}
                      </span>
                      <small>로그인 미확인</small>
                    </li>
                  ))}
                </ul>
              )}
              <p>
                설치 후에도 찾지 못하면 도구가 실행되는 터미널에서 로컬 서버를
                다시 시작하세요.
              </p>
            </section>
          </details>
        </div>
      </footer>
    </div>
  );
}
