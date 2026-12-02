import { useEffect, useState } from 'react';
import { ArrowUpRight, Star } from 'lucide-react';
import { librarySchema, type RunList } from '@studio/contracts';
import { localRequest } from './local-request';
import { RunDetailDialog } from './RunDetailDialog';
import styles from './RunLookup.module.css';

type Position = { run: string; file?: string; visitedAt: number };

function positionKey(workflow: string) {
  return 'studio:last-run:' + workflow;
}

export function rememberRun(workflow: string, run: string, file?: string) {
  try {
    if (file) sessionStorage.setItem('studio:run-file:' + run, file);
    sessionStorage.setItem(
      positionKey(workflow),
      JSON.stringify({
        run,
        file: file ?? lastRunFile(workflow, run),
        visitedAt: Date.now(),
      }),
    );
  } catch {
    // The switcher can still use the latest run when tab storage is unavailable.
  }
}

function lastPosition(workflow: string): Position | undefined {
  try {
    const saved = sessionStorage.getItem(positionKey(workflow));
    return saved ? JSON.parse(saved) : undefined;
  } catch {
    return undefined;
  }
}

export function lastRunFile(workflow: string, run: string) {
  try {
    const position = lastPosition(workflow);
    return (
      sessionStorage.getItem('studio:run-file:' + run) ??
      (position?.run === run ? position.file : undefined)
    );
  } catch {
    return undefined;
  }
}

export function RunWorkflowSwitch({
  current,
  rows,
  close,
}: {
  current: string;
  rows: RunList | null;
  close: () => void;
}) {
  const [library, setLibrary] =
    useState<ReturnType<typeof librarySchema.parse>>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void localRequest('/library', 'GET', undefined, controller.signal)
      .then((response) => response.json())
      .then((value) => librarySchema.parse(value))
      .then((entries) => {
        if (!controller.signal.aborted) setLibrary(entries);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [attempt]);

  const newest = new Map<string, RunList[number]>();
  for (const row of rows ?? []) {
    if (!newest.has(row.workflowId)) newest.set(row.workflowId, row);
  }
  const saved = new Map(library?.map((entry) => [entry.id, entry]));
  const favorites = (library ?? [])
    .filter((entry) => entry.favorite && entry.location === 'active')
    .sort((a, b) => a.name.localeCompare(b.name));
  const recent = Array.from(newest.values())
    .filter((row) => {
      const entry = saved.get(row.workflowId);
      return !entry || (entry.location === 'active' && !entry.favorite);
    })
    .map((row) => ({
      id: row.workflowId,
      name: saved.get(row.workflowId)?.name ?? row.name,
      visitedAt: lastPosition(row.workflowId)?.visitedAt ?? 0,
    }))
    .sort((a, b) => b.visitedAt - a.visitedAt)
    .slice(0, 8);

  function workflowLink(id: string, name: string, favorite: boolean) {
    const position = lastPosition(id);
    const remembered =
      position &&
      rows?.some((row) => row.id === position.run && row.workflowId === id);
    const run = remembered ? position.run : newest.get(id)?.id;
    const file = remembered ? position.file : undefined;
    const href = run
      ? '#/runs/' + run + (file ? '?file=' + encodeURIComponent(file) : '')
      : '#/library/' + id;
    const isCurrent = id === current;
    const detail = isCurrent
      ? '현재 플로우'
      : (file ?? (run ? null : 'Library에서 열기'));
    return (
      <li key={id}>
        <a
          className={styles.result}
          href={href}
          onClick={(event) => {
            if (
              isCurrent &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.shiftKey
            )
              event.preventDefault();
            close();
          }}
          aria-current={isCurrent ? 'true' : undefined}
        >
          {favorite && <Star size={16} aria-hidden="true" />}
          <span>
            <strong>{name}</strong>
            {detail && <span className={styles.snippet}>{detail}</span>}
          </span>
          {!isCurrent && <ArrowUpRight size={16} aria-hidden="true" />}
        </a>
      </li>
    );
  }
  return (
    <RunDetailDialog title="Switch flow" close={close}>
      {error && (
        <p className={styles.status} role="alert">
          즐겨찾기를 불러오지 못했습니다.{' '}
          <button
            type="button"
            onClick={() => {
              setError(false);
              setAttempt(attempt + 1);
            }}
          >
            Retry
          </button>
        </p>
      )}
      {!library && !error && (
        <p className={styles.status} role="status">
          즐겨찾기를 읽는 중…
        </p>
      )}
      {favorites.length > 0 && (
        <section className={styles.session}>
          <h3>Favorites</h3>
          <ul className={styles.results} role="list">
            {favorites.map(({ id, name }) => workflowLink(id, name, true))}
          </ul>
        </section>
      )}
      <section className={styles.session}>
        <h3>Recent</h3>
        {recent.length ? (
          <ul className={styles.results} role="list">
            {recent.map(({ id, name }) => workflowLink(id, name, false))}
          </ul>
        ) : (
          <p className={styles.status} role="status">
            {rows ? '최근 실행이 없습니다.' : '최근 실행을 읽는 중…'}
          </p>
        )}
      </section>
    </RunDetailDialog>
  );
}
