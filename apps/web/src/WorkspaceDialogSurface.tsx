import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from './IconButton';
import styles from './WorkflowSettingsModal.module.css';

export function WorkspaceDialogSurface({
  title,
  description,
  toolbar,
  onOpenAutoFocus,
  onCloseAutoFocus,
  closeLabel = 'Close',
  compact,
  children,
}: {
  title: string;
  description?: ReactNode;
  toolbar?: ReactNode;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
  closeLabel?: string;
  compact?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog.Portal>
      <Dialog.Overlay className={styles.overlay} />
      <Dialog.Content
        {...(description ? {} : { 'aria-describedby': undefined })}
        className={styles.dialog}
        data-compact={compact || undefined}
        onPointerDownOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <header className={styles.header}>
          <div>
            <Dialog.Title>{title}</Dialog.Title>
            {description && (
              <Dialog.Description>{description}</Dialog.Description>
            )}
          </div>
          <Dialog.Close asChild>
            <IconButton
              icon={X}
              label={closeLabel}
              alignTip="end"
              className={styles.close}
            />
          </Dialog.Close>
        </header>
        {toolbar}
        <div className={styles.content}>{children}</div>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
