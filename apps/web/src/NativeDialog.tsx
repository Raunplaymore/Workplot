import { useRef, type ComponentProps, type MouseEvent } from 'react';

function hitBackdrop(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const bounds = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < bounds.left ||
    event.clientX >= bounds.right ||
    event.clientY < bounds.top ||
    event.clientY >= bounds.bottom
  );
}

export function NativeDialog(props: ComponentProps<'dialog'>) {
  const backdropPress = useRef(false);

  return (
    <dialog
      {...props}
      closedby="any"
      onPointerDown={(event) => {
        backdropPress.current =
          typeof event.currentTarget.closedBy !== 'string' &&
          event.button === 0 &&
          hitBackdrop(event);
      }}
      onPointerCancel={() => {
        backdropPress.current = false;
      }}
      onClick={(event) => {
        const dismiss = backdropPress.current && hitBackdrop(event);
        backdropPress.current = false;
        if (!dismiss) return;
        const dialog = event.currentTarget;
        if (typeof dialog.requestClose === 'function') {
          dialog.requestClose();
        } else if (
          dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
        ) {
          dialog.close();
        }
      }}
    />
  );
}
