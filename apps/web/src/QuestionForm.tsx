import { NativeDialog } from './NativeDialog';
import { ArrowRight, Check, ListChecks } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { QuestionField, RunView } from '@studio/contracts';
import { ActionButton } from './ActionButton';
import styles from './QuestionForm.module.css';

const blank = (): QuestionField => ({
  prompt: '',
  kind: 'short',
  required: true,
  adaptive: false,
});
export function QuestionSetEditor({
  fields,
  save,
}: {
  fields: QuestionField[];
  save: (v: QuestionField[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<QuestionField[]>([]);
  const [preview, setPreview] = useState<number | null>(null);
  const previewId = useId();
  const invalid = rows.some(
    (f) =>
      !f.prompt.trim() ||
      (f.kind === 'choice' &&
        (!f.choices ||
          f.choices.length < 2 ||
          f.choices.length > 12 ||
          f.choices.some((c) => !c.trim() || c.trim().length > 100) ||
          new Set(f.choices.map((c) => c.trim())).size !== f.choices.length)),
  );
  const question = preview === null ? undefined : rows[preview];
  function patch(i: number, change: Partial<QuestionField>) {
    setRows(rows.map((v, j) => (j === i ? { ...v, ...change } : v)));
  }
  return (
    <>
      <ActionButton
        title="단계 실행 시 사용자에게 물어볼 질문 편집"
        aria-haspopup="dialog"
        onClick={() => {
          setPreview(null);
          setRows(fields.length ? fields : [blank()]);
          dialog.current?.showModal();
        }}
      >
        <ListChecks size={16} aria-hidden="true" />
        Edit form{fields.length ? ' · ' + fields.length : ''}
      </ActionButton>
      <NativeDialog
        className={styles.modal}
        aria-label="Question set"
        ref={dialog}
      >
        <h2>Question set</h2>
        <p>
          실행 중 이 단계에서 사용자에게 묻습니다. 답변은 이 단계의 작업 자료로
          전달됩니다.
        </p>
        {question && preview !== null ? (
          <div className={styles.interview}>
            <small>
              미리보기 · {preview + 1}/{rows.length} ·{' '}
              {question.required ? '필수' : '선택'} · 답변은 저장되지 않습니다.
            </small>
            <h3 id={previewId}>{question.prompt}</h3>
            {question.adaptive && preview > 0 && (
              <p>
                실행 중에는 앞 답변에 맞춰 질문이 달라질 수 있습니다. 여기서는
                작성한 기본 질문을 보여줍니다.
              </p>
            )}
            <FieldAnswer
              key={preview}
              gate={{
                id: previewId,
                form: { index: preview, field: question, total: rows.length },
              }}
              questionId={previewId}
              busy={false}
              preview
              submit={() =>
                setPreview(preview + 1 < rows.length ? preview + 1 : null)
              }
            />
            <button onClick={() => setPreview(null)}>Back to edit</button>
          </div>
        ) : (
          <>
            {rows.map((f, i) => (
              <fieldset key={i}>
                <legend>Question {i + 1}</legend>
                <label>
                  Question
                  <textarea
                    placeholder="예시  이번 보고서에서 가장 중요한 결정은 무엇인가요?"
                    rows={3}
                    maxLength={500}
                    value={f.prompt}
                    onChange={(e) => patch(i, { prompt: e.target.value })}
                  />
                </label>
                <label>
                  Answer type
                  <select
                    value={f.kind}
                    onChange={(e) =>
                      patch(i, {
                        kind: e.target.value as QuestionField['kind'],
                        choices:
                          e.target.value === 'choice' ? ['', ''] : undefined,
                      })
                    }
                  >
                    <option value="short">Short answer</option>
                    <option value="long">Paragraph</option>
                    <option value="choice">Single choice</option>
                  </select>
                </label>
                {f.kind === 'long' && (
                  <small>
                    함께 답할 항목은 질문 아래에 한 줄씩 ‘- ’로 적으세요.
                  </small>
                )}
                {f.kind === 'choice' && (
                  <label>
                    Options · one per line
                    <textarea
                      value={f.choices?.join('\n')}
                      onChange={(e) =>
                        patch(i, { choices: e.target.value.split('\n') })
                      }
                    />
                  </label>
                )}
                <label className={styles.option}>
                  <input
                    type="checkbox"
                    checked={f.required}
                    onChange={(e) => patch(i, { required: e.target.checked })}
                  />
                  Required
                </label>
                <label className={styles.option}>
                  <input
                    type="checkbox"
                    checked={f.adaptive}
                    onChange={(e) => patch(i, { adaptive: e.target.checked })}
                  />
                  Adapt to previous answers
                </label>
                {f.adaptive && (
                  <small>
                    {i === 0
                      ? '앞 답변이 있는 두 번째 질문부터 적용됩니다.'
                      : '예시 · 앞서 “모바일”을 선택했다면 모바일 화면의 불편을 묻습니다.'}
                  </small>
                )}
                <button
                  disabled={!i}
                  onClick={() => {
                    const next = rows.slice();
                    next.splice(i - 1, 0, ...next.splice(i, 1));
                    setRows(next);
                  }}
                >
                  Move up
                </button>
                <button onClick={() => setRows(rows.filter((_, j) => i !== j))}>
                  Remove
                </button>
              </fieldset>
            ))}
            <footer>
              <button
                disabled={rows.length >= 12}
                onClick={() => setRows([...rows, blank()])}
              >
                Add question
              </button>
              <button
                disabled={invalid || !rows.length}
                onClick={() => setPreview(0)}
              >
                Preview
              </button>
              <button onClick={() => dialog.current?.close()}>Cancel</button>
              <button
                disabled={invalid}
                onClick={() => {
                  save(rows);
                  dialog.current?.close();
                }}
              >
                Apply
              </button>
            </footer>
            {invalid && (
              <p role="status">
                질문을 입력하세요. 선택형에는 서로 다른 보기 2~12개가
                필요합니다.
              </p>
            )}
          </>
        )}
      </NativeDialog>
    </>
  );
}

function sectionParts(prompt: string) {
  const [title, ...items] = prompt.trim().split('\n');
  if (!title || !items.length || items.some((item) => !/^[-]\s+\S/.test(item)))
    return null;
  return {
    title,
    labels: items.map((item) => item.replace(/^[-]\s+/, '').trim()),
  };
}

function SectionAnswers({
  gate,
  preview = false,
  busy,
  submit,
  section,
}: {
  gate: Pick<NonNullable<RunView['gate']>, 'id' | 'form'>;
  preview?: boolean;
  busy: boolean;
  submit: (id: string, text: string) => void;
  section: NonNullable<ReturnType<typeof sectionParts>>;
}) {
  const { field, index, total } = gate.form!;
  const prefix = 'workplot.form.' + gate.id + '.';
  const [values, setValues] = useState(() =>
    section.labels.map((_, i) =>
      preview ? '' : (sessionStorage.getItem(prefix + i) ?? ''),
    ),
  );
  const answer = section.labels
    .map((label, i) => label + '\n' + (values[i]?.trim() || '응답 생략'))
    .join('\n\n');
  return (
    <>
      {section.labels.map((label, i) => (
        <label className={styles.sectionField} key={i}>
          <span>{label}</span>
          <textarea
            rows={2}
            value={values[i]}
            maxLength={4000}
            onChange={(e) => {
              const next = values.slice();
              next[i] = e.target.value;
              if (!preview) sessionStorage.setItem(prefix + i, e.target.value);
              setValues(next);
            }}
          />
        </label>
      ))}
      {answer.length > 4000 && (
        <p role="alert">전체 답변을 4,000자 이내로 줄여 주세요.</p>
      )}
      <footer>
        <button
          disabled={
            busy ||
            answer.length > 4000 ||
            (field.required && values.some((v) => !v.trim()))
          }
          onClick={() => submit(gate.id, answer)}
        >
          {index + 1 === total
            ? preview
              ? 'End preview'
              : 'Finish form'
            : 'Next'}
          {index + 1 === total ? (
            <Check size={16} aria-hidden="true" />
          ) : (
            <ArrowRight size={16} aria-hidden="true" />
          )}
        </button>
      </footer>
    </>
  );
}

function FieldAnswer({
  gate,
  preview = false,
  questionId,
  busy,
  submit,
}: {
  gate: Pick<NonNullable<RunView['gate']>, 'id' | 'form'>;
  preview?: boolean;
  questionId: string;
  busy: boolean;
  submit: (id: string, text: string) => void;
}) {
  const key = 'workplot.form.' + gate.id;
  const [value, setValue] = useState(() =>
    preview ? '' : (sessionStorage.getItem(key) ?? ''),
  );
  const { field, index, total } = gate.form!;
  const change = (v: string) => {
    setValue(v);
    if (!preview) sessionStorage.setItem(key, v);
  };
  const section = field.kind === 'long' && sectionParts(field.prompt);
  if (section)
    return (
      <SectionAnswers
        gate={gate}
        busy={busy}
        submit={submit}
        section={section}
        preview={preview}
      />
    );
  return (
    <>
      {field.kind === 'choice' ? (
        <fieldset aria-describedby={questionId}>
          <legend>Choose one</legend>
          {field.choices?.map((c) => (
            <label className={styles.option} key={c}>
              <input
                type="radio"
                name="form-choice"
                checked={value === c}
                onChange={() => change(c)}
              />
              {c}
            </label>
          ))}
        </fieldset>
      ) : field.kind === 'long' ? (
        <textarea
          aria-label="Your answer"
          aria-describedby={questionId}
          rows={4}
          maxLength={4000}
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      ) : (
        <input
          aria-label="Your answer"
          aria-describedby={questionId}
          maxLength={4000}
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      )}
      <footer>
        {!field.required && (
          <button disabled={busy} onClick={() => submit(gate.id, '응답 생략')}>
            Skip
          </button>
        )}
        <button
          disabled={busy || !value.trim()}
          onClick={() => submit(gate.id, value.trim())}
        >
          {index + 1 === total
            ? preview
              ? 'End preview'
              : 'Finish form'
            : 'Next'}
          {index + 1 === total ? (
            <Check size={16} aria-hidden="true" />
          ) : (
            <ArrowRight size={16} aria-hidden="true" />
          )}
        </button>
      </footer>
    </>
  );
}

export function RunQuestionAnswer({
  gateId,
  busy,
  submit,
}: {
  gateId: string;
  busy: boolean;
  submit: (id: string, answer: string) => void;
}) {
  const key = 'workplot.question.' + gateId;
  const [answer, setAnswer] = useState(() => sessionStorage.getItem(key) ?? '');
  return (
    <>
      <label>
        질문에 답하기
        <textarea
          rows={4}
          maxLength={4000}
          value={answer}
          onChange={(e) => {
            setAnswer(e.target.value);
            sessionStorage.setItem(key, e.target.value);
          }}
        />
      </label>
      <button
        disabled={busy || !answer.trim()}
        onClick={() => submit(gateId, answer)}
      >
        Send answer
      </button>
    </>
  );
}

export function RunQuestionForm({
  title,
  run,
  busy,
  submit,
}: {
  title: string;
  run: RunView;
  busy: boolean;
  submit: (id: string, text: string) => void;
}) {
  const gate = run.gate;
  const form = gate?.form;
  const heading = useRef<HTMLHeadingElement>(null);
  const questionId = useId();
  const submittedGate = useRef('');
  useEffect(() => {
    if (form && submittedGate.current && submittedGate.current !== gate?.id) {
      submittedGate.current = '';
      heading.current?.focus();
    }
  }, [gate?.id, form]);
  return (
    <section className={styles.sheet} aria-label="Interview form">
      <header className={styles.sheetHeader}>
        <div className={styles.formContext}>
          <span>
            <ListChecks size={17} aria-hidden="true" />
            {title}
          </span>
          {form && (
            <small>
              {form.index + 1} / {form.total}
            </small>
          )}
        </div>
        {gate && form && (
          <h2 id={questionId} ref={heading} tabIndex={-1}>
            {(form.field.kind === 'long' &&
              !form.field.adaptive &&
              sectionParts(form.field.prompt)?.title) ||
              gate.text}
          </h2>
        )}
        {form && (
          <progress
            aria-label="현재 질문"
            value={form.index + 1}
            max={form.total}
          />
        )}
      </header>
      {gate && form ? (
        <div className={styles.interview}>
          <FieldAnswer
            key={gate.id}
            questionId={questionId}
            gate={gate}
            busy={busy}
            submit={(id, text) => {
              submittedGate.current = id;
              submit(id, text);
            }}
          />
        </div>
      ) : (
        <p className={styles.loading} role="status">
          질문을 준비하고 있습니다…
        </p>
      )}
    </section>
  );
}
