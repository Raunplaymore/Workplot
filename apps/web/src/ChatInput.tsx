import { ArrowUp } from 'lucide-react';
import type { ComponentPropsWithRef } from 'react';
import styles from './ChatInput.module.css';

export function ChatInput({
  canSend,
  sendLabel = 'Send message',
  onKeyDown,
  ...input
}: ComponentPropsWithRef<'textarea'> & {
  canSend: boolean;
  sendLabel?: string;
}) {
  return (
    <div className={styles.box}>
      <textarea
        {...input}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (
            event.defaultPrevented ||
            event.key !== 'Enter' ||
            event.shiftKey ||
            event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229
          )
            return;
          event.preventDefault();
          if (canSend) event.currentTarget.form?.requestSubmit();
        }}
      />
      <button
        type="submit"
        aria-label={sendLabel}
        title={sendLabel}
        disabled={!canSend}
      >
        <ArrowUp size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
