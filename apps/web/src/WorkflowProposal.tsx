import { WorkflowComposer } from './WorkflowComposer';
import { useEffect, useRef, useState } from 'react';
import {
  matchResultSchema,
  requiredInputFields,
  type WorkflowMatch,
  type DesignSkill,
  type DesignSkillRef,
  proposalResponseSchema,
  workflowPlan,
  type WorkflowDefinition,
  type ClarificationTurn,
} from '@studio/contracts';
import { localJson } from './local-request';
import styles from './WorkflowStudio.module.css';

export function WorkflowProposal({
  base,
  guidedSave,
  reuse,
  disabled = false,
  chatDisabled = disabled,
  propose,
  apply,
  close: onClose,
  selectedStep,
  reviewFlow,
}: {
  base: WorkflowDefinition | null;
  disabled?: boolean;
  chatDisabled?: boolean;
  reuse?: (
    match: WorkflowMatch,
    signal: AbortSignal,
    goal: string,
  ) => Promise<void>;
  guidedSave?: (definition: WorkflowDefinition) => Promise<void>;
  propose: (
    request: string,
    signal: AbortSignal,
    turns: ClarificationTurn[],
    skill?: DesignSkillRef,
    previous?: WorkflowDefinition,
  ) => Promise<unknown>;
  apply: (definition: WorkflowDefinition) => void;
  close: () => void;
  selectedStep?: { title: string; submit: (text: string) => void };
  reviewFlow?: (text: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  function close() {
    dialog.current?.close();
    onClose();
  }
  const active = useRef<AbortController | null>(null);
  const [previewOpen, setPreviewOpen] = useState(!base);
  const [request, setRequest] = useState(() =>
    reuse ? (sessionStorage.getItem('workplot.searchGoal') ?? '') : '',
  );
  const guided = !!reuse;
  useEffect(() => {
    if (guided) sessionStorage.setItem('workplot.searchGoal', request);
  }, [guided, request]);
  const [match, setMatch] = useState<WorkflowMatch | null>(null);
  const [searching, setSearching] = useState(false);
  const [noMatch, setNoMatch] = useState(false);
  const [skill, setSkill] = useState<DesignSkill | null>(null);
  const [source, setSource] = useState('');
  const saving = useRef(false);
  const [candidate, setCandidate] = useState<WorkflowDefinition | null>(null);
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<ClarificationTurn[]>([]);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const answerField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (question && !busy) answerField.current?.focus();
  }, [question, busy]);
  const [revising, setRevising] = useState(false);
  const [revision, setRevision] = useState('');
  const [sentRevisions, setSentRevisions] = useState<string[]>([]);
  const [revisionTurns, setRevisionTurns] = useState<ClarificationTurn[]>([]);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (previewOpen) dialog.current?.showModal();
  }, [previewOpen]);
  useEffect(() => () => active.current?.abort(), []);
  async function saveCandidate() {
    if (!guidedSave || !candidate || !source.trim() || saving.current) return;
    saving.current = true;
    setBusy(true);
    setNotice('');
    try {
      await guidedSave({ ...candidate, input: source.trim() });
    } catch (e) {
      setNotice(e instanceof Error ? e.message : '흐름을 저장하지 못했습니다.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function selectMatch() {
    if (!reuse || !match || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setNotice('');
    try {
      await reuse(match, controller.signal, request);
    } catch (error) {
      if (!controller.signal.aborted)
        setNotice(
          error instanceof Error
            ? error.message
            : '저장된 흐름을 열 수 없습니다.',
        );
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function generate(
    instruction = revising ? revision : request,
    designNew = false,
  ) {
    if (active.current || !instruction.trim() || (question && !answer.trim()))
      return;
    const priorTurns = revising ? revisionTurns : turns;
    const context = question
      ? [...priorTurns, { question, answer: answer.trim() }]
      : priorTurns;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setNotice('');
    try {
      if (!revising && reuse && !context.length && !designNew) {
        setNoMatch(false);
        setSearching(true);

        const { match: found } = await localJson(
          matchResultSchema,
          '/workflow-matches',
          'POST',
          { goal: instruction },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setSearching(false);
        if (found) {
          setMatch(found);
          return;
        }
        setNoMatch(true);
      }
      const result = proposalResponseSchema.parse(
        await propose(
          instruction,
          controller.signal,
          context,
          skill ? { id: skill.id, digest: skill.digest } : undefined,
          revising ? (candidate ?? undefined) : undefined,
        ),
      );
      if (controller.signal.aborted) return;
      setMatch(null);
      if (revising) setRevisionTurns(context);
      else setTurns(context);
      setAnswer('');
      setQuestion(result.kind === 'question' ? result.text : '');
      if (result.kind === 'proposal') {
        setCandidate(result.definition);
        if (revising) {
          setSentRevisions([...sentRevisions, instruction]);
          setRevising(false);
          setRevision('');
          setRevisionTurns([]);
        }
      }
    } catch (error) {
      if (!controller.signal.aborted)
        setNotice(
          error instanceof Error ? error.message : '변경안을 만들 수 없습니다.',
        );
    } finally {
      active.current = null;
      if (!controller.signal.aborted) {
        setSearching(false);
        setBusy(false);
      }
    }
  }
  const renderClarifications = (items: typeof turns) =>
    items.map((turn, index) => (
      <div key={index} className={styles.clarification}>
        <strong>AI 질문</strong>
        <p>{turn.question}</p>
        <strong>내 답변</strong>
        <p>{turn.answer}</p>
      </div>
    ));
  if (base && !previewOpen) {
    return (
      <WorkflowComposer
        base={base}
        selectedStep={selectedStep}
        reviewFlow={reviewFlow}
        disabled={disabled}
        chatDisabled={chatDisabled}
        value={request}
        change={setRequest}
        skill={skill}
        selectSkill={setSkill}
        submit={(text) => {
          setRequest(text);
          setPreviewOpen(true);
          void generate(text);
        }}
      />
    );
  }
  const original = base ? workflowPlan(base).steps : [];
  const steps = candidate ? workflowPlan(candidate).steps : original;
  const changes: { title: string; text: string }[] = [];
  if (base && candidate) {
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
  return (
    <dialog
      ref={dialog}
      className={styles.proposal}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving.current) close();
      }}
      aria-labelledby="proposal-heading"
    >
      <h2 id="proposal-heading">
        {base
          ? candidate
            ? '변경안 미리보기'
            : '말로 플로우 수정'
          : candidate
            ? candidate.name
            : guidedSave
              ? 'Find a Flow'
              : 'Create flow from goal'}
      </h2>
      {skill && <small>선택한 스킬 · {skill.title}</small>}
      {guidedSave && !candidate && (
        <p>
          원하는 문서를 한 문장으로 적으세요. Flows에서 맞는 플로우를 먼저 찾고,
          없으면 새 흐름을 설계합니다.
        </p>
      )}
      {candidate ? (
        <section className={styles.userRequest} aria-label="내 요청">
          <h3>내 요청</h3>
          <p>{request}</p>
          {sentRevisions.map((text, i) => (
            <p key={i}>
              <strong>수정 요청 {i + 1}</strong>
              <br />
              {text}
            </p>
          ))}
        </section>
      ) : (
        <label>
          {base ? '변경 요청' : '업무 목표'}
          <textarea
            value={request}
            disabled={busy || !!candidate || !!question || !!match}
            maxLength={base ? 2000 : 1000}
            rows={2}
            autoFocus
            placeholder={
              base
                ? '어떤 단계를 추가하고 어떤 문서를 전달할까요?'
                : '어떤 결과를 만들고 언제 직접 확인하고 싶으세요?'
            }
            onChange={(e) => setRequest(e.target.value)}
          />
        </label>
      )}
      {noMatch && <p>목표에 맞는 저장 흐름이 없어 새 흐름을 설계합니다.</p>}
      {match && (
        <section aria-label="추천 플로우" className={styles.clarification}>
          <small>Flows · v{match.version}</small>
          <h3>{match.name}</h3>
          <p>{match.reason}</p>
        </section>
      )}
      {renderClarifications(turns)}
      {revising && (
        <label>
          수정 요청 내용
          <textarea
            autoFocus
            rows={2}
            maxLength={2000}
            value={revision}
            disabled={busy || !!question}
            placeholder="이 제안에서 바꿀 내용을 적어 주세요"
            onChange={(e) => setRevision(e.target.value)}
          />
        </label>
      )}
      {revising && renderClarifications(revisionTurns)}
      {question && (
        <div className={styles.clarification}>
          <p id="workflow-clarification">
            <strong>{question}</strong>
          </p>
          <label>
            내 답변
            <textarea
              ref={answerField}
              aria-describedby="workflow-clarification"
              rows={2}
              maxLength={1000}
              value={answer}
              disabled={busy}
              onChange={(event) => setAnswer(event.target.value)}
            />
          </label>
        </div>
      )}
      <section aria-label={candidate ? 'AI 변경 제안' : '현재 플로우'}>
        {candidate && <h3>AI 변경 제안</h3>}
        {candidate && base && (
          <ul className={styles.changeSummary}>
            {steps
              .filter((s) => !original.some((o) => o.id === s.id))
              .map((s) => (
                <li key={s.id}>단계 추가 · {s.title}</li>
              ))}
          </ul>
        )}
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
                      id="proposal-arrow"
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
                      markerEnd="url(#proposal-arrow)"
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
                  const task = (candidate ?? base)?.steps.find(
                    (step) => step.id === s.id,
                  );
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
                            : 'Codex 작업'}
                      </small>
                      <strong>{s.title}</strong>
                      {bound && (
                        <small
                          title={bound.title}
                          className={styles.boundSkill}
                        >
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
        {candidate && (
          <ul aria-label="문서 연결 변경">
            {steps
              .filter(
                (s) =>
                  s.kind === 'task' &&
                  JSON.stringify(s.inputs) !==
                    JSON.stringify(original.find((o) => o.id === s.id)?.inputs),
              )
              .map((s) => (
                <li key={s.id}>
                  <strong>{s.title}</strong> ←{' '}
                  {s.inputs
                    .map((id) => steps.find((o) => o.id === id)?.title)
                    .join(' + ') || '원본 자료'}
                </li>
              ))}
          </ul>
        )}
        {changes.map(({ title, text }, i) => (
          <details key={i} className={styles.changedInstruction}>
            <summary>{title}</summary>
            <p>{text}</p>
          </details>
        ))}
      </section>
      {guidedSave && candidate && (
        <fieldset>
          <legend>문서에 사용할 원본 자료</legend>
          <label>
            원본 자료
            <textarea
              value={source}
              disabled={busy}
              onChange={(e) => setSource(e.target.value)}
              maxLength={8000}
              rows={3}
              placeholder="이번 업무에 사용할 원본 자료를 입력하세요."
            />
          </label>
          {requiredInputFields(candidate).includes('매장명') && (
            <button
              type="button"
              disabled={busy || !!source.trim()}
              onClick={() =>
                setSource(
                  '가상 매장 모퉁이서점. 주소는 느티로 12, 영업시간은 10:00–18:00, 취급 품목은 독립출판물입니다.',
                )
              }
            >
              Try sample store data
            </button>
          )}
        </fieldset>
      )}
      <p role="status">
        {notice ||
          (busy
            ? saving.current
              ? '흐름을 저장하고 있습니다.'
              : searching
                ? 'Flows에서 맞는 플로우를 찾고 있습니다.'
                : '요청을 처리하고 있습니다.'
            : candidate
              ? guidedSave
                ? '저장한 뒤 편집기에서 실행할 수 있습니다.'
                : '적용하면 편집기에 반영됩니다. 저장과 업무 실행은 별도입니다.'
              : '')}
      </p>
      <footer>
        {match ? (
          <>
            <button
              className={styles.primary}
              disabled={busy}
              onClick={() => void selectMatch()}
            >
              Use this flow
            </button>
            <button
              disabled={busy}
              onClick={() => void generate(request, true)}
            >
              Design new flow
            </button>
          </>
        ) : revising ? (
          <>
            <button
              className={styles.primary}
              disabled={
                busy || !revision.trim() || (!!question && !answer.trim())
              }
              onClick={() => void generate()}
            >
              {question ? 'Send answer' : 'Request again'}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                setRevising(false);
                setRevision('');
                setRevisionTurns([]);
                setQuestion('');
                setAnswer('');
                setNotice('');
              }}
            >
              Cancel revision request
            </button>
          </>
        ) : candidate ? (
          <>
            <button
              disabled={busy}
              onClick={() => {
                setNotice('');
                setRevising(true);
              }}
            >
              Request revision
            </button>
            <button
              className={styles.primary}
              disabled={busy || (!!guidedSave && !source.trim())}
              onClick={() =>
                guidedSave ? void saveCandidate() : apply(candidate)
              }
            >
              {guidedSave
                ? 'Save flow'
                : base
                  ? 'Apply changes'
                  : 'Apply new flow'}
            </button>
          </>
        ) : (
          <button
            className={styles.primary}
            disabled={busy || !request.trim() || (!!question && !answer.trim())}
            onClick={() => void generate()}
          >
            {question
              ? 'Send answer'
              : base
                ? 'Propose changes'
                : reuse
                  ? 'Find flow'
                  : 'Generate design'}
          </button>
        )}
        <button disabled={saving.current} onClick={close}>
          Cancel
        </button>
      </footer>
    </dialog>
  );
}
