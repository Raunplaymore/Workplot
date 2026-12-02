import { useId, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  FilePenLine,
  Send,
  X,
} from 'lucide-react';
import { IconButton } from './IconButton';
import { MarkdownDocument } from './MarkdownDocument';
import { writeWorksheet, type Worksheet } from './worksheet';
import styles from './QuestionForm.module.css';

type Props = {
  sheet: Worksheet;
  text: string;
  gateId: string;
  instructions: string;
  busy: boolean;
  submit: (text: string, done: () => void) => void;
  edit: () => void;
  decline: () => void;
};

export function DocumentWorksheet({
  sheet,
  text,
  gateId,
  instructions,
  busy,
  submit,
  edit,
  decline,
}: Props) {
  const storageKey = 'workplot.worksheet.' + gateId;
  const [answers, setAnswers] = useState<string[][]>(() => {
    let draft: { original?: string; answers?: unknown[][] } | null = null;
    try {
      draft = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
    } catch {
      /* Storage can be unavailable. */
    }
    return sheet.rows.map((row, i) =>
      row.parts.map((_, j) => {
        const answer = draft?.original === text && draft.answers?.[i]?.[j];
        return typeof answer === 'string' ? answer : '';
      }),
    );
  });
  const [checking, setChecking] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const reference = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const complete = answers.filter((row) =>
    row.every((value) => value.trim()),
  ).length;
  const result = writeWorksheet(text, sheet, answers);
  function update(row: number, column: number, value: string) {
    const next = answers.map((values, i) =>
      i === row ? values.map((v, j) => (j === column ? value : v)) : values,
    );
    setAnswers(next);
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ original: text, answers: next }),
      );
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
  }
  function review(value: boolean) {
    setChecking(value);
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'start' });
    });
  }
  return (
    <section className={styles.sheet} aria-labelledby={titleId}>
      <header className={styles.sheetHeader}>
        <div className={styles.formContext}>
          <span>
            <FilePenLine size={16} aria-hidden="true" />
            {sheet.heading}
          </span>
          <IconButton
            icon={BookOpen}
            label="View brief"
            alignTip="end"
            onClick={() => reference.current?.showModal()}
          />
        </div>
        <h2 ref={heading} tabIndex={-1} id={titleId}>
          {checking ? '제출할 답안 확인' : sheet.title}
        </h2>
        {!checking && sheet.guide && (
          <p className={styles.guide}>{sheet.guide}</p>
        )}
        <div className={styles.progressLine}>
          <span>{checking ? '제출 전 확인' : '답안 작성'}</span>
          <span>
            {complete} / {sheet.rows.length} 항목
          </span>
        </div>
        <progress
          aria-label="작성한 항목"
          max={sheet.rows.length}
          value={complete}
        />
      </header>
      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || complete !== sheet.rows.length || result.length > 128000)
            return;
          if (!checking) {
            review(true);
            return;
          }
          submit(result, () => {
            try {
              sessionStorage.removeItem(storageKey);
            } catch {
              /* Optional draft. */
            }
          });
        }}
      >
        <div className={styles.worksheetFields}>
          {sheet.rows.map((row, i) => (
            <fieldset key={row.line} className={styles.worksheetRow}>
              <legend>{row.label}</legend>
              <div className={styles.rowParts}>
                {row.parts.map((part, j) =>
                  checking ? (
                    <div key={j} className={styles.readAnswer}>
                      {part && <small>{part}</small>}
                      {answers[i]![j]}
                    </div>
                  ) : (
                    <label key={j}>
                      {part && <span>{part}</span>}
                      <textarea
                        aria-label={[row.label, part]
                          .filter(Boolean)
                          .join(' · ')}
                        required
                        rows={2}
                        value={answers[i]![j]}
                        onChange={(e) => update(i, j, e.target.value)}
                      />
                    </label>
                  ),
                )}
              </div>
            </fieldset>
          ))}
        </div>
        {storageFailed && (
          <p role="status">
            이 탭의 답안을 임시 저장할 수 없습니다. 제출할 때까지 이 화면을 열어
            두세요.
          </p>
        )}
        {result.length > 128000 && (
          <p role="alert">
            제출 문서가 128,000자를 초과했습니다. 답안을 줄여 주세요.
          </p>
        )}
        <footer className={styles.sheetActions}>
          {checking ? (
            <button type="button" onClick={() => review(false)} disabled={busy}>
              <ArrowLeft size={16} />
              Edit answers
            </button>
          ) : (
            <span className={styles.remaining}>
              {!storageFailed &&
                answers.some((row) => row.some(Boolean)) &&
                '이 탭에 임시 저장됨'}
            </span>
          )}
          {complete < sheet.rows.length ? (
            <button
              type="button"
              className={styles.submitAction}
              disabled={busy}
              onClick={() => {
                const firstBlank = Array.from(
                  formRef.current?.querySelectorAll('textarea') ?? [],
                ).find((el) => !el.value.trim());
                firstBlank?.focus({ preventScroll: true });
                firstBlank?.scrollIntoView({ block: 'center' });
              }}
            >
              {answers.some((row) => row.some((value) => value.trim()))
                ? 'Next empty field'
                : 'Start writing'}{' '}
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          ) : (
            <button
              className={styles.submitAction}
              disabled={
                busy || complete !== sheet.rows.length || result.length > 128000
              }
            >
              {checking ? (
                <>
                  <Send size={16} /> Submit answers
                </>
              ) : (
                <>
                  Review answers <ArrowRight size={16} />
                </>
              )}
            </button>
          )}
        </footer>
      </form>
      <dialog ref={reference} className={styles.modal} aria-label="View brief">
        <header>
          <h2>작성 자료</h2>
          <IconButton
            icon={X}
            label="Close"
            onClick={() => reference.current?.close()}
          />
        </header>
        <MarkdownDocument text={text} />
        {instructions && <p>{instructions}</p>}
        <footer>
          <button
            onClick={() => {
              reference.current?.close();
              edit();
            }}
          >
            Edit document
          </button>
          <button
            disabled={busy}
            onClick={() => {
              reference.current?.close();
              decline();
            }}
          >
            Decline
          </button>
        </footer>
      </dialog>
    </section>
  );
}
