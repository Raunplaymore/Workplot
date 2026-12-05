import * as Dialog from '@radix-ui/react-dialog';
import type { ReactElement, ReactNode } from 'react';
import { WorkspaceDialogSurface } from './WorkspaceDialogSurface';

export function WorkflowSettingsModal({
  trigger,
  description,
  toolbar,
  onOpenChange,
  closeOnOverlayClick,
  children,
}: {
  trigger: ReactElement;
  description: ReactNode;
  toolbar?: ReactNode;
  onOpenChange?: (open: boolean) => void;
  closeOnOverlayClick?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog.Root onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <WorkspaceDialogSurface
        title="Flow settings"
        description={description}
        toolbar={toolbar}
        closeLabel="Close settings"
        closeOnOverlayClick={closeOnOverlayClick}
      >
        {children}
      </WorkspaceDialogSurface>
    </Dialog.Root>
  );
}
