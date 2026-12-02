import { X } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { localRequest } from './local-request';
import { ActionButton } from './ActionButton';
import { ChatInput } from './ChatInput';
import styles from './EditorChat.module.css';

export type ChatTarget = {
  key: string;
  label: string;
  context: string;
  prompt: string | null;
  stepId?: string;
  file?: string;
  sessions?: { id: string; runNumber: number }[];
  initial?: { id: string; text: string };
};
type Message = { role: 'assistant' | 'user'; text: string };
export function EditorChat({
  target,
  open,
  close,
  apply,
  currentPrompt,
}: {
  target: ChatTarget;
  open: boolean;
  close: () => void;
  currentPrompt: string | null;
  apply: (value: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [request, setRequest] = useState('');
  const [proposal, setProposal] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [base, setBase] = useState(target.prompt);
  const sentInitial = useRef('');
  const field = useRef<HTMLTextAreaElement>(null);
  const controller = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const title = target.file
    ? 'Document chat'
    : target.stepId
      ? 'Step chat'
      : 'Flow review';
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    const el = dialog.current!;
    if (open) {
      el.showModal();
      field.current?.focus();
    }
    return () => el.close();
  }, [open]);
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages, open]);
  async function send(text = request) {
    if (!text.trim() || controller.current) return;
    const ac = new AbortController();
    controller.current = ac;
    setBusy(true);
    setError('');
    const history: Message[] = [
      ...messages,
      { role: 'user', text: text.trim() },
    ];
    try {
      const records = await Promise.all(
        (target.sessions ?? []).map(async (session) => {
          const path =
            '/runs/' +
            session.id +
            '/results/' +
            encodeURIComponent(target.file!);
          const [doc, origin] = await Promise.all([
            localRequest(path, 'GET', undefined, ac.signal).then((r) =>
              r.text(),
            ),
            localRequest(path + '/prompt-origin', 'GET', undefined, ac.signal)
              .then((r) => r.json())
              .catch(() => null),
          ]);
          return {
            session: session.runNumber,
            run: session.id,
            file: target.file,
            document: doc.slice(0, 8000),
            truncated: doc.length > 8000,
            generatingPrompt:
              origin?.instructions?.slice(0, 8000) ?? '생성 지침 미확인',
          };
        }),
      );
      const result = await (
        await localRequest(
          '/editor-chat',
          'POST',
          {
            target: target.label,
            context: JSON.stringify({
              wire: target.context,
              records,
              previousProposal: proposal,
            }),
            prompt: currentPrompt,
            messages: history.slice(-12),
          },
          ac.signal,
        )
      ).json();
      if (ac.signal.aborted) return;
      setBase(currentPrompt);
      setMessages([...history, { role: 'assistant', text: result.answer }]);
      setProposal(result.replacement);
      setRequest('');
    } catch (e) {
      if (!ac.signal.aborted)
        setError(e instanceof Error ? e.message : '요청 실패');
    } finally {
      controller.current = null;
      if (!ac.signal.aborted) setBusy(false);
    }
  }
  const sendInitial = useEffectEvent((text: string) => {
    setRequest(text);
    void send(text);
  });
  useEffect(() => {
    if (
      !open ||
      busy ||
      !target.initial ||
      sentInitial.current === target.initial.id
    )
      return;
    const { id, text } = target.initial;
    const frame = requestAnimationFrame(() => {
      sentInitial.current = id;
      sendInitial(text);
    });
    return () => cancelAnimationFrame(frame);
  }, [open, busy, target.initial]);
  return (
    <dialog
      ref={dialog}
      className={styles.panel}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <ActionButton aria-label="Close" title="Close" onClick={close}>
          <X size={18} aria-hidden="true" />
        </ActionButton>
      </header>
      <small>{target.label}</small>
      <div className={styles.thread} aria-live="polite">
        {messages.map((m, i) => (
          <section key={i}>
            <strong>{m.role === 'user' ? 'You' : 'AI'}</strong>
            <p>{m.text}</p>
          </section>
        ))}
        {proposal && (
          <section>
            <strong>Prompt revision</strong>
            <details>
              <summary>Current prompt</summary>
              <pre>{base}</pre>
            </details>
            <pre>{proposal}</pre>
            <button
              disabled={busy || currentPrompt !== base}
              onClick={() => {
                apply(proposal);
                setMessages((prev) => [
                  ...prev,
                  { role: 'assistant', text: '편집 초안에 반영했습니다.' },
                ]);
                setProposal('');
              }}
            >
              Apply to draft
            </button>
            {currentPrompt !== base && (
              <p>단계가 변경되었습니다. 현재 지침으로 다시 요청하세요.</p>
            )}
          </section>
        )}
        <div ref={end} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <ChatInput
          ref={field}
          aria-label="Message"
          maxLength={2000}
          value={request}
          readOnly={busy}
          onChange={(e) => setRequest(e.target.value)}
          placeholder="평가하거나 수정할 내용을 적어 주세요…"
          canSend={!busy && !!request.trim()}
        />
        {busy && <small role="status">변경안을 검토 중…</small>}
        {error && <p role="alert">{error}</p>}
      </form>
    </dialog>
  );
}
