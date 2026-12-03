import { useEffect, useState } from 'react';
import { diffLines } from 'diff';
import type { SkillSubject } from '@studio/contracts';
import { ActionButton } from './ActionButton';
import { localRequest } from './local-request';
import { RunDetailDialog } from './RunDetailDialog';
import styles from './SkillComparisonDialog.module.css';

type Versions = {
  path: string;
  versions: { backup: string; savedAt: string; comparisonId?: string }[];
  preview?: {
    current: string;
    digest: string;
    previous: string;
    backupDigest: string;
  };
};
const endpoint = '/project-skill-versions';

export function SkillVersionDialog({
  subject,
  initialBackup,
  close,
  restored,
  openComparison,
}: {
  subject: SkillSubject;
  initialBackup?: string;
  close: () => void;
  restored: (backup: string) => void;
  openComparison: (id: string) => void;
}) {
  const [backup, setBackup] = useState(initialBackup ?? '');
  const [loaded, setLoaded] = useState<{ key: string; value: Versions }>();
  const [retry, setRetry] = useState(0);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');
  const query = new URLSearchParams(subject);
  if (backup) query.set('backup', backup);
  const url = endpoint + '?' + query;
  const key = url + '#' + retry;
  const value = loaded?.value;
  const current = loaded?.key === key;
  const preview = current ? value?.preview : undefined;
  const changes =
    preview && diffLines(preview.current, preview.previous, { timeout: 100 });
  const changed = changes?.filter((part) => part.added || part.removed);

  const linked = value?.versions.find(
    (version) => version.backup === backup,
  )?.comparisonId;
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    localRequest(url, 'GET', undefined, controller.signal)
      .then((response) => response.json())
      .then((record: Versions) => {
        if (!controller.signal.aborted) setLoaded({ key, value: record });
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [url, key]);

  async function restore() {
    if (!preview || restoring) return;
    setRestoring(true);
    setError('');
    try {
      const response = await localRequest(endpoint, 'POST', {
        ...subject,
        backup,
        digest: preview.digest,
        backupDigest: preview.backupDigest,
      });
      const saved: { backup: string } = await response.json();
      restored(saved.backup);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : '스킬을 복원하지 못했습니다.',
      );
      setRestoring(false);
    }
  }

  return (
    <RunDetailDialog
      title="Restore version"
      close={close}
      back={close}
      stable
      footer={
        preview && (
          <ActionButton
            emphasis="primary"
            disabled={restoring || preview.current === preview.previous}
            onClick={() => void restore()}
          >
            {restoring ? 'Restoring…' : 'Restore selected version'}
          </ActionButton>
        )
      }
    >
      <div className={styles.dialog}>
        {value && (
          <>
            <p>
              <code>{value.path}</code>
            </p>
            {value.versions.length ? (
              <label>
                복원할 버전
                <select
                  disabled={restoring}
                  value={backup}
                  onChange={(event) => {
                    setError('');
                    setBackup(event.target.value);
                  }}
                >
                  <option value="">Select a version</option>
                  {value.versions.map((version) => (
                    <option key={version.backup} value={version.backup}>
                      {new Date(version.savedAt).toLocaleString()} ·{' '}
                      {version.backup.slice(16, 24)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p>저장된 버전이 없습니다.</p>
            )}
          </>
        )}
        {preview && (
          <>
            {changed?.length ? (
              <pre
                className={styles.report + ' ' + styles.restoreDiff}
                aria-label="Changes to restore"
                tabIndex={0}
              >
                {changed.map((part, index) => (
                  <span key={index} data-added={Boolean(part.added)}>
                    {part.value
                      .replace(/\n$/, '')
                      .split('\n')
                      .map((line) => (part.added ? '+ ' : '− ') + line)
                      .join('\n')}
                  </span>
                ))}
              </pre>
            ) : null}
            <details open={!changes}>
              <summary>Full source</summary>
              <div className={styles.columns}>
                <section className={styles.leg}>
                  <h4>Current</h4>
                  <pre className={styles.report}>{preview.current}</pre>
                </section>
                <section className={styles.leg}>
                  <h4>Version to restore</h4>
                  <pre className={styles.report}>{preview.previous}</pre>
                </section>
              </div>
            </details>
            <p>
              {preview.current === preview.previous
                ? '현재 파일이 이 버전과 같습니다.'
                : '복원하기 직전의 현재 파일도 같은 폴더에 백업합니다.'}
            </p>
            {linked && (
              <ActionButton
                className={styles.secondaryAction}
                disabled={restoring}
                onClick={() => openComparison(linked)}
              >
                View linked comparison
              </ActionButton>
            )}
          </>
        )}
        {!current && !error && <p role="status">버전을 읽는 중…</p>}
        {error && (
          <div role="alert">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => setRetry((count) => count + 1)}
            >
              Reload preview
            </button>
          </div>
        )}
      </div>
    </RunDetailDialog>
  );
}
