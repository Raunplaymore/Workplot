import { useEffect, useId, useRef, useState } from 'react';
import { Download, History, Save, Split } from 'lucide-react';
import { diffLines } from 'diff';
import { ChatInput } from './ChatInput';
import type { SkillSubject } from '@studio/contracts';
import { SkillVersionDialog } from './SkillVersionDialog';
import { SkillComparisonDialog } from './SkillComparisonDialog';
import { localRequest } from './local-request';
import styles from './ProjectStructure.module.css';

type Draft = {
  body: string;
  original: string;
  name: string;
  originalName: string;
  canExport: boolean;
  updatePath?: string;
};
type Action = 'draft' | 'export' | 'update';

export function SkillAdaptation({
  target,
  active,
  preview,
  updatePath,
  onUpdated,
  hasBindings,
}: {
  target: SkillSubject & { digest: string };
  active: boolean;
  preview: boolean;
  updatePath?: string;
  onUpdated: () => void;
  hasBindings: boolean;
}) {
  const [request, setRequest] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState<Action>();
  const [confirmUpdate, setConfirmUpdate] = useState(false);
  const [backupPath, setBackupPath] = useState('');
  const [error, setError] = useState('');
  const [compare, setCompare] = useState(false);
  const [initialComparison, setInitialComparison] = useState<string>();
  const [versionDialog, setVersionDialog] = useState(false);
  const [initialBackup, setInitialBackup] = useState<string>();
  const [restored, setRestored] = useState(false);
  const [comparisonId, setComparisonId] = useState<string>();
  const [downloaded, setDownloaded] = useState(false);
  const controller = useRef<AbortController>(null);
  const field = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const disclosure = useId();
  const confirmation = useId();
  const confirmButton = useRef<HTMLButtonElement>(null);
  const updateButton = useRef<HTMLButtonElement>(null);
  const draftHeading = useRef<HTMLHeadingElement>(null);
  const hasDraft = Boolean(draft);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (active) (hasDraft ? draftHeading.current : input.current)?.focus();
  }, [active, hasDraft]);

  useEffect(() => {
    if (confirmUpdate) confirmButton.current?.focus();
  }, [confirmUpdate]);

  async function submit(action: Action) {
    if (busy) return;
    const ctrl = new AbortController();
    controller.current = ctrl;
    setBusy(action);
    setError('');
    setDownloaded(false);
    setBackupPath('');
    if (action !== 'update') setConfirmUpdate(false);
    try {
      const response = await localRequest(
        '/project-skill-adaptation',
        'POST',
        {
          ...target,
          action,
          ...(action === 'draft'
            ? {
                request: request.trim(),
                previous: draft?.body.trim() || undefined,
              }
            : {
                body: draft?.body,
                ...(action === 'update' && { comparisonId }),
              }),
        },
        ctrl.signal,
      );
      if (action === 'draft') {
        const value: Draft = await response.json();
        if (ctrl.signal.aborted) return;
        setDraft(value);
        setComparisonId(undefined);
        setRequest('');
      } else if (action === 'update' && draft?.updatePath) {
        const {
          backup,
          comparisonLinked,
        }: { backup: string; comparisonLinked?: boolean } =
          await response.json();
        if (ctrl.signal.aborted) return;
        setConfirmUpdate(false);
        setRestored(false);
        if (comparisonLinked === false)
          setError(
            '스킬을 업데이트했습니다. 이 버전에 비교 기록을 연결할 수 없었습니다.',
          );
        setBackupPath(draft.updatePath.replace(/SKILL\.md$/, backup));
        setDraft(undefined);
        onUpdated();
      } else if (draft) {
        const blob = await response.blob();
        if (ctrl.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = draft.name + '.tar.gz';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setDownloaded(true);
      }
    } catch (cause) {
      if (!ctrl.signal.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : '스킬 수정안을 처리하지 못했습니다.',
        );
    } finally {
      if (!ctrl.signal.aborted) setBusy(undefined);
    }
  }

  const canApply = Boolean(
    !busy && draft?.body.trim() && draft.body.trim() !== draft.original,
  );
  const changes =
    draft &&
    diffLines(draft.original + '\n', draft.body.trim() + '\n', {
      timeout: 100,
    });
  return (
    <div className={styles.adaptation} hidden={!active && !preview}>
      <form
        hidden={!active}
        onSubmit={(event) => {
          event.preventDefault();
          if (request.trim()) void submit('draft');
        }}
      >
        <label htmlFor={field}>프로젝트에서 바꿀 규칙</label>
        <ChatInput
          ref={input}
          id={field}
          aria-describedby={disclosure}
          value={request}
          maxLength={2000}
          onChange={(event) => setRequest(event.target.value)}
          placeholder="예: 화면을 고치면 브라우저에서 변경 전후를 확인해 줘."
          readOnly={busy === 'draft'}
          canSend={!busy && Boolean(request.trim())}
          sendLabel="Draft skill changes"
        />
        <small id={disclosure}>
          선택한 스킬 지침과 요청을 Codex에 전달합니다.
        </small>
      </form>
      <div className={styles.skillExport}>
        {comparisonId && (
          <span>비교 결과 확인 · {comparisonId.slice(0, 8)}</span>
        )}
        <div>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => {
              setInitialComparison(undefined);
              setCompare(true);
            }}
          >
            <Split size={16} aria-hidden="true" />{' '}
            {active ? 'Compare runs' : 'Compare A/B'}
          </button>
          {active && updatePath && (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => {
                setInitialBackup(undefined);
                setVersionDialog(true);
              }}
            >
              <History size={16} aria-hidden="true" /> Restore version
            </button>
          )}
          {active && comparisonId && canApply && (
            <button type="button" onClick={() => setComparisonId(undefined)}>
              Clear comparison
            </button>
          )}
        </div>
      </div>
      {compare &&
        (() => {
          const { digest, ...subject } = target;
          return (
            <SkillComparisonDialog
              subject={subject}
              initialId={initialComparison}
              digest={digest}
              body={canApply ? draft?.body : undefined}
              close={() => setCompare(false)}
              select={(record) => {
                setComparisonId(record.id);
                setCompare(false);
              }}
            />
          );
        })()}
      {versionDialog &&
        updatePath &&
        (() => {
          const { serviceId, checkoutId, folderKey, id } = target;
          return (
            <SkillVersionDialog
              subject={{ serviceId, checkoutId, folderKey, id }}
              initialBackup={initialBackup}
              close={() => setVersionDialog(false)}
              restored={(backup) => {
                setVersionDialog(false);
                setDraft(undefined);
                setComparisonId(undefined);
                setConfirmUpdate(false);
                setRestored(true);
                setBackupPath(updatePath.replace(/SKILL\.md$/, backup));
                onUpdated();
              }}
              openComparison={(id) => {
                setVersionDialog(false);
                setInitialComparison(id);
                setCompare(true);
              }}
            />
          );
        })()}
      {busy === 'draft' && <p role="status">스킬 수정안을 작성하는 중…</p>}
      {active && backupPath && (
        <div className={styles.skillConfirmation}>
          <p role="status">
            {restored
              ? '스킬 버전을 복원했습니다.'
              : '프로젝트의 스킬을 업데이트했습니다.'}{' '}
            원문 백업 <code>{backupPath}</code>
          </p>
          <div>
            <button
              type="button"
              onClick={() => {
                setInitialBackup(backupPath.split('/').at(-1));
                setVersionDialog(true);
              }}
            >
              {restored ? 'Undo restore' : 'Undo update'}
            </button>
          </div>
        </div>
      )}
      {active && draft && (
        <>
          <h4 ref={draftHeading} tabIndex={-1}>
            {draft.originalName}/SKILL.md
          </h4>
          <label>
            수정 지침
            <textarea
              value={draft.body}
              onChange={(event) => {
                setDraft({ ...draft, body: event.target.value });
                setComparisonId(undefined);
                setDownloaded(false);
                setConfirmUpdate(false);
              }}
              maxLength={16000}
              readOnly={Boolean(busy)}
              rows={7}
              spellCheck={false}
            />
          </label>
          {changes?.some((part) => part.added || part.removed) ? (
            <details open>
              <summary>Changes from source</summary>
              <pre
                className={styles.skillChanges}
                tabIndex={0}
                aria-label="Skill changes"
              >
                {changes.flatMap((part, index) => {
                  if (!part.added && !part.removed) return [];
                  const sign = part.added ? '+ ' : '− ';
                  return (
                    <span key={index} data-added={Boolean(part.added)}>
                      {part.value
                        .trimEnd()
                        .split('\n')
                        .map((line) => sign + line)
                        .join('\n') + '\n'}
                    </span>
                  );
                })}
              </pre>
            </details>
          ) : changes ? (
            <p role="status">원본과 지침이 같습니다.</p>
          ) : (
            <details>
              <summary>Original instructions</summary>
              <pre className={styles.skillChanges}>{draft.original}</pre>
            </details>
          )}
          <div className={styles.skillExport}>
            <code>{draft.updatePath ?? draft.name + '.tar.gz'}</code>
            <div>
              {draft.canExport && (
                <button
                  type="button"
                  disabled={!canApply}
                  onClick={() => void submit('export')}
                >
                  <Download size={16} aria-hidden="true" /> Export skill
                </button>
              )}
              {draft.updatePath && (
                <button
                  ref={updateButton}
                  type="button"
                  disabled={!canApply}
                  aria-expanded={confirmUpdate}
                  aria-controls={confirmUpdate ? confirmation : undefined}
                  onClick={() => setConfirmUpdate(true)}
                >
                  <Save size={16} aria-hidden="true" /> Update in project
                </button>
              )}
            </div>
          </div>
          {confirmUpdate && (
            <section
              id={confirmation}
              className={styles.skillConfirmation}
              aria-label="Confirm project update"
            >
              <p>
                <code>{draft.updatePath}</code>의 지침을 위 수정안으로 바꾸고
                원문 백업을 같은 폴더에 저장합니다.
              </p>
              {hasBindings && (
                <p>
                  연결된 플로우에서 새 지침을 사용하려면 스킬을 다시 연결하고
                  저장하세요.
                </p>
              )}
              <div className={styles.skillExport}>
                <div>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => {
                      setConfirmUpdate(false);
                      updateButton.current?.focus();
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    ref={confirmButton}
                    type="button"
                    disabled={!canApply}
                    onClick={() => void submit('update')}
                  >
                    Apply update
                  </button>
                </div>
              </div>
            </section>
          )}
          {downloaded && (
            <p role="status">
              프로젝트에서 쓰려면 압축을 풀어 .agents/skills/에 두고 새 Codex
              세션을 여세요.
            </p>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
