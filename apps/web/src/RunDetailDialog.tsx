import * as Dialog from '@radix-ui/react-dialog';
import { useState, type ReactNode, type RefObject } from 'react';
import { WorkspaceDialogSurface } from './WorkspaceDialogSurface';
import styles from './WorkflowSettingsDialog.module.css';

export function RunDetailDialog({
  title,
  close,
  initialFocus,
  compact,
  children,
}: {
  title: string;
  close: () => void;
  initialFocus?: RefObject<HTMLElement | null>;
  compact?: boolean;
  children: ReactNode;
}) {
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <WorkspaceDialogSurface
        title={title}
        compact={compact}
        onOpenAutoFocus={(event) => {
          if (!initialFocus?.current) return;
          event.preventDefault();
          initialFocus.current.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (opener?.isConnected) opener.focus({ preventScroll: true });
        }}
      >
        <div className={styles.reading}>{children}</div>
      </WorkspaceDialogSurface>
    </Dialog.Root>
  );
}
