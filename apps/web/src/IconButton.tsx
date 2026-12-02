import type { ComponentProps } from 'react';
import type { LucideIcon } from 'lucide-react';
import styles from './IconButton.module.css';

type Props = Omit<ComponentProps<'button'>, 'children' | 'aria-label'> & {
  icon: LucideIcon;
  label: string;
  indicator?: string;
  touchLabel?: string;
  alignTip?: 'start' | 'end';
};

export function IconButton({
  icon: Icon,
  label,
  indicator,
  touchLabel,
  alignTip = 'start',
  className = '',
  type = 'button',
  ...props
}: Props) {
  return (
    <button
      {...props}
      type={type}
      className={styles.button + ' ' + className}
      aria-label={label}
      data-tip-align={alignTip}
    >
      <Icon size={18} aria-hidden="true" />
      {indicator && <span>{indicator}</span>}
      {touchLabel && <span className={styles.touchLabel}>{touchLabel}</span>}
    </button>
  );
}
