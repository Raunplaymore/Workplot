import { useId, useState } from 'react';
import {
  ChevronRight,
  Clock3,
  FileText,
  Folder,
  FolderOpen,
  Search,
} from 'lucide-react';
import type { RunView, WorkflowDefinition } from '@studio/contracts';
import { IconButton } from './IconButton';
import styles from './RunDocuments.module.css';

export function RunDocuments({
  run,
  steps,
  selected,
  busy,
  open,
  search,
}: {
  run: RunView;
  steps: WorkflowDefinition['steps'];
  selected?: string;
  busy: boolean;
  open: (name: string, focusOnMobile: boolean) => void;
  search: () => void;
}) {
  const id = useId();
  const [opened, setOpened] = useState(true);
  const [folders, setFolders] = useState<Record<string, boolean>>({});
  const { results, stepId, quotaRetryAt, summary } = run;
  const live =
    summary.status === 'running' ||
    summary.status === 'waiting' ||
    !!quotaRetryAt;
  const pending = live && stepId && !results.includes(stepId + '.md');
  if (!results.length && !pending) return null;

  const authors = new Map(
    steps
      .filter((step) => step.kind === 'task')
      .map((step) => [step.id + '.md', step]),
  );
  const groups = new Map<string, { title: string; files: string[] }>();
  for (const file of results) {
    const author = authors.get(file);
    const key = author ? 'step:' + author.id : 'other';
    const group = groups.get(key);
    if (group) group.files.push(file);
    else
      groups.set(key, { title: author?.title || '기타 문서', files: [file] });
  }
  const defaultFile = selected ?? results.at(-1);
  const stage = steps.find((step) => step.id === stepId);
  const RootFolder = opened ? FolderOpen : Folder;
  return (
    <section className={styles.tree} aria-label="결과 문서 탐색">
      <div className={styles.header}>
        <button
          type="button"
          className={styles.root}
          aria-expanded={opened}
          aria-controls={id}
          onClick={() => setOpened(!opened)}
        >
          <ChevronRight
            className={styles.chevron}
            size={15}
            aria-hidden="true"
          />
          <RootFolder className={styles.folder} size={17} aria-hidden="true" />
          <span>Documents</span>
          <small className={styles.count}>{results.length}개</small>
        </button>
        {results.length > 0 && (
          <IconButton
            icon={Search}
            label="Search documents"
            aria-haspopup="dialog"
            className={styles.search}
            alignTip="end"
            onClick={search}
          />
        )}
      </div>
      <ul id={id} className={styles.children} hidden={!opened} role="list">
        {Array.from(groups, ([key, { title, files }], i) => {
          const containsSelected =
            selected !== undefined && files.includes(selected);
          const expanded = folders[key] ?? files.includes(defaultFile ?? '');
          const branchId = id + '-' + i;
          const GroupFolder = expanded ? FolderOpen : Folder;
          return (
            <li className={styles.branch} key={key}>
              <button
                type="button"
                className={styles.group}
                aria-expanded={expanded}
                aria-controls={branchId}
                data-selected={containsSelected && !expanded}
                onClick={() =>
                  setFolders((previous) => ({ ...previous, [key]: !expanded }))
                }
              >
                <ChevronRight
                  className={styles.chevron}
                  size={14}
                  aria-hidden="true"
                />
                <GroupFolder
                  className={styles.folder}
                  size={16}
                  aria-hidden="true"
                />
                <span>{title}</span>
                {files.length > 1 && (
                  <small className={styles.count}>{files.length}개</small>
                )}
              </button>
              <ul
                className={styles.children}
                id={branchId}
                hidden={!expanded}
                role="list"
              >
                {files.map((name) => (
                  <li key={name} className={styles.branch}>
                    <button
                      type="button"
                      className={styles.file}
                      title={name}
                      aria-pressed={selected === name}
                      aria-disabled={busy}
                      onClick={(event) => {
                        if (!busy) open(name, event.detail !== 0);
                      }}
                    >
                      <FileText size={16} aria-hidden="true" />
                      <span>{name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
        {pending && (
          <li className={styles.branch} aria-current="step">
            <div className={styles.pending}>
              <Clock3 size={16} aria-hidden="true" />
              <span>{stage?.title || stepId}</span>
              <small>
                {quotaRetryAt
                  ? '한도 대기'
                  : summary.status === 'waiting'
                    ? '사용자 확인 대기'
                    : '진행 중'}
              </small>
            </div>
          </li>
        )}
      </ul>
    </section>
  );
}
