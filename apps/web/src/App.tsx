// Workplot workspace shell and shared status bar.
import { AgentContext, AgentActivity, useAgents } from './AgentActivity';
import { AgentSettings } from './AgentSettings';
import { useEffect, useRef, useState } from 'react';
import { healthSchema, toolsSchema, type ToolStatus } from '@studio/contracts';
import { CircleAlert, CodeXml, RotateCw, Terminal } from 'lucide-react';
import {
  EditorSettings,
  loadEditorPreferences,
  persistEditorPreferences,
  resetEditorPanelWidth,
} from './EditorSettings';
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
  const [editorPreferences, setEditorPreferences] = useState(
    loadEditorPreferences,
  );
  const [panelWidthRevision, setPanelWidthRevision] = useState(0);
  const connected = connection === 'connected';
  const agents = useAgents(connected);
  const [tools, setTools] = useState<ToolStatus[] | null>(null);
  const [toolsError, setToolsError] = useState(false);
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
    <AgentContext.Provider value={agents}>
      <div className={styles.app}>
        <WorkflowStudio
          connected={connected}
          runList={runList}
          setRunList={setRunList}
          settings={
            <div className={styles.settingsPage}>
              <AgentTools
                tools={tools}
                unavailable={toolsError || connection === 'offline'}
              />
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
              <AgentSettings />
            </div>
          }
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
          data-action={connection === 'offline'}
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
            {connected && (
              <AgentActivity rows={runList.error ? null : runList.rows} />
            )}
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
          </div>
        </footer>
      </div>
    </AgentContext.Provider>
  );
}

function AgentTools({
  tools,
  unavailable,
}: {
  tools: ToolStatus[] | null;
  unavailable: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let frame = 0;
    function focusFromShortcut() {
      cancelAnimationFrame(frame);
      if (
        new URLSearchParams(location.hash.split('?')[1]).get('section') ===
        'agents'
      ) {
        frame = requestAnimationFrame(() => {
          heading.current?.focus({ preventScroll: true });
          heading.current?.scrollIntoView({ block: 'start' });
        });
      }
    }
    focusFromShortcut();
    window.addEventListener('hashchange', focusFromShortcut);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('hashchange', focusFromShortcut);
    };
  }, []);

  return (
    <section className={styles.tools} aria-labelledby="tools-title">
      <h2 id="tools-title" ref={heading} tabIndex={-1}>
        AI tools
      </h2>
      {unavailable ? (
        <p role="alert">
          도구 정보를 가져올 수 없습니다. 서버 연결을 확인하세요.
        </p>
      ) : tools === null ? (
        <p role="status">설치된 도구 확인 중…</p>
      ) : (
        <ul>
          {tools.map((tool) => (
            <li key={tool.id} data-tool={tool.id}>
              <strong>
                {tool.id === 'claude' ? (
                  <CodeXml aria-hidden="true" />
                ) : (
                  <Terminal aria-hidden="true" />
                )}
                {tool.id === 'claude' ? 'Claude Code' : 'Codex'}
              </strong>
              <div>
                <span>
                  {tool.status === 'detected'
                    ? `설치 확인 · ${tool.version}`
                    : tool.status === 'not_found'
                      ? '서버에서 찾지 못함'
                      : '버전 확인 실패'}
                </span>
                {tool.status === 'detected' && <small>로그인 미확인</small>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p>
        설치 여부만 확인합니다. 로그인 상태는 각 도구를 직접 열어 확인하세요.
        새로 설치했다면 로컬 서버를 다시 시작하세요.
      </p>
    </section>
  );
}
