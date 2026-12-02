import { useEffect, useState } from 'react';
import type { WorkflowDefinition, TaskSkill } from '@studio/contracts';
import { RunDetailDialog } from './RunDetailDialog';
import { localRequest } from './local-request';

type Item = {
  id: string;
  title: string;
  description: string;
  local: boolean;
  source: string;
};
type Detail = {
  id: string;
  title: string;
  digest: string;
  instructions: string;
  references: string[];
  document: null | { file: string; text: string; digest: string };
};
export function ProjectSkills({
  folder,
  steps,
  selected,
  attach,
}: {
  folder: NonNullable<WorkflowDefinition['projectFolder']>;
  steps: WorkflowDefinition['steps'];
  selected: string;
  attach: (id: string, skill: TaskSkill) => void;
}) {
  const [open, setOpen] = useState(false),
    [all, setAll] = useState(false),
    [items, setItems] = useState<Item[]>(),
    [id, setId] = useState(''),
    [file, setFile] = useState(''),
    [detail, setDetail] = useState<Detail>(),
    [issue, setIssue] = useState(''),
    [attempt, retry] = useState(0);
  const tasks = steps.filter((s) => s.kind === 'task');
  const [target, setTarget] = useState('');
  const base =
    '/project-skills?' +
    new URLSearchParams({
      folderKey: folder.folderKey,
      serviceId: folder.serviceId,
      checkoutId: folder.checkoutId,
    });
  useEffect(() => {
    if (!open) return;
    const c = new AbortController();
    setIssue('');
    localRequest(base, 'GET', undefined, c.signal)
      .then((r) => r.json())
      .then((data) => {
        if (!c.signal.aborted) setItems(data);
      })
      .catch((e) => {
        if (!c.signal.aborted) setIssue(e.message);
      });
    return () => c.abort();
  }, [base, open, attempt]);
  useEffect(() => {
    if (!id || !open) return;
    const c = new AbortController();
    setIssue('');
    localRequest(
      base + '&' + new URLSearchParams({ id, ...(file ? { file } : {}) }),
      'GET',
      undefined,
      c.signal,
    )
      .then((r) => r.json())
      .then((data) => {
        if (!c.signal.aborted) setDetail(data);
      })
      .catch((e) => {
        if (!c.signal.aborted) setIssue(e.message);
      });
    return () => c.abort();
  }, [base, id, file, open, attempt]);
  function choose(next: string) {
    setFile('');
    setId(next);
    setDetail(undefined);
    setIssue('');
  }
  const visible = items?.filter((s) => all || s.local);
  const item = items?.find((s) => s.id === id);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setTarget(
            tasks.some((s) => s.id === selected)
              ? selected
              : (tasks[0]?.id ?? ''),
          );
          setOpen(true);
        }}
      >
        Attach skill
      </button>
      {open && (
        <RunDetailDialog
          title={'Skills · ' + folder.folder}
          close={() => setOpen(false)}
        >
          <label>
            <input
              type="checkbox"
              checked={all}
              onChange={(e) => {
                setAll(e.target.checked);
                choose('');
              }}
            />{' '}
            All available
          </label>
          {visible && (
            <label>
              스킬
              <select
                aria-label="스킬"
                value={id}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">Select skill</option>
                {visible.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {visible?.length === 0 && <p>이 폴더에서 발견한 스킬이 없습니다.</p>}
          {item && (
            <>
              <p>{item.description}</p>
              <code style={{ overflowWrap: 'anywhere' }}>{item.source}</code>
            </>
          )}
          {issue ? (
            <p role="alert">
              {issue}{' '}
              <button type="button" onClick={() => retry((n) => n + 1)}>
                Retry
              </button>
            </p>
          ) : (
            (!items || (id && !detail)) && <p role="status">스킬을 읽는 중…</p>
          )}
          {detail && (
            <>
              {detail.references.length > 0 && (
                <label>
                  참조 문서
                  <select
                    aria-label="참조 문서"
                    value={file}
                    onChange={(e) => {
                      setFile(e.target.value);
                      setDetail(undefined);
                    }}
                  >
                    <option value="">SKILL.md</option>
                    {detail.references.map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                </label>
              )}
              <pre
                tabIndex={0}
                style={{
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                  maxHeight: '32dvh',
                  overflow: 'auto',
                }}
              >
                {detail.document?.text ?? detail.instructions}
              </pre>
              <label>
                연결할 AI 작업
                <select
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  {tasks.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={!tasks.some((s) => s.id === target)}
                onClick={() => {
                  attach(target, {
                    id: detail.id,
                    title: detail.title,
                    digest: detail.digest,
                    folderKey: folder.folderKey,
                    ...(detail.document && {
                      reference: {
                        file: detail.document.file,
                        digest: detail.document.digest,
                      },
                    }),
                  });
                  setOpen(false);
                }}
              >
                Attach to step
              </button>
            </>
          )}
        </RunDetailDialog>
      )}
    </>
  );
}
