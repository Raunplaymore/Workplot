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
  function patch(i: number, change: Partial<QuestionField>) {
    setRows(rows.map((v, j) => (j === i ? { ...v, ...change } : v)));
  }
  return (
    <>
      <ActionButton
        aria-haspopup="dialog"
        onClick={() => {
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
        {rows.map((f, i) => (
          <fieldset key={i}>
            <legend>Question {i + 1}</legend>
            <label>
              Question
              <textarea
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
                    choices: e.target.value === 'choice' ? ['', ''] : undefined,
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
          <button onClick={() => dialog.current?.close()}>Cancel</button>
          <button
            disabled={rows.some(
              (f) =>
                !f.prompt.trim() ||
                (f.kind === 'choice' &&
                  (!f.choices ||
                    f.choices.length < 2 ||
                    f.choices.length > 12 ||
                    f.choices.some((c) => !c.trim() || c.trim().length > 100) ||
                    new Set(f.choices.map((c) => c.trim())).size !==
                      f.choices.length)),
            )}
            onClick={() => {
              save(rows);
              dialog.current?.close();
            }}
          >
            Apply
          </button>
        </footer>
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
  busy,
  submit,
  section,
}: {
  gate: NonNullable<RunView['gate']>;
  busy: boolean;
  submit: (id: string, text: string) => void;
  section: NonNullable<ReturnType<typeof sectionParts>>;
}) {
  const { field, index, total } = gate.form!;
  const prefix = 'workplot.form.' + gate.id + '.';
  const [values, setValues] = useState(() =>
    section.labels.map((_, i) => sessionStorage.getItem(prefix + i) ?? ''),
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
              sessionStorage.setItem(prefix + i, e.target.value);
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
          {index + 1 === total ? 'Finish form' : 'Next'}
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
  questionId,
  busy,
  submit,
}: {
  gate: NonNullable<RunView['gate']>;
  questionId: string;
  busy: boolean;
  submit: (id: string, text: string) => void;
}) {
  const key = 'workplot.form.' + gate.id;
  const [value, setValue] = useState(() => sessionStorage.getItem(key) ?? '');
  const { field, index, total } = gate.form!;
  const change = (v: string) => {
    setValue(v);
    sessionStorage.setItem(key, v);
  };
  const section = field.kind === 'long' && sectionParts(field.prompt);
  if (section)
    return (
      <SectionAnswers
        gate={gate}
        busy={busy}
        submit={submit}
        section={section}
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
          {index + 1 === total ? 'Finish form' : 'Next'}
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
