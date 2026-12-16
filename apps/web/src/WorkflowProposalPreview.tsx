import { useId } from 'react';
import { workflowPlan, type WorkflowDefinition } from '@studio/contracts';
import styles from './WorkflowStudio.module.css';
import chatStyles from './EditorChat.module.css';

export function WorkflowProposalPreview({
  base,
  candidate,
}: {
  base?: WorkflowDefinition;
  candidate: WorkflowDefinition;
}) {
  const arrow = useId();
  const original = base ? workflowPlan(base).steps : [];
  const steps = workflowPlan(candidate).steps;
  const changes: { title: string; text: string }[] = [];
  if (base) {
    for (const old of original) {
      if (!steps.some((step) => step.id === old.id)) {
        changes.push({
          title: '삭제 · ' + old.title,
          text:
            old.kind === 'review'
              ? '이 단계의 사용자 승인이 흐름에서 빠집니다.'
              : '이 단계와 이 단계가 전달하던 결과 문서 연결이 흐름에서 빠집니다.',
        });
      }
    }
    if (candidate.goal && base.goal !== candidate.goal)
      changes.push({ title: '업무 목표', text: candidate.goal });
    if (candidate.doneWhen && base.doneWhen !== candidate.doneWhen)
      changes.push({ title: '완료 기준', text: candidate.doneWhen });
    for (const s of candidate.steps) {
      const old = base.steps.find((o) => o.id === s.id);
      if (
        s.kind === 'task' &&
        s.improvementRoutes &&
        (old?.kind !== 'task' ||
          JSON.stringify(old.improvementRoutes) !==
            JSON.stringify(s.improvementRoutes))
      ) {
        changes.push(
          {
            title: s.title + ' · 화면 개선 경로',
            text: s.improvementRoutes.screen,
          },
          {
            title: s.title + ' · 기능 개선 경로',
            text: s.improvementRoutes.feature,
          },
        );
      }
      if (
        s.kind === 'task' &&
        s.codexSkill &&
        (old?.kind !== 'task' ||
          old.codexSkill?.id !== s.codexSkill.id ||
          old.codexSkill?.digest !== s.codexSkill.digest)
      )
        changes.push({
          title: s.title + ' · 실행 스킬',
          text: '$' + s.codexSkill.title,
        });
      if (
        s.kind === 'task' &&
        (old?.kind !== 'task' || s.instructions !== old.instructions)
      )
        changes.push({ title: s.title + ' · 작업 지침', text: s.instructions });
    }
  }
  const width = 140;
  const nodeHeight = 58;
  const top = 12;
  const bottom = top + nodeHeight;
  const gap = 30;
  const stride = width + gap;
  const transfers = steps.flatMap((step, to) =>
    step.kind === 'task'
      ? step.inputs.map((id) => ({
          from: steps.findIndex((s) => s.id === id),
          to,
        }))
      : [],
  );
  const lane = (from: number, to: number) => bottom + 22 + 16 * (to - from);
  const height = Math.max(
    bottom + 12,
    ...transfers.map((edge) => lane(edge.from, edge.to) + 12),
  );
  const connections = steps.filter(
    (step) =>
      step.kind === 'task' &&
      JSON.stringify(step.inputs) !==
        JSON.stringify(original.find((old) => old.id === step.id)?.inputs),
  );
  const summary = [
    ...steps
      .filter((step) => !original.some((old) => old.id === step.id))
      .map((step) => '단계 추가 · ' + step.title),
    ...changes.map((change) => change.title),
    ...connections
      .filter((step) => original.some((old) => old.id === step.id))
      .map((step) => step.title + ' · 전달 문서'),
  ];
  if (
    base &&
    JSON.stringify(steps.map((step) => step.id)) !==
      JSON.stringify(original.map((step) => step.id)) &&
    !steps.some((step) => !original.some((old) => old.id === step.id)) &&
    steps.length === original.length
  )
    summary.push('실행 순서 변경');
  const content = (
    <section aria-label="AI 변경 제안">
      {steps.length > 0 && (
        <>
          <div className={styles.wireKey}>
            <span>실행 순서</span>
            <span>전달 문서</span>
          </div>
          <div className={styles.proposalScroll} aria-label="변경안 와이어">
            <div
              style={{
                width: steps.length * stride - gap + 16,
                height,
                position: 'relative',
              }}
            >
              <svg width="100%" height={height} aria-hidden="true">
                <defs>
                  <marker
                    id={arrow}
                    markerWidth="7"
                    markerHeight="7"
                    refX="6"
                    refY="3"
                    orient="auto"
                  >
                    <path
                      d="M0 0 L6 3 L0 6"
                      fill="none"
                      stroke="light-dark(#3c5148, var(--wire))"
                    />
                  </marker>
                </defs>
                {steps.slice(1).map((s, i) => (
                  <path
                    key={s.id}
                    stroke="light-dark(#3c5148, var(--wire))"
                    strokeWidth="2"
                    markerEnd={`url(#${arrow})`}
                    d={`M ${8 + i * stride + width} ${top + nodeHeight / 2} h ${gap - 3}`}
                  />
                ))}
                {transfers.map(({ from, to }) => (
                  <path
                    key={from + '-' + to}
                    stroke="var(--document-wire)"
                    strokeDasharray="5 4"
                    fill="none"
                    d={`M ${8 + from * stride + width * 0.65} ${bottom} V ${lane(from, to)} H ${8 + to * stride + width * 0.35} V ${bottom}`}
                  />
                ))}
              </svg>
              {steps.map((s, i) => {
                const task = candidate.steps.find((step) => step.id === s.id);
                const bound =
                  task?.kind === 'task' ? task.codexSkill : undefined;
                const added = !!base && !original.some((o) => o.id === s.id);
                return (
                  <div
                    className={styles.proposedNode}
                    key={s.id}
                    data-added={added}
                    style={{
                      top,
                      left: 8 + i * stride,
                      width,
                      height: nodeHeight,
                    }}
                  >
                    <small>
                      {added ? '추가 · ' : ''}
                      {s.kind === 'review'
                        ? '사용자 승인'
                        : task?.kind === 'task' && task.improvementRoutes
                          ? '개선 분기'
                          : task?.kind === 'task' && task.agent === 'claude'
                            ? 'Claude Code 작업'
                            : 'Codex 작업'}
                    </small>
                    <strong>{s.title}</strong>
                    {bound && (
                      <small title={bound.title} className={styles.boundSkill}>
                        ${bound.title}
                      </small>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
      {
        <ul aria-label="문서 연결 변경">
          {connections.map((s) => (
            <li key={s.id}>
              <strong>{s.title}</strong> ←{' '}
              {s.inputs
                .map((id) => steps.find((o) => o.id === id)?.title)
                .join(' + ') || '원본 자료'}
            </li>
          ))}
        </ul>
      }
      {changes.map(({ title, text }, i) => (
        <details key={i} className={styles.changedInstruction}>
          <summary>{title}</summary>
          <p>{text}</p>
        </details>
      ))}
    </section>
  );
  return base ? (
    <>
      {summary.length > 0 && (
        <ul className={chatStyles.summary}>
          {summary.slice(0, 3).map((entry, index) => (
            <li key={index}>{entry}</li>
          ))}
          {summary.length > 3 && <li>외 {summary.length - 3}건</li>}
        </ul>
      )}
      <details className={chatStyles.preview}>
        <summary>View changes</summary>
        {content}
      </details>
    </>
  ) : (
    content
  );
}
