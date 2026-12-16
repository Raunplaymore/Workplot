import { useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot, Check, Copy, Plug, Plus, Search, Unplug, X } from 'lucide-react';
import {
  agentChoicesSchema,
  agentConfigSchema,
  agentGrantSchema,
  workflowIdSchema,
  type AgentChoice,
  type AgentItem,
} from '@studio/contracts';
import { localJson, localRequest } from './local-request';
import { NativeDialog } from './NativeDialog';
import { IconButton } from './IconButton';
import { AgentContext } from './AgentActivity';
import styles from './AgentSettings.module.css';

const path = '/agent-grants';
const time = new Intl.DateTimeFormat('ko-KR', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
type Mode =
  | { kind: 'new' }
  | { kind: 'config'; id: string; label: string }
  | { kind: 'revoke'; agent: AgentItem };
const names = (agent: AgentItem) =>
  agent.flows.map((f) => f.name + ' · v' + f.version).join(', ');

export function AgentSettings() {
  const [mode, setMode] = useState<Mode>();
  const { agents, failed, refresh } = useContext(AgentContext);
  return (
    <section className={styles.section} aria-labelledby="agents-title">
      <header className={styles.header}>
        <h2 id="agents-title">External access</h2>
        <button
          type="button"
          className={styles.connect}
          disabled={!agents || failed}
          onClick={() => setMode({ kind: 'new' })}
        >
          <Plus size={16} /> Connect
        </button>
      </header>
      <p>
        외부 앱이 접근할 수 있는 플로우를 관리합니다. 단계를 실행할 AI는
        Editor의 Tools에서 선택합니다.
      </p>
      <div className={styles.list}>
        {failed ? (
          <div className={styles.row} role="alert">
            접근 권한 목록을 읽지 못했습니다.
            <button type="button" onClick={() => refresh((n) => n + 1)}>
              Retry
            </button>
          </div>
        ) : !agents ? (
          <p className={styles.row}>권한 확인 중…</p>
        ) : agents.length === 0 ? (
          <div className={styles.row}>
            <Plug size={18} />
            연결된 앱이 없습니다. Connect에서 허용할 Flow와 실행 횟수를
            정하세요.
          </div>
        ) : (
          agents.map((agent) => (
            <div key={agent.id} className={styles.row}>
              <Bot className={styles.bot} size={20} aria-hidden="true" />
              <div className={styles.identity}>
                <strong>{agent.label}</strong>
                <small title={names(agent)}>{names(agent)}</small>
              </div>
              <div className={styles.usage}>
                <span>
                  {agent.maxRuns === 0
                    ? '탐색 전용'
                    : `요청 ${agent.maxRuns - agent.used}/${agent.maxRuns}회 남음`}{' '}
                  · {time.format(agent.expires)} 만료
                </span>
                <small>
                  {agent.lastCall
                    ? '마지막 호출 ' + time.format(agent.lastCall)
                    : '호출 기록 없음'}
                </small>
              </div>
              <div className={styles.actions}>
                <IconButton
                  icon={Plug}
                  label={'MCP config · ' + agent.label}
                  alignTip="end"
                  onClick={() =>
                    setMode({
                      kind: 'config',
                      id: agent.id,
                      label: agent.label,
                    })
                  }
                />
                <IconButton
                  icon={Unplug}
                  label={'Revoke · ' + agent.label}
                  alignTip="end"
                  onClick={() => setMode({ kind: 'revoke', agent })}
                />
              </div>
            </div>
          ))
        )}
      </div>
      {mode && (
        <AccessDialog
          mode={mode}
          finish={(next) => {
            setMode(next);
            refresh((n) => n + 1);
          }}
        />
      )}
    </section>
  );
}

function AccessDialog({
  mode,
  finish,
}: {
  mode: Mode;
  finish: (next?: Mode) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [choices, setChoices] = useState<AgentChoice[]>();
  const [label, setLabel] = useState('');
  const [limit, setLimit] = useState('1');
  const [expiry, setExpiry] = useState(() => Date.now() + 86400000);
  useEffect(() => {
    const timer = setInterval(() => setExpiry(Date.now() + 86400000), 30000);
    return () => clearInterval(timer);
  }, []);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [config, setConfig] = useState('');
  const [copied, setCopied] = useState(false);
  const pins = Object.entries(selected).map(([flowId, version]) => ({
    flowId,
    version,
  }));
  const input = agentGrantSchema.safeParse({
    label,
    maxRuns: limit === '' ? null : Number(limit),
    pins,
  });
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      if (mode.kind === 'new')
        setChoices(
          await localJson(
            agentChoicesSchema,
            path + '/flows',
            'GET',
            undefined,
            signal,
          ),
        );
      if (mode.kind === 'config') {
        const mcp = await localJson(
          agentConfigSchema,
          path + '/' + mode.id + '/config',
          'GET',
          undefined,
          signal,
        );
        setConfig(JSON.stringify(mcp, null, 2));
      }
    };
    void load().catch(() => {
      if (!signal.aborted)
        setError(
          mode.kind === 'config'
            ? '설정 파일과 권한 만료 여부를 확인하세요.'
            : 'Flow 목록을 불러오지 못했습니다.',
        );
    });
    return () => controller.abort();
  }, [mode]);
  async function save() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (mode.kind === 'new' && input.success) {
        const res = await localRequest(path, 'POST', input.data);
        const id = workflowIdSchema.parse((await res.json()).id);
        finish({ kind: 'config', id, label: input.data.label });
      } else if (mode.kind === 'revoke') {
        await localRequest(path + '/' + mode.agent.id, 'DELETE');
        ref.current?.close();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '권한을 변경할 수 없습니다.');
    } finally {
      setBusy(false);
    }
  }
  const matches = choices?.filter(
    (f) =>
      selected[f.flowId] !== undefined ||
      f.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const title =
    mode.kind === 'new'
      ? 'Connect agent'
      : mode.kind === 'config'
        ? 'MCP config · ' + mode.label
        : 'Revoke access?';
  return createPortal(
    <NativeDialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="agent-dialog-title"
      onClose={() => finish()}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <header className={styles.header}>
          <h2 id="agent-dialog-title">{title}</h2>
          <IconButton
            icon={X}
            label="Close"
            alignTip="end"
            disabled={busy}
            onClick={() => ref.current?.close()}
          />
        </header>
        <div className={styles.body}>
          {mode.kind === 'new' ? (
            <>
              <div className={styles.fields}>
                <label>
                  Agent name
                  <input
                    autoFocus
                    required
                    maxLength={48}
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Dot"
                  />
                </label>
                <label>
                  Run limit
                  <input
                    type="number"
                    required
                    min={0}
                    max={100}
                    step={1}
                    value={limit}
                    onChange={(e) => setLimit(e.target.value)}
                  />
                </label>
              </div>
              {label &&
                !agentGrantSchema.shape.label.safeParse(label).success && (
                  <small>
                    이름에는 글자, 숫자, 공백, 마침표, - 또는 _ 를 사용하세요.
                  </small>
                )}
              <div className={styles.picker}>
                <div className={styles.pickerTitle}>
                  <strong>Flows · {pins.length}</strong>
                  <small>읽기 전용 문서 Flow만 표시합니다.</small>
                </div>
                {choices && choices.length > 5 && (
                  <label className={styles.search}>
                    <Search size={16} />
                    <input
                      type="search"
                      aria-label="Search flows"
                      placeholder="Search flows"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </label>
                )}
                <div className={styles.rows}>
                  {matches?.map((f) => {
                    const checked = selected[f.flowId] !== undefined;
                    const version = selected[f.flowId] ?? f.versions[0];
                    return (
                      <div className={styles.flow} key={f.flowId}>
                        <label>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!checked && pins.length >= 50}
                            onChange={() => {
                              const next = { ...selected };
                              if (checked) delete next[f.flowId];
                              else next[f.flowId] = f.versions[0]!;
                              setSelected(next);
                            }}
                          />
                          {f.name}
                        </label>
                        {f.versions.length > 1 ? (
                          <select
                            aria-label={'Version · ' + f.name}
                            value={version}
                            disabled={!checked}
                            onChange={(e) =>
                              setSelected({
                                ...selected,
                                [f.flowId]: Number(e.target.value),
                              })
                            }
                          >
                            {f.versions.map((v) => (
                              <option key={v} value={v}>
                                v{v}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span>v{version}</span>
                        )}
                      </div>
                    );
                  })}
                  {matches?.length === 0 && (
                    <p>
                      {choices?.length
                        ? '검색 결과가 없습니다.'
                        : '연결할 Flow가 없습니다. Editor에서 외부 도구와 작업 폴더가 없는 읽기 전용 문서 Flow를 저장하세요.'}
                    </p>
                  )}
                </div>
              </div>
              <div aria-label="외부 접근 범위">
                <strong>외부 접근 · {pins.length}개 플로우</strong>
                {pins.length > 0 && (
                  <ul>
                    {pins.map((pin) => (
                      <li key={pin.flowId}>
                        {choices?.find((f) => f.flowId === pin.flowId)?.name} ·
                        v{pin.version}
                      </li>
                    ))}
                  </ul>
                )}
                <p>
                  연결부터 24시간 · 지금 연결하면{' '}
                  {new Date(expiry).toLocaleString('ko-KR', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  경 만료
                </p>
                <p>
                  {limit === '' ||
                  !agentGrantSchema.shape.maxRuns.safeParse(Number(limit))
                    .success
                    ? '실행 횟수는 0~100 사이의 정수로 지정하세요.'
                    : Number(limit) === 0
                      ? '탐색과 입력 확인만 허용 · 실행 불가'
                      : '최대 ' +
                        Number(limit) +
                        '회 실행 · 결과 조회 허용 · 승인은 직접 처리합니다.'}
                </p>
              </div>
            </>
          ) : mode.kind === 'config' ? (
            <>
              <p>
                로컬 MCP 클라이언트에 아래 설정을 등록하세요. 첫 도구 호출 후
                External access에 호출 시각이 표시됩니다.
              </p>
              {config && (
                <textarea
                  aria-label="MCP configuration"
                  readOnly
                  value={config}
                  onFocus={(e) => e.target.select()}
                />
              )}
            </>
          ) : (
            <>
              <p>
                <strong>{mode.agent.label}</strong>의 접근 권한을 회수합니다.
                진행 중인 실행은 계속됩니다.
              </p>
              <small>{names(mode.agent)}</small>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <footer>
          {mode.kind === 'config' ? (
            <button
              type="button"
              disabled={!config}
              className={styles.primary}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(config);
                  setCopied(true);
                  setError('');
                } catch {
                  setError(
                    '복사할 수 없습니다. 위 설정을 선택해 직접 복사하세요.',
                  );
                }
              }}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}{' '}
              {copied ? 'Copied' : 'Copy config'}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => ref.current?.close()}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={mode.kind === 'new' ? styles.primary : styles.danger}
                disabled={busy || (mode.kind === 'new' && !input.success)}
              >
                {mode.kind === 'new' ? 'Grant access' : 'Revoke'}
              </button>
            </>
          )}
        </footer>
      </form>
    </NativeDialog>,
    document.body,
  );
}
