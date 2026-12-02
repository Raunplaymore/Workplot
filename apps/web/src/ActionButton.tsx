import type { ComponentProps } from 'react';
import styles from './ActionButton.module.css';

export function ActionButton({
  emphasis = 'secondary',
  className = '',
  type = 'button',
  ...props
}: ComponentProps<'button'> & { emphasis?: 'primary' | 'secondary' }) {
  return (
    <button
      {...props}
      type={type}
      className={styles.button + ' ' + className}
      data-action-emphasis={emphasis}
    />
  );
}
