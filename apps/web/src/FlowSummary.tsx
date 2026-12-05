import type { librarySchema, RunList } from '@studio/contracts';
import {
  Activity,
  BookOpen,
  CalendarDays,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleStop,
  Clock,
  CodeXml,
  FileCheck,
  Files,
  Folder,
  Layers,
  Loader,
  MessageSquareText,
  NotebookPen,
  RotateCw,
  ScanLine,
  Workflow,
} from 'lucide-react';
import styles from './FlowSummary.module.css';

type Row = RunList[number];

const motifs = [
  [/복구|실패|진단|recover|repair|failure/i, Activity, 'rose'],
  [/비교|compare|a\/b/i, Files, 'sand'],
  [/리서치|조사|research/i, Layers, 'rose'],
  [/화면|디자인|접근성|\b(?:ux|ui)\b|design/i, ScanLine, 'mint'],
  [/개발|코드|git|code/i, CodeXml, 'blue'],
  [/학습|훈련|시험|learn/i, BookOpen, 'sand'],
  [/주간|일정|달력|weekly|calendar/i, CalendarDays, 'mint'],
  [
    /문서|작성|글쓰기|노트|리포트|보고서|안내문|report|note/i,
    NotebookPen,
    'blue',
  ],
] as const;

export function FlowIcon({
  name,
  bare = false,
}: {
  name: string;
  bare?: boolean;
}) {
  const [, Icon, tone] =
    motifs.find(([pattern]) => pattern.test(name)) ??
    ([null, Workflow, 'mint'] as const);
  return (
    <span
      className={styles.motif}
      data-bare={bare}
      data-tone={tone}
      aria-hidden="true"
    >
      <Icon size={bare ? 16 : 17} strokeWidth={1.7} />
    </span>
  );
}

export function ProjectName({
  name,
  branch,
}: {
  name?: string | null;
  branch?: string | null;
}) {
  if (!name)
    return (
      <span className={styles.empty} aria-label="연결 프로젝트 없음">
        —
      </span>
    );
  return (
    <span className={styles.project}>
      <Folder size={14} aria-hidden="true" />
      <span title={name}>{name}</span>
      {branch && <small title={branch}>{branch}</small>}
    </span>
  );
}

const statusIcons = {
  queued: Clock,
  running: Loader,
  completed: CircleCheck,
  failed: CircleAlert,
  stopped: CircleStop,
  unknown: CircleHelp,
  waiting: Clock,
};

export const runLabels: Record<Row['status'], string> = {
  queued: '실행 준비 중',
  running: '실행 중',
  waiting: '사용자 확인 대기',
  completed: '완료',
  failed: '실패',
  stopped: '중단됨',
  unknown: '종료 상태 미확인',
};
export const waitingRunLabels = {
  question: { status: '답변 대기', action: 'Open question' },
  review: { status: '승인 대기', action: 'Open review' },
  unspecified: { status: runLabels.waiting, action: 'View pending step' },
};
export function pendingStatus(row: RunList[number]) {
  if (row.gateKind === 'review')
    return row.gateStartsNextSession ? '다음 회차 승인 대기' : '문서 승인 대기';
  return waitingRunLabels[row.gateKind ?? 'unspecified'].status;
}

export function RunStatus({ row }: { row: Row }) {
  const Icon = row.quotaRetryAt
    ? Clock
    : row.status !== 'waiting'
      ? statusIcons[row.status]
      : row.gateKind === 'question'
        ? MessageSquareText
        : row.gateKind === 'review'
          ? row.gateStartsNextSession
            ? RotateCw
            : FileCheck
          : Clock;
  return (
    <span
      className={styles.status}
      data-state={row.status}
      data-quota={!!row.quotaRetryAt}
      data-approval={
        row.status === 'waiting' &&
        row.gateKind === 'review' &&
        !row.quotaRetryAt
      }
    >
      <Icon size={15} aria-hidden="true" />
      <span>
        {row.quotaRetryAt
          ? '한도 대기'
          : row.status === 'waiting'
            ? pendingStatus(row)
            : runLabels[row.status]}
      </span>
    </span>
  );
}

export function RunProgress({ row }: { row: Row }) {
  if (!row.progress || row.status === 'unknown')
    return (
      <span className={styles.empty} aria-label="단계 정보 없음">
        —
      </span>
    );
  const { total, completed } = row.progress;
  return (
    <span
      className={styles.progress}
      role="img"
      aria-label={total + '단계 중 ' + completed + '단계 완료'}
      data-state={row.status}
      data-quota={!!row.quotaRetryAt}
    >
      <span className={styles.track} data-dense={total > 8} aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <i
            key={i}
            data-step={
              i < completed ? 'done' : i === completed ? 'current' : 'pending'
            }
          />
        ))}
      </span>
      <span aria-hidden="true">
        {completed} / {total}
      </span>
    </span>
  );
}

type Structure = ReturnType<typeof librarySchema.parse>[number]['structure'];
const kindLabels = {
  task: '작업',
  question: '질문',
  review: '검토',
  session: '다음 회차',
  linked: '연결된 플로우',
};

export function FlowStructure({ steps }: { steps: Structure }) {
  if (!steps)
    return (
      <span className={styles.empty} aria-label="단계 정보 없음">
        —
      </span>
    );
  const title =
    steps.length +
    '단계 · ' +
    steps.map((kind) => kindLabels[kind]).join(' → ');
  return (
    <span
      className={styles.track}
      data-dense={steps.length > 8}
      role="img"
      aria-label={title}
      title={title}
    >
      {steps.map((kind, i) => (
        <i key={i} data-kind={kind} />
      ))}
    </span>
  );
}

export function ProjectFilter({
  names,
  value,
  select,
  disabled,
}: {
  names: (string | null | undefined)[];
  value: string;
  select: (value: string) => void;
  disabled?: boolean;
}) {
  const projects = [
    ...new Set([...names, value].filter((name): name is string => !!name)),
  ].sort();
  if (!projects.length) return null;
  return (
    <label className={styles.projectFilter}>
      <Folder size={15} aria-hidden="true" />
      <select
        aria-label="Project filter"
        value={value}
        title={value || 'All projects'}
        disabled={disabled}
        onChange={(e) => select(e.target.value)}
      >
        <option value="">All projects</option>
        {projects.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
