import { useEffect, useId, useRef, useState } from 'react';
import {
  skillComparisonPermission,
  skillComparisonRequestSchema,
  type SkillComparison,
  type SkillComparisonLeg,
  type SkillComparisonRequest,
  type SkillSubject,
} from '@studio/contracts';
import { ActionButton } from './ActionButton';
import { localRequest } from './local-request';
import { RunDetailDialog } from './RunDetailDialog';
import styles from './SkillComparisonDialog.module.css';

type Recent = Pick<SkillComparison, 'id' | 'createdAt' | 'status' | 'revision'>;
type CaseInput = { task: string; file: string; contains: string };
const blank = { task: '', file: '', contains: '' };
const statusLabel = {
  running: '실행 중',
  completed: '비교 완료',
  failed: '실패한 실행 있음',
  cancelled: '취소됨',
  interrupted: '서버 재시작으로 중단됨',
};
const legErrors: Record<string, string> = {
  termination: '실행 종료를 확인할 수 없음',
  result_limit: '결과가 텍스트 파일 또는 크기 제한을 벗어남',
  timeout: 'Codex 응답 제한 시간 초과',
  login: 'Codex 로그인을 확인하세요',
  quota: 'Codex 사용 한도에 도달했습니다',
  cli: 'Codex 실행을 완료하지 못했습니다',
  output: '비교 결과를 읽지 못했습니다',
};
const endpoint = '/project-skill-comparisons';

export function SkillComparisonDialog({
  subject,
  digest,
  body,
  initialId,
  close,
  select,
}: {
  subject: SkillSubject;
  digest: string;
  body?: string;
  initialId?: string;
  close: () => void;
  select: (record: SkillComparison) => void;
}) {
  const [cases, setCases] = useState<CaseInput[]>([blank]);
  const [paths, setPaths] = useState('');
  const [model, setModel] = useState('gpt-6.2-sol');
  const [effort, setEffort] =
    useState<SkillComparisonRequest['settings']['effort']>('medium');
  const [history, setHistory] = useState<Recent[]>([]);
  const [record, setRecord] = useState<SkillComparison>();
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState('');
  const [permissionRequest, setPermissionRequest] =
    useState<SkillComparisonRequest>();
  const formId = useId();
  const permissionHeading = useRef<HTMLHeadingElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (permissionRequest) permissionHeading.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      reviewButton.current?.focus();
    }
  }, [permissionRequest]);
  const [draftDigest, setDraftDigest] = useState('');
  const submission = useRef<{ key: string; id: string }>(null);
  const query = new URLSearchParams(subject).toString();
  const running = record?.status === 'running';
  const id = record?.id;
  const selectable = Boolean(
    body &&
    record?.status === 'completed' &&
    record.digest === digest &&
    record.draftDigest === draftDigest &&
    record.cases.every((item) => {
      const a = item.original?.observed;
      const b = item.revision?.observed;
      return !a || !b || (a.model === b.model && a.effort === b.effort);
    }),
  );
  useEffect(() => {
    let stale = false;
    if (body)
      void crypto.subtle
        .digest('SHA-256', new TextEncoder().encode(body.trim()))
        .then((data) => {
          if (!stale)
            setDraftDigest(
              Array.from(new Uint8Array(data), (n) =>
                n.toString(16).padStart(2, '0'),
              ).join(''),
            );
        });
    return () => {
      stale = true;
    };
  }, [body]);

  useEffect(() => {
    const controller = new AbortController();
    localRequest(endpoint + '?' + query, 'GET', undefined, controller.signal)
      .then((response) => response.json())
      .then((items: Recent[]) => {
        if (!controller.signal.aborted) setHistory(items);
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [query, running]);

  useEffect(() => {
    if (!initialId) return;
    const controller = new AbortController();
    localRequest(
      endpoint + '/' + initialId,
      'GET',
      undefined,
      controller.signal,
    )
      .then((response) => response.json())
      .then((result: SkillComparison) => {
        if (!controller.signal.aborted) setRecord(result);
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [initialId]);

  useEffect(() => {
    if (!running || !id) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response = await localRequest(
          endpoint + '/' + id,
          'GET',
          undefined,
          controller.signal,
        );
        const next: SkillComparison = await response.json();
        if (controller.signal.aborted) return;
        setRecord(next);
        if (next.status === 'running') timer = setTimeout(poll, 1200);
        else setStopping(false);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(
          cause instanceof Error
            ? cause.message
            : '비교 상태를 읽지 못했습니다.',
        );
        timer = setTimeout(poll, 2400);
      }
    }
    timer = setTimeout(poll, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [running, id]);

  function edit(index: number, value: Partial<CaseInput>) {
    setCases((current) =>
      current.map((item, position) =>
        position === index ? { ...item, ...value } : item,
      ),
    );
  }

  function reviewPermissions() {
    const conditions = {
      ...subject,
      digest,
      body,
      settings: { model, effort },
      files: paths
        .split('\n')
        .map((path) => path.trim())
        .filter(Boolean),
      cases: cases.map(({ task, file, contains }) => ({
        task,
        check: contains.trim()
          ? { file: file.trim() || undefined, contains }
          : undefined,
      })),
    };
    const key = JSON.stringify(conditions);
    if (submission.current?.key !== key)
      submission.current = { key, id: crypto.randomUUID() };
    const input = skillComparisonRequestSchema.safeParse({
      ...conditions,
      requestId: submission.current.id,
      permission: skillComparisonPermission,
    });
    if (!input.success) {
      setError(
        '과제, 모델과 파일 경로를 확인하세요. 경로는 프로젝트 기준으로 한 줄에 하나씩 입력합니다.',
      );
      return;
    }
    setError('');
    setPermissionRequest(input.data);
  }

  async function run(input: SkillComparisonRequest) {
    setBusy(true);
    setError('');
    try {
      const response = await localRequest(endpoint, 'POST', input);
      setRecord(await response.json());
      setPermissionRequest(undefined);
      submission.current = null;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : '비교를 시작하지 못했습니다.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function view(comparisonId: string) {
    setError('');
    try {
      const response = await localRequest(endpoint + '/' + comparisonId);
      setRecord(await response.json());
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : '비교를 열지 못했습니다.',
      );
    }
  }

  async function cancel() {
    setStopping(true);
    setError('');
    try {
      const response = await localRequest(endpoint + '/' + id, 'DELETE');
      const updated: SkillComparison = await response.json();
      setRecord(updated);
      if (updated.status !== 'running') setStopping(false);
    } catch (cause) {
      setStopping(false);
      setError(
        cause instanceof Error
          ? cause.message
          : '비교 중단을 요청하지 못했습니다.',
      );
    }
  }

  function backToForm() {
    returnFocus.current = true;
    setPermissionRequest(undefined);
    setError('');
  }

  const footer = permissionRequest ? (
    <>
      <ActionButton
        key="permission-back"
        disabled={busy}
        onClick={(event) => {
          event.preventDefault();
          backToForm();
        }}
      >
        Back
      </ActionButton>
      <ActionButton
        emphasis="primary"
        disabled={busy}
        onClick={() => void run(permissionRequest)}
      >
        {busy ? 'Starting…' : 'Allow and run'}
      </ActionButton>
    </>
  ) : selectable && record ? (
    <ActionButton emphasis="primary" onClick={() => select(record)}>
      Use comparison
    </ActionButton>
  ) : !record && body ? (
    <ActionButton
      key="review-permissions"
      type="submit"
      form={formId}
      emphasis="primary"
      ref={reviewButton}
    >
      Review permissions
    </ActionButton>
  ) : undefined;

  return (
    <RunDetailDialog
      title="Compare runs"
      close={close}
      back={permissionRequest ? undefined : close}
      footer={footer}
    >
      <div className={styles.dialog}>
        {!permissionRequest && history.length > 0 && (
          <label className={styles.history}>
            비교 기록
            <select
              value={record?.id ?? ''}
              aria-label="Comparison history"
              onChange={(event) => {
                if (event.target.value) void view(event.target.value);
                else setRecord(undefined);
              }}
            >
              <option value="">
                {body ? 'New comparison' : 'Select a comparison'}
              </option>
              {history.map((item) => (
                <option key={item.id} value={item.id}>
                  {new Date(item.createdAt).toLocaleString()} ·{' '}
                  {statusLabel[item.status]} · {item.revision.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
        )}
        {!permissionRequest && !record && body && (
          <form
            id={formId}
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              reviewPermissions();
            }}
          >
            {cases.map((item, index) => (
              <fieldset key={index} className={styles.caseInput}>
                <legend>{index ? 'Regression case' : 'Task to compare'}</legend>
                <label>
                  {index
                    ? '기존에 잘 처리하던 과제'
                    : '실제로 놓쳤던 작업 요청'}
                  <textarea
                    required
                    maxLength={2400}
                    rows={3}
                    value={item.task}
                    onChange={(event) =>
                      edit(index, { task: event.target.value })
                    }
                  />
                </label>
                <div className={styles.settings}>
                  <label>
                    결과에 있어야 할 문구 (선택)
                    <input
                      maxLength={400}
                      value={item.contains}
                      onChange={(event) =>
                        edit(index, { contains: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    검사할 파일 (비우면 응답 검사)
                    <input
                      maxLength={240}
                      placeholder="예: report.md"
                      value={item.file}
                      onChange={(event) =>
                        edit(index, { file: event.target.value })
                      }
                    />
                  </label>
                </div>
              </fieldset>
            ))}
            <div>
              <button
                type="button"
                onClick={() =>
                  setCases(
                    cases.length === 1 ? [...cases, blank] : cases.slice(0, 1),
                  )
                }
              >
                {cases.length === 1
                  ? 'Add regression case'
                  : 'Remove regression case'}
              </button>
            </div>
            <label>
              프로젝트 기준 파일 (선택)
              <textarea
                rows={2}
                maxLength={2500}
                placeholder={'src/index.html\npackage.json'}
                value={paths}
                onChange={(event) => setPaths(event.target.value)}
              />
              <small>
                현재 Git 커밋의 파일 경로를 한 줄에 하나씩 적으세요.
              </small>
            </label>
            <div className={styles.settings}>
              <label>
                Model
                <input
                  required
                  maxLength={96}
                  value={model}
                  onChange={(event) => setModel(event.target.value)}
                />
              </label>
              <label>
                Reasoning
                <select
                  value={effort}
                  onChange={(event) =>
                    setEffort(event.target.value as typeof effort)
                  }
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </label>
            </div>
          </form>
        )}
        {permissionRequest && (
          <section
            className={styles.permission}
            aria-labelledby="skill-comparison-permissions"
          >
            <h3
              id="skill-comparison-permissions"
              tabIndex={-1}
              ref={permissionHeading}
            >
              Comparison permissions
            </h3>
            <p>
              이번 비교에서 Codex 실행 {permissionRequest.cases.length * 2}회를
              허용합니다. 과제, 스킬 원본·수정안, 아래 파일의 내용은 연결된
              Codex 서비스에서 처리될 수 있습니다.
            </p>
            <dl>
              <div>
                <dt>읽기</dt>
                <dd>
                  {permissionRequest.files.length
                    ? `선택한 프로젝트 파일 ${permissionRequest.files.length}개`
                    : '선택한 프로젝트 파일 없음'}
                </dd>
              </div>
              <div>
                <dt>쓰기</dt>
                <dd>
                  실행별 임시 폴더에만 허용합니다. 프로젝트의 스킬 업데이트와
                  복원은 별도 확인이 필요합니다.
                </dd>
              </div>
              <div>
                <dt>도구</dt>
                <dd>
                  격리된 셸을 사용합니다. 셸의 네트워크, MCP, 브라우저는
                  차단됩니다.
                </dd>
              </div>
            </dl>
            {permissionRequest.files.length > 0 && (
              <div
                className={styles.fileScope}
                role="region"
                aria-label="Allowed file paths"
                tabIndex={0}
              >
                <ul aria-label="Allowed files">
                  {permissionRequest.files.map((path) => (
                    <li key={path}>
                      <code>{path}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}
        {!record && !body && !history.length && (
          <p>저장된 비교가 없습니다. 수정안을 만든 뒤 실행할 수 있습니다.</p>
        )}
        {record && (
          <>
            <div className={styles.actions}>
              <p role="status">
                {statusLabel[record.status]} ·{' '}
                {record.cases.reduce(
                  (total, item) =>
                    total + Number(!!item.original) + Number(!!item.revision),
                  0,
                )}
                /{record.cases.length * 2}
              </p>
              {running && (
                <button
                  type="button"
                  disabled={stopping}
                  onClick={() => void cancel()}
                >
                  {stopping ? 'Cancelling…' : 'Cancel comparison'}
                </button>
              )}
              {!running && body && (
                <button type="button" onClick={() => setRecord(undefined)}>
                  New comparison
                </button>
              )}
            </div>
            <p>
              기준 <code>{record.revision.slice(0, 12)}</code> · 요청 설정{' '}
              {record.settings.model} / {record.settings.effort} · 격리된 작업
              폴더
            </p>
            {record.permission && (
              <small>이 비교에 한해 실행 권한을 확인했습니다.</small>
            )}
            {record.files.length > 0 && (
              <details>
                <summary>Baseline files</summary>
                <ul>
                  {record.files.map((path) => (
                    <li key={path}>
                      <code>{path}</code>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {record.cases.map((item, index) => {
              const a = item.original?.observed;
              const b = item.revision?.observed;
              const mismatch =
                a && b && (a.model !== b.model || a.effort !== b.effort);
              const checkedPath = item.check?.file;
              const checkedA = item.original?.files.find(
                (file) => file.path === checkedPath,
              );
              const checkedB = item.revision?.files.find(
                (file) => file.path === checkedPath,
              );
              const shownPath = checkedA || checkedB ? checkedPath : undefined;
              return (
                <section className={styles.caseResult} key={index}>
                  <h3>{index ? 'Regression case' : 'Task to compare'}</h3>
                  {item.check && (
                    <p>
                      검사 문구 <code>{item.check.contains}</code> ·{' '}
                      {item.check.file ?? '응답'}
                    </p>
                  )}
                  {mismatch && (
                    <p role="alert">관찰된 모델 또는 추론 강도가 다릅니다.</p>
                  )}
                  {shownPath && (
                    <section className={styles.fileComparison}>
                      <h4>
                        <code>{shownPath}</code>
                      </h4>
                      <div className={styles.columns}>
                        <CheckedFile
                          title="Original"
                          file={checkedA}
                          criterion={item.original?.criterion}
                        />
                        <CheckedFile
                          title="Revision"
                          file={checkedB}
                          criterion={item.revision?.criterion}
                        />
                      </div>
                    </section>
                  )}
                  <details>
                    <summary>Task input</summary>
                    <p className={styles.proseReport}>{item.task}</p>
                  </details>
                  <div className={styles.columns}>
                    <ComparisonLeg
                      title="Original"
                      result={item.original}
                      shownPath={shownPath}
                    />
                    <ComparisonLeg
                      title="Revision"
                      result={item.revision}
                      shownPath={shownPath}
                    />
                  </div>
                </section>
              );
            })}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </RunDetailDialog>
  );
}

function CheckedFile({
  title,
  file,
  criterion,
}: {
  title: string;
  file?: SkillComparisonLeg['files'][number];
  criterion?: boolean;
}) {
  return (
    <div className={styles.checkedFile}>
      <div className={styles.checkedHeading}>
        <strong>{title}</strong>
        {criterion !== undefined && (
          <small>{criterion ? '기준 충족' : '기준 미충족'}</small>
        )}
      </div>
      {file?.before !== undefined && (
        <details>
          <summary>Before</summary>
          <pre className={styles.report}>{file.before}</pre>
        </details>
      )}
      {file?.after !== undefined ? (
        <pre className={styles.report} tabIndex={0}>
          {file.after}
        </pre>
      ) : (
        <p>{file ? '파일 삭제됨' : '기록된 변경 없음'}</p>
      )}
    </div>
  );
}

function ComparisonLeg({
  title,
  result,
  shownPath,
}: {
  title: string;
  result?: SkillComparisonLeg;
  shownPath?: string;
}) {
  const files = result?.files.filter((file) => file.path !== shownPath) ?? [];
  return (
    <section className={styles.leg}>
      <h4>{title}</h4>
      {!result ? (
        <p>결과 대기 중</p>
      ) : (
        <>
          <p>
            {result.status === 'failed'
              ? '실패 · ' +
                (legErrors[result.error ?? ''] ?? '실행을 완료하지 못했습니다')
              : '실행 완료'}
            {!shownPath &&
              result.criterion !== undefined &&
              (result.criterion ? ' · 기준 문구 확인' : ' · 기준 문구 누락')}
          </p>
          <small>
            {result.observed
              ? result.observed.model + ' / ' + result.observed.effort
              : '실제 모델·추론 미확인'}
          </small>
          {result.report && (
            <details>
              <summary>AI report</summary>
              <p className={styles.proseReport}>{result.report}</p>
            </details>
          )}
          <details>
            <summary>Observed checks · {result.checks.length}</summary>
            {result.checks.length === 0 ? (
              <p>기록된 검사 없음</p>
            ) : (
              <ul>
                {result.checks.map(({ label, status }, index) => (
                  <li key={index}>
                    {label} · {status}
                  </li>
                ))}
              </ul>
            )}
          </details>
          {files.length > 0 && (
            <details>
              <summary>Changed files · {files.length}</summary>
              {files.map((file) => (
                <details key={file.path}>
                  <summary>
                    <code>{file.path}</code>
                  </summary>
                  {file.before !== undefined && (
                    <>
                      <small>Before</small>
                      <pre className={styles.report}>{file.before}</pre>
                    </>
                  )}
                  {file.after !== undefined && (
                    <>
                      <small>After</small>
                      <pre className={styles.report}>{file.after}</pre>
                    </>
                  )}
                </details>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  );
}
