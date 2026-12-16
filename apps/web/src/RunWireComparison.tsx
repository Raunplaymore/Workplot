import { useCallback, useEffect, useState } from 'react';
import {
  workflowPlan,
  workflowVersionSchema,
  type WorkflowVersion,
} from '@studio/contracts';
import { RunDetailDialog } from './RunDetailDialog';
import { IconButton } from './IconButton';
import { Columns2 } from 'lucide-react';
import { localJson } from './local-request';
import styles from './WorkflowStudio.module.css';

export function useSavedVersion(id?: string) {
  const [saved, setSaved] = useState<WorkflowVersion | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => setRefreshKey((n) => n + 1), []);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    localJson(
      workflowVersionSchema,
      '/workflows/' + id,
      'GET',
      undefined,
      controller.signal,
    )
      .then((value) => {
        if (!controller.signal.aborted) setSaved(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSaved(null);
      });
    return () => controller.abort();
  }, [id, refreshKey]);
  useEffect(() => {
    if (!id) return;
    const whenVisible = () => {
      if (!document.hidden) refresh();
    };
    window.addEventListener('focus', whenVisible);
    const timer = window.setInterval(whenVisible, 15000);
    return () => {
      window.removeEventListener('focus', whenVisible);
      window.clearInterval(timer);
    };
  }, [id, refresh]);
  return { saved: saved?.id === id ? saved : null, refresh };
}

function Wire({ version, label }: { version: WorkflowVersion; label: string }) {
  const { steps } = workflowPlan(version.definition);
  return (
    <section aria-label={label}>
      <strong>
        {label} v{version.version}
      </strong>
      <ol className={styles.sequence}>
        {steps.map((step) => (
          <li key={step.id}>
            {step.title}
            {step.kind === 'review'
              ? version.definition.steps.some(
                  (s) =>
                    s.id === step.id &&
                    s.kind === 'review' &&
                    s.startNextSession,
                )
                ? ' · 다음 회차 승인'
                : ' · 문서 승인'
              : ''}
            {step.inputs.length > 0 && (
              <small className={styles.wireInput}>
                입력 ·{' '}
                {step.inputs
                  .map(
                    (id) =>
                      steps.find((s) => s.id === id)?.title ||
                      '알 수 없는 단계',
                  )
                  .join(', ')}
              </small>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
export function RunWireComparison({
  record,
  saved,
  refresh,
}: {
  record: WorkflowVersion;
  saved: WorkflowVersion | null;
  refresh: () => void;
}) {
  const structure = (r: WorkflowVersion) =>
    JSON.stringify(
      workflowPlan(r.definition).steps.map(({ id, title, kind, inputs }) => [
        id,
        title,
        kind,
        inputs,
        r.definition.steps.some(
          (s) => s.id === id && s.kind === 'review' && s.startNextSession,
        ),
      ]),
    );
  const changed = saved && structure(saved) !== structure(record);
  const [open, setOpen] = useState(false);
  const title =
    'Compare wire · Run v' +
    record.version +
    (saved ? ' / Saved v' + saved.version : '');
  return (
    <>
      <IconButton
        icon={Columns2}
        label="Compare wire"
        aria-haspopup="dialog"
        onClick={() => {
          refresh();
          setOpen(true);
        }}
      />
      {open && (
        <RunDetailDialog title={title} close={() => setOpen(false)}>
          <p>
            {saved
              ? changed
                ? '단계 구성 또는 자료 연결이 달라졌습니다. 이 실행은 시작 당시의 설정을 유지합니다.'
                : '단계 순서와 자료 연결 변경 없음'
              : '최신 저장본을 확인할 수 없습니다.'}
          </p>
          <div className={styles.wireComparison}>
            <Wire version={record} label="실행 당시" />
            {changed && <Wire version={saved} label="최신 저장본" />}
          </div>
        </RunDetailDialog>
      )}
    </>
  );
}
