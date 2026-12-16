import { NativeDialog } from './NativeDialog';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Columns2 } from 'lucide-react';
import { IconButton } from './IconButton';
import {
  resultPromptOriginSchema,
  workflowVersionSchema,
  type RunView,
  type ResultPromptOrigin,
  type WorkflowDefinition,
  type WorkflowVersion,
} from '@studio/contracts';
import { localRequest } from './local-request';
import dialogStyles from './DesignDocument.module.css';
import styles from './WorkflowStudio.module.css';
import comparisonStyles from './RunPromptComparison.module.css';

type Task = Extract<WorkflowDefinition['steps'][number], { kind: 'task' }>;

function SavedPrompt({
  runText,
  workflowId,
  stepId,
}: {
  workflowId: string;
  stepId: string;
  runText?: string;
}) {
  const [saved, setSaved] = useState<WorkflowVersion | null>();
  useEffect(() => {
    const controller = new AbortController();
    void localRequest(
      '/workflows/' + workflowId,
      'GET',
      undefined,
      controller.signal,
    )
      .then((response) => response.json())
      .then((value: unknown) => workflowVersionSchema.parse(value))
      .then((record) => {
        if (!controller.signal.aborted) setSaved(record);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSaved(null);
      });
    return () => controller.abort();
  }, [workflowId]);

  const task = saved?.definition.steps.find((step) => step.id === stepId);
  return (
    <section>
      <h3>Saved Prompt{saved && ' · v' + saved.version}</h3>
      {task?.kind === 'task' && !task.workflowRef ? (
        runText === task.instructions ? (
          <details>
            <summary>변경 없음 · 저장 원문 보기</summary>
            <pre>{task.instructions}</pre>
          </details>
        ) : (
          <>
            {runText !== undefined && <p>실행 당시와 지침이 다릅니다.</p>}
            <pre>{task.instructions}</pre>
          </>
        )
      ) : (
        <p role="status">
          {saved === undefined
            ? '최신 저장본을 불러오는 중…'
            : saved === null
              ? '최신 저장본을 읽을 수 없습니다.'
              : '최신 저장본에서 이 노드의 프롬프트를 찾을 수 없습니다.'}
        </p>
      )}
    </section>
  );
}

function RuleResults({
  feedback,
  runId,
  version,
}: {
  feedback: NonNullable<RunView['ruleOrigin']>;
  runId: string;
  version: number;
}) {
  const [outputs, setOutputs] = useState<string[] | null>();
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all(
      [feedback.runId, runId].map(async (id) => {
        const res = await localRequest(
          '/runs/' +
            id +
            '/results/' +
            encodeURIComponent(feedback.file) +
            '/reviews',
          'GET',
          undefined,
          controller.signal,
        );
        const data = await res.json();
        if (typeof data.original !== 'string') throw Error('missing result');
        return data.original as string;
      }),
    )
      .then((values) => {
        if (!controller.signal.aborted) setOutputs(values);
      })
      .catch(() => {
        if (!controller.signal.aborted) setOutputs(null);
      });
    return () => controller.abort();
  }, [feedback.runId, runId, feedback.file]);
  return (
    <section className={comparisonStyles.evidence}>
      <h3>적용한 규칙 · v{version}</h3>
      <p>{feedback.rule}</p>
      <small>
        {feedback.sameMaterial
          ? '원문 자료 동일'
          : '원문 자료 변경 · 규칙의 효과만 분리할 수 없습니다'}{' '}
        · 사용자 수정 전 AI 원문
      </small>
      {outputs ? (
        <>
          <div className={comparisonStyles.prompts}>
            {outputs.map((text, i) => (
              <section key={i}>
                <h3>
                  {i ? '적용 후' : '적용 전'} · v
                  {i ? version : feedback.version}
                </h3>
                <pre>{text}</pre>
              </section>
            ))}
          </div>
          <small>
            {outputs[0] === outputs[1]
              ? '두 결과가 같습니다.'
              : '내용이 달라졌습니다. 원문과 대조해 판단하세요.'}{' '}
            <a
              href={
                '#/runs/' +
                feedback.runId +
                '?file=' +
                encodeURIComponent(feedback.file)
              }
            >
              Open previous run
            </a>
          </small>
        </>
      ) : (
        <p role="status">
          {outputs === null
            ? '이전 결과 또는 현재 결과를 읽을 수 없어 비교할 수 없습니다.'
            : '원문을 불러오는 중…'}
        </p>
      )}
    </section>
  );
}
export function RunPromptComparison({
  workflowId,
  runId,
  runVersion,
  sourceKind,
  step,
  file,
  result,
  feedback,
}: {
  feedback?: RunView['ruleOrigin'];
  workflowId: string;
  runId: string;
  runVersion: number;
  sourceKind: 'direct' | 'inherited' | 'linked';
  step: Task;
  file: string;
  result: string;
}) {
  const [compareRule, setCompareRule] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [open, setOpen] = useState(false);
  const [origin, setOrigin] = useState<ResultPromptOrigin | null>();
  useEffect(() => {
    if (!open || sourceKind === 'direct') return;
    const controller = new AbortController();
    void localRequest(
      '/runs/' +
        runId +
        '/results/' +
        encodeURIComponent(file) +
        '/prompt-origin',
      'GET',
      undefined,
      controller.signal,
    )
      .then((response) => response.json())
      .then((value: unknown) => resultPromptOriginSchema.parse(value))
      .then((value) => {
        if (!controller.signal.aborted) setOrigin(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setOrigin(null);
      });
    return () => controller.abort();
  }, [open, sourceKind, runId, file]);

  const source: ResultPromptOrigin | null | undefined =
    sourceKind !== 'direct'
      ? origin
      : {
          runId,
          version: runVersion,
          stepId: step.id,
          instructions: step.instructions,
        };
  function close() {
    dialog.current?.close();
    setOpen(false);
    setCompareRule(false);
    setOrigin(undefined);
    if (!compareRule) trigger.current?.focus();
  }
  return (
    <>
      {feedback && (
        <button
          type="button"
          className={comparisonStyles.rule}
          aria-haspopup="dialog"
          onClick={() => {
            setCompareRule(true);
            dialog.current?.showModal();
            setOpen(true);
          }}
        >
          Compare v{feedback.version} → v{runVersion}
        </button>
      )}
      <IconButton
        icon={Columns2}
        label="Compare prompts"
        ref={trigger}
        alignTip="end"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          setOpen(true);
        }}
      />
      {createPortal(
        <NativeDialog
          ref={dialog}
          className={
            compareRule
              ? dialogStyles.dialog + ' ' + comparisonStyles.compact
              : dialogStyles.dialog
          }
          aria-labelledby={heading}
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
        >
          <header>
            <h2 id={heading}>
              {compareRule
                ? 'Rule comparison'
                : 'Compare · 실행 지침과 최신 저장본'}
            </h2>
            <button
              type="button"
              className={styles.compareLink}
              autoFocus
              onClick={close}
            >
              Close
            </button>
          </header>
          {open && (
            <div
              className={comparisonStyles.reader}
              role="region"
              aria-label={step.title + ' · ' + file}
              tabIndex={0}
            >
              {compareRule && feedback ? (
                <RuleResults
                  feedback={feedback}
                  runId={runId}
                  version={runVersion}
                />
              ) : (
                <>
                  <div className={comparisonStyles.prompts}>
                    <section>
                      <h3>Run Prompt{source && ' · v' + source.version}</h3>
                      {source ? (
                        <pre>{source.instructions}</pre>
                      ) : (
                        <p role="status">
                          {source === null
                            ? '생성 실행의 프롬프트를 확인할 수 없습니다.'
                            : '생성 실행의 프롬프트를 불러오는 중…'}
                        </p>
                      )}
                    </section>
                    {(source || sourceKind !== 'linked') && (
                      <SavedPrompt
                        runText={source?.instructions}
                        workflowId={source?.workflowId ?? workflowId}
                        stepId={source?.stepId ?? step.id}
                      />
                    )}
                  </div>
                  <section className={comparisonStyles.result}>
                    <h3>Result · {file}</h3>
                    {(source || sourceKind === 'inherited') && (
                      <details className={comparisonStyles.source}>
                        <summary>Source</summary>
                        <dl>
                          {(sourceKind === 'inherited' ||
                            (source && source.runId !== runId)) && (
                            <>
                              <dt>Current Run</dt>
                              <dd>{runId}</dd>
                            </>
                          )}
                          {source && (
                            <>
                              <dt>Origin Run</dt>
                              <dd>{source.runId}</dd>
                              <dt>Origin Node</dt>
                              <dd>{source.stepId}</dd>
                            </>
                          )}
                        </dl>
                      </details>
                    )}
                    <pre>{result}</pre>
                  </section>
                </>
              )}
            </div>
          )}
        </NativeDialog>,
        document.body,
      )}
    </>
  );
}
