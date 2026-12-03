import * as Dialog from '@radix-ui/react-dialog';
import { useState, type ReactNode, type RefObject } from 'react';
import { WorkspaceDialogSurface } from './WorkspaceDialogSurface';
import styles from './WorkflowSettingsDialog.module.css';

export function RunDetailDialog({
  title,
  description,
  close,
  initialFocus,
  compact,
  stable,
  footer,
  back,
  children,
}: {
  title: string;
  description?: ReactNode;
  close: () => void;
  initialFocus?: RefObject<HTMLElement | null>;
  compact?: boolean;
  stable?: boolean;
  footer?: ReactNode;
  back?: () => void;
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
        description={description}
        compact={compact}
        stable={stable}
        footer={footer}
        back={back}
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
