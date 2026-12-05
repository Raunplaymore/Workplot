import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ActionButton } from './ActionButton';
import { ChatInput } from './ChatInput';
import { MarkdownDocument } from './MarkdownDocument';
import { NativeDialog } from './NativeDialog';
import styles from './EditorChat.module.css';

export type ChatMessage = { role: 'assistant' | 'user'; text: string };

export function ChatDialog(
  props: {
    title: string;
    target: string;
    open: boolean;
    close: () => void;
    messages: ChatMessage[];
    busy: boolean;
    error: string;
    action?: ReactNode;
    children?: ReactNode;
  } & (
    | { composer: ReactNode }
    | { value: string; change: (value: string) => void; send: () => void }
  ),
) {
  const {
    title,
    target,
    open,
    close,
    messages,
    busy,
    error,
    action,
    children,
  } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const el = dialog.current!;
    el.showModal();
    el.querySelector('textarea')?.focus();
    return () => el.close();
  }, [open]);
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages, open, busy]);
  return createPortal(
    <NativeDialog
      ref={dialog}
      className={styles.panel}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className={styles.header}>
        <div>
          <h2>{title}</h2>
          <p>{target}</p>
        </div>
        {action}
        <ActionButton
          className={styles.close}
          aria-label="Close"
          title="Close"
          onClick={close}
        >
          <X size={18} aria-hidden="true" />
        </ActionButton>
      </header>
      <div className={styles.thread}>
        <div role="log" aria-label="Conversation" className={styles.messages}>
          {messages.map((message, index) => (
            <div
              className={styles.message}
              data-role={message.role}
              key={index}
            >
              <strong>{message.role === 'user' ? 'You' : 'AI'}</strong>
              {message.role === 'assistant' ? (
                <MarkdownDocument view="preview" text={message.text} />
              ) : (
                <p>{message.text}</p>
              )}
            </div>
          ))}
        </div>
        {children}
        <div ref={end} />
      </div>
      <div className={styles.compose}>
        {'composer' in props ? (
          props.composer
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy && props.value.trim()) {
                event.currentTarget.querySelector('textarea')?.focus();
                props.send();
              }
            }}
          >
            <ChatInput
              aria-label="Message"
              maxLength={2000}
              value={props.value}
              readOnly={busy}
              onChange={(event) => props.change(event.target.value)}
              placeholder="궁금한 점이나 바꾸고 싶은 내용을 적어 주세요…"
              canSend={!busy && !!props.value.trim()}
            />
          </form>
        )}
        {busy && <p role="status">AI가 답변을 준비하고 있습니다.</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </NativeDialog>,
    document.body,
  );
}
