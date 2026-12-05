import * as Dialog from '@radix-ui/react-dialog';
import { ArrowLeft, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from './IconButton';
import styles from './WorkflowSettingsModal.module.css';

export function WorkspaceDialogSurface({
  title,
  description,
  toolbar,
  footer,
  back,
  stable,
  onOpenAutoFocus,
  onCloseAutoFocus,
  closeLabel = 'Close',
  closeOnOverlayClick,
  compact,
  children,
}: {
  title: string;
  description?: ReactNode;
  toolbar?: ReactNode;
  footer?: ReactNode;
  back?: () => void;
  stable?: boolean;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
  closeLabel?: string;
  closeOnOverlayClick?: boolean;
  compact?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog.Portal>
      {closeOnOverlayClick ? (
        <Dialog.Overlay asChild>
          <Dialog.Close
            asChild
            type={undefined}
            onClick={(event) => {
              if (event.button !== 0 || event.ctrlKey) event.preventDefault();
            }}
          >
            <div className={styles.overlay} />
          </Dialog.Close>
        </Dialog.Overlay>
      ) : (
        <Dialog.Overlay className={styles.overlay} />
      )}
      <Dialog.Content
        {...(description ? {} : { 'aria-describedby': undefined })}
        className={styles.dialog}
        data-compact={compact || undefined}
        data-stable={stable || undefined}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <header className={styles.header}>
          {back && (
            <IconButton icon={ArrowLeft} label="Back to skill" onClick={back} />
          )}
          <div className={styles.heading}>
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
        {footer && <footer className={styles.footer}>{footer}</footer>}
      </Dialog.Content>
    </Dialog.Portal>
  );
}
