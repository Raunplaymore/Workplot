import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import { IconButton } from './IconButton';
import styles from './ActionMenu.module.css';
export type MenuPosition = {
  x: number;
  y: number;
  anchor?: Element;
  last?: boolean;
};
export function anchorMenu(anchor: Element, last = false): MenuPosition {
  const r = anchor.getBoundingClientRect();
  return { x: r.left, y: r.bottom + 3, anchor, last };
}

export function ActionMenuButton({
  label,
  expanded,
  change,
  className,
}: {
  label: string;
  expanded: boolean;
  change: (position: MenuPosition | null) => void;
  className?: string;
}) {
  return (
    <IconButton
      icon={MoreHorizontal}
      label={label}
      alignTip="end"
      className={className}
      aria-haspopup="menu"
      aria-expanded={expanded}
      onClick={(event) =>
        change(expanded ? null : anchorMenu(event.currentTarget))
      }
      onKeyDown={(event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        change(anchorMenu(event.currentTarget, event.key === 'ArrowUp'));
      }}
    />
  );
}

function focusMenuAnchor(anchor: Element | null | undefined) {
  if (
    (anchor instanceof HTMLElement || anchor instanceof SVGElement) &&
    anchor.isConnected
  )
    anchor.focus({ preventScroll: true });
}
type Item = {
  label: string;
  action: () => void;
  disabled?: boolean;
  divider?: boolean;
  danger?: boolean;
  hint?: string;
};
export function ActionMenu({
  position,
  items,
  close,
  label,
}: {
  position: MenuPosition;
  items: Item[];
  close: () => void;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current!;
    const prior = position.anchor ?? document.activeElement;
    let restoreFocus = true;
    const move = () => {
      box.style.left =
        Math.max(
          4,
          Math.min(position.x, window.innerWidth - box.offsetWidth - 4),
        ) + 'px';
      box.style.top =
        Math.max(
          4,
          Math.min(position.y, window.innerHeight - box.offsetHeight - 4),
        ) + 'px';
    };
    move();
    const items = [
      ...box.querySelectorAll<HTMLButtonElement>('button:enabled'),
    ];
    ((position.last ? items.at(-1) : items[0]) ?? box).focus();
    function leave() {
      restoreFocus = false;
      close();
    }
    function outside(e: PointerEvent) {
      if (
        !box.contains(e.target as Node) &&
        !position.anchor?.contains(e.target as Node)
      )
        leave();
    }
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', move);
    window.addEventListener('hashchange', leave);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', move);
      window.removeEventListener('hashchange', leave);
      if (
        restoreFocus &&
        (document.activeElement === document.body ||
          box.contains(document.activeElement))
      )
        focusMenuAnchor(prior);
    };
  }, [position]);
  return createPortal(
    <div
      className={styles.menu}
      ref={ref}
      role="menu"
      tabIndex={-1}
      aria-label={label}
      onKeyDown={(e) => {
        const buttons = Array.from(
            ref.current!.querySelectorAll<HTMLButtonElement>('button:enabled'),
          ),
          i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === 'Escape' || e.key === 'Tab') {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
          } else {
            focusMenuAnchor(position.anchor);
          }
          close();
          return;
        }
        const index =
          e.key === 'ArrowDown'
            ? (i + 1) % buttons.length
            : e.key === 'ArrowUp'
              ? i <= 0
                ? buttons.length - 1
                : i - 1
              : e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? buttons.length - 1
                  : -1;
        if (index >= 0) {
          e.preventDefault();
          buttons[index]?.focus();
        }
      }}
    >
      {items.map((it) => (
        <button
          key={it.label}
          type="button"
          role="menuitem"
          tabIndex={-1}
          data-divider={it.divider}
          data-danger={it.danger}
          disabled={it.disabled}
          onClick={() => {
            close();
            it.action();
          }}
        >
          {it.label}
          {it.hint && <small>{it.hint}</small>}
        </button>
      ))}
    </div>,
    document.body,
  );
}
