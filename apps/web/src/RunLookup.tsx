import { useEffect, useRef, useState, type Ref } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import {
  runEventsSchema,
  runViewSchema,
  sessionRequestView,
  type RunView,
  type WorkflowDefinition,
} from '@studio/contracts';
import { localRequest } from './local-request';
import { RunDetailDialog } from './RunDetailDialog';
import styles from './RunLookup.module.css';

export function documentMatch(text: string, query: string) {
  if (!query) return null;
  return new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu').exec(
    text,
  );
}

function excerpt(text: string, match: RegExpExecArray) {
  const start = Math.max(0, match.index - 48);
  const end = match.index + match[0].length + 100;
  return {
    before: (start ? '…' : '') + text.slice(start, match.index),
    match: match[0],
    after:
      text.slice(match.index + match[0].length, end) +
      (end < text.length ? '…' : ''),
  };
}

function SearchField({
  label,
  query,
  setQuery,
  inputRef,
}: {
  label: string;
  query: string;
  setQuery: (value: string) => void;
  inputRef: Ref<HTMLInputElement>;
}) {
  return (
    <label className={styles.search}>
      <Search size={17} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={160}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
    </label>
  );
}

export function RunDocumentSearch({
  run,
  close,
  open,
}: {
  run: RunView;
  close: () => void;
  open: (file: string, query?: string) => void;
}) {
  const searchInput = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState('');
  const [scope, setScope] = useState<'name' | 'content'>('content');
  const [documents, setDocuments] = useState<{
    files: string;
    texts: Map<string, string>;
    failures: number;
  }>();
  const query = input.trim();
  const files = JSON.stringify(run.results);
  const id = run.summary.id;
  const loadContent =
    scope === 'content' && !!query && documents?.files !== files;

  useEffect(() => {
    if (!loadContent) return;
    const controller = new AbortController();
    const names: string[] = JSON.parse(files);
    async function load() {
      const texts = new Map<string, string>();
      let failures = 0;
      for (let i = 0; i < names.length && !controller.signal.aborted; i += 6) {
        const batch = names.slice(i, i + 6);
        const results = await Promise.allSettled(
          batch.map(async (name) =>
            (
              await localRequest(
                '/runs/' + id + '/results/' + encodeURIComponent(name),
                'GET',
                undefined,
                controller.signal,
              )
            ).text(),
          ),
        );
        results.forEach((entry, index) => {
          if (entry.status === 'fulfilled')
            texts.set(batch[index]!, entry.value);
          else failures++;
        });
      }
      if (!controller.signal.aborted) setDocuments({ files, texts, failures });
    }
    void load();
    return () => controller.abort();
  }, [files, id, loadContent]);

  const matches = query
    ? run.results.flatMap((name) => {
        const text = scope === 'name' ? name : documents?.texts.get(name);
        if (!text || (scope === 'content' && loadContent)) return [];
        const match = documentMatch(text, query);
        return match
          ? [
              {
                name,
                snippet: scope === 'content' ? excerpt(text, match) : null,
              },
            ]
          : [];
      })
    : [];

  return (
    <RunDetailDialog
      title="Search documents"
      close={close}
      initialFocus={searchInput}
    >
      <div className={styles.controls}>
        <SearchField
          inputRef={searchInput}
          label="Search documents"
          query={input}
          setQuery={setInput}
        />
        <div className={styles.scopes} role="group" aria-label="Search scope">
          <button
            type="button"
            aria-pressed={scope === 'content'}
            onClick={() => setScope('content')}
          >
            Content
          </button>
          <button
            type="button"
            aria-pressed={scope === 'name'}
            onClick={() => setScope('name')}
          >
            File name
          </button>
        </div>
      </div>
      {query && (
        <p className={styles.status} role="status">
          {loadContent
            ? '문서 본문을 읽는 중…'
            : matches.length
              ? '일치하는 문서 ' + matches.length + '개'
              : '일치하는 문서가 없습니다.'}
        </p>
      )}
      {scope === 'content' && !loadContent && !!documents?.failures && (
        <p className={styles.status} role="alert">
          문서 {documents.failures}개의 본문을 읽지 못했습니다.{' '}
          <button type="button" onClick={() => setDocuments(undefined)}>
            Retry
          </button>
        </p>
      )}
      <ul className={styles.results} role="list">
        {matches.map(({ name, snippet }) => (
          <li key={name}>
            <button
              type="button"
              className={styles.result}
              onClick={() => open(name, snippet ? query : '')}
            >
              <span>
                <strong>{name}</strong>
                {snippet && (
                  <span className={styles.snippet}>
                    {snippet.before}
                    <mark>{snippet.match}</mark>
                    {snippet.after}
                  </span>
                )}
              </span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </RunDetailDialog>
  );
}

type JumpEntry = {
  kind: 'Request' | 'Approval' | 'Failure' | 'Handoff';
  title: string;
  detail?: string;
  href?: string;
  at?: string;
};
type JumpSession = {
  id: string;
  label: string;
  entries: JumpEntry[];
  partial: boolean;
};
const fileLink = (id: string, name: string) =>
  '#/runs/' + id + '?file=' + encodeURIComponent(name);
const logLink = (id: string, event?: number) =>
  '#/runs/' +
  id +
  '/log' +
  (event === undefined || event < 0 ? '' : '?event=' + event);
const roundLabel = {
  previous: '이전 회차',
  current: '현재 회차',
  next: '다음 회차',
};

export function RunJump({
  run,
  steps,
  close,
}: {
  run: RunView;
  steps: WorkflowDefinition['steps'];
  close: () => void;
}) {
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [sessions, setSessions] = useState<JumpSession[]>();
  const [attempt, retry] = useState(0);
  const [snapshot] = useState({ run, steps });
  const { id, nextSessionId, previousSessionId } = run.summary;

  useEffect(() => {
    const controller = new AbortController();
    async function read(path: string) {
      return (
        await localRequest(path, 'GET', undefined, controller.signal)
      ).json();
    }
    const neighbors = [
      ['previous', previousSessionId],
      ['current', id],
      ['next', nextSessionId],
    ] as const;
    void Promise.all(
      neighbors.flatMap(([position, runId]) =>
        runId
          ? [
              (async () => {
                const path = '/runs/' + runId;
                const [view, notes, history] = await Promise.allSettled([
                  read(path + '/view').then((data) =>
                    runViewSchema.parse(data),
                  ),
                  read(path + '/session-requests').then((data) =>
                    sessionRequestView.parse(data),
                  ),
                  read(path + '/events').then((data) =>
                    runEventsSchema.parse(data),
                  ),
                ]);
                const item =
                  view.status === 'fulfilled'
                    ? view.value
                    : position === 'current'
                      ? snapshot.run
                      : undefined;
                const label =
                  (notes.status === 'fulfilled'
                    ? notes.value.round + '회차'
                    : roundLabel[position]) +
                  (position === 'current' && notes.status === 'fulfilled'
                    ? ' · 현재'
                    : '');
                const entries: JumpEntry[] = [];
                if (item?.summary.taskRequest && position === 'current')
                  entries.push({
                    kind: 'Request',
                    title: '실행 요청',
                    detail: item.summary.taskRequest,
                  });

                if (notes.status === 'fulfilled') {
                  if (position === 'current' || position === 'next') {
                    for (const text of notes.value.incoming)
                      entries.push({
                        kind: 'Request',
                        title: '받은 요청',
                        detail: text,
                      });
                  }
                  for (const text of notes.value.outgoing)
                    entries.push({
                      kind: 'Request',
                      title: '다음 회차에 남긴 요청',
                      detail: text,
                    });
                }

                const receipt = item?.summary.lastReview;
                const stepName = (step: string | null) =>
                  snapshot.steps.find((entry) => entry.id === step)?.title ??
                  step ??
                  undefined;
                if (history.status === 'fulfilled') {
                  for (const [index, event] of history.value.entries()) {
                    if (event.status === 'failed') {
                      entries.push({
                        kind: 'Failure',
                        title: stepName(event.stepId) ?? '실행 실패',
                        detail:
                          event.failureReason ??
                          (item?.summary.status === 'failed'
                            ? (item.note ?? undefined)
                            : undefined),
                        at: event.at,
                        href: logLink(runId, index),
                      });
                    }
                    if (
                      (event.reviewCompleted || event.reviewDeclined) &&
                      !(
                        receipt?.stepId === event.stepId &&
                        event.at >= receipt.at &&
                        (event.reviewCompleted
                          ? receipt.decision === 'accept'
                          : receipt.decision === 'decline')
                      )
                    ) {
                      entries.push({
                        kind: 'Approval',
                        title: event.reviewCompleted
                          ? '승인 완료'
                          : '승인 거절',
                        detail: stepName(event.stepId),
                        at: event.at,
                        href: logLink(runId, index),
                      });
                    }
                  }
                }
                if (receipt)
                  entries.push({
                    kind: 'Approval',
                    title: {
                      accept: '승인 완료',
                      decline: '승인 거절',
                      finish: '회차 마침',
                    }[receipt.decision],
                    detail: stepName(receipt.stepId),
                    at: receipt.at,
                    href: logLink(
                      runId,
                      history.status === 'fulfilled'
                        ? history.value.findLastIndex(
                            (event) =>
                              event.stepId === receipt.stepId &&
                              (event.reviewCompleted ||
                                event.reviewDeclined ||
                                event.gate === 'review'),
                          )
                        : undefined,
                    ),
                  });
                if (
                  item?.summary.status === 'failed' &&
                  !entries.some((entry) => entry.kind === 'Failure')
                )
                  entries.push({
                    kind: 'Failure',
                    title: stepName(item.stepId) ?? '실행 실패',
                    detail: item.note ?? undefined,
                    href: '#/runs/' + runId,
                  });
                const source = item?.summary.requestFiles?.handoff;
                if (source)
                  entries.push({
                    kind: 'Handoff',
                    title: '실행에 첨부한 인계 문서',
                    detail: source.file,
                    href: fileLink(source.runId, source.file),
                  });
                const handoff =
                  item?.summary.nextSessionId &&
                  !item.retention?.expired &&
                  item.results.at(-1);
                if (handoff)
                  entries.push({
                    kind: 'Handoff',
                    title: '회차 종료 시 인계 문서',
                    detail: handoff,
                    href: fileLink(runId, handoff),
                  });
                const first =
                  item &&
                  !item.retention?.expired &&
                  (position === 'next' ||
                    (position === 'current' &&
                      item.summary.previousSessionId)) &&
                  item.results[0];
                if (first)
                  entries.push({
                    kind: 'Handoff',
                    title:
                      position === 'next'
                        ? '다음 회차의 첫 결과'
                        : '현재 회차의 첫 결과',
                    detail: first,
                    href: fileLink(runId, first),
                  });
                return {
                  id: runId,
                  label,
                  entries,
                  partial: [view, notes, history].some(
                    (response) => response.status === 'rejected',
                  ),
                };
              })(),
            ]
          : [],
      ),
    ).then((items) => {
      if (!controller.signal.aborted) setSessions(items);
    });
    return () => controller.abort();
  }, [id, previousSessionId, nextSessionId, attempt, snapshot]);

  const filtered = sessions?.map((session) => ({
    ...session,
    entries: session.entries.filter(
      (entry) =>
        !query.trim() ||
        documentMatch(
          [entry.kind, entry.title, entry.detail, session.label].join(' '),
          query.trim(),
        ),
    ),
  }));
  return (
    <RunDetailDialog title="Jump to…" close={close} initialFocus={searchInput}>
      <SearchField
        inputRef={searchInput}
        label="Search run activity"
        query={query}
        setQuery={setQuery}
      />
      {!sessions && (
        <p className={styles.status} role="status">
          회차 기록을 읽는 중…
        </p>
      )}
      {sessions?.some((session) => session.partial) && (
        <p className={styles.status} role="alert">
          일부 기록을 읽지 못했습니다.{' '}
          <button
            type="button"
            onClick={() => {
              setSessions(undefined);
              retry(attempt + 1);
            }}
          >
            Retry
          </button>
        </p>
      )}
      {filtered && !filtered.some((session) => session.entries.length) && (
        <p className={styles.status} role="status">
          {query.trim()
            ? '일치하는 기록이 없습니다.'
            : '표시할 기록이 없습니다.'}
        </p>
      )}
      {filtered
        ?.filter((session) => session.entries.length)
        .map((session) => (
          <section key={session.id} className={styles.session}>
            <h3>{session.label}</h3>
            <ul className={styles.results} role="list">
              {session.entries.map((entry, index) => {
                const content = (
                  <>
                    <span className={styles.kind}>{entry.kind}</span>
                    <span>
                      <strong>{entry.title}</strong>
                      {entry.detail && (
                        <span className={styles.snippet}>{entry.detail}</span>
                      )}
                      {entry.at && (
                        <time dateTime={entry.at}>
                          {new Date(entry.at).toLocaleString('ko-KR')}
                        </time>
                      )}
                    </span>
                  </>
                );
                return (
                  <li key={index}>
                    {entry.href ? (
                      <a
                        className={styles.result}
                        href={entry.href}
                        onClick={close}
                      >
                        {content}
                        <ArrowUpRight size={16} aria-hidden="true" />
                      </a>
                    ) : (
                      <div className={styles.result}>{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
    </RunDetailDialog>
  );
}
