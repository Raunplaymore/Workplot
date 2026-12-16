import { createContext, useId, useRef, useState, type ReactNode } from 'react';
import {
  Check,
  ChevronsUpDown,
  ChevronRight,
  Cable,
  Terminal,
  X,
} from 'lucide-react';
import { ActionMenu, ActionMenuButton, type MenuPosition } from './ActionMenu';
import { IconButton } from './IconButton';
import styles from './StepProperties.module.css';

export const ConnectionsOpen = createContext(false);

export function StepPicker({
  value,
  title,
  kind,
  icon,
  options,
  select,
  rename,
  save,
  canSave,
  disabled,
}: {
  value: string;
  title: string;
  kind: string;
  icon: ReactNode;
  options: ReactNode;
  select: (id: string) => void;
  rename: (title: string) => void;
  save: () => void;
  canSave: boolean;
  disabled: boolean;
}) {
  const [menu, setMenu] = useState<MenuPosition | null>(null);
  const [name, setName] = useState<string | null>(null);
  const picker = useRef<HTMLSelectElement>(null);

  function finishRename() {
    setName(null);
    requestAnimationFrame(() => picker.current?.focus());
  }

  return name === null ? (
    <div className={styles.picker}>
      {icon}
      <div className={styles.choice}>
        <small>{kind}</small>
        <strong aria-hidden="true">{title || 'Untitled'}</strong>
        <ChevronsUpDown size={16} aria-hidden="true" />
        <select
          ref={picker}
          aria-label="편집할 단계"
          value={value}
          onChange={(event) => select(event.target.value)}
        >
          {options}
        </select>
      </div>
      {!disabled && (
        <ActionMenuButton
          label="Step actions"
          className={styles.pickerButton}
          expanded={menu !== null}
          change={setMenu}
        />
      )}
      {!disabled && menu && (
        <ActionMenu
          label="Step actions"
          position={menu}
          close={() => setMenu(null)}
          items={[
            { label: 'Rename step', action: () => setName(title) },
            { label: 'Save to my nodes', action: save, disabled: !canSave },
          ]}
        />
      )}
    </div>
  ) : (
    <form
      className={styles.picker}
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        if (name.trim() !== title) rename(name.trim());
        finishRename();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        finishRename();
      }}
    >
      <input
        aria-label="단계 제목"
        maxLength={100}
        value={name}
        autoFocus
        onFocus={(event) => event.target.select()}
        onChange={(event) => setName(event.target.value)}
      />
      <IconButton
        className={styles.pickerButton}
        type="submit"
        icon={Check}
        label="Apply name"
        disabled={!name.trim()}
      />
      <IconButton
        className={styles.pickerButton}
        icon={X}
        label="Cancel rename"
        alignTip="end"
        onClick={finishRename}
      />
    </form>
  );
}

export function StepProperties({
  roleContent,
  hasPrompt,
  connections,
  execution,
  toolName,
}: {
  roleContent: ReactNode;
  hasPrompt: boolean;
  connections: ReactNode;
  execution?: ReactNode;
  toolName?: string;
}) {
  const sections = [
    {
      id: 'role',
      title: hasPrompt ? 'Prompt' : 'Details',
      content: roleContent,
    },
    { id: 'connections', title: 'Connections', content: connections },
    ...(execution ? [{ id: 'tools', title: 'Tools', content: execution }] : []),
  ];
  const prefix = useId();
  const [active, setActive] = useState('role');
  return (
    <div className={styles.panels} role="group" aria-label="단계 속성 항목">
      {sections.map(({ id, title, content }) => (
        <div className={styles.section} key={id}>
          <button
            type="button"
            aria-expanded={active === id}
            aria-controls={prefix + '-' + id}
            onClick={() => setActive(id)}
          >
            {id === 'connections' && <Cable size={16} aria-hidden="true" />}
            {id === 'tools' && <Terminal size={16} aria-hidden="true" />}
            {title}
            {id === 'tools' && toolName && (
              <small aria-hidden="true">· {toolName}</small>
            )}
            {active !== id && <ChevronRight size={15} aria-hidden="true" />}
          </button>
          <div
            id={prefix + '-' + id}
            className={styles.content}
            hidden={active !== id}
          >
            {id === 'connections' ? (
              <ConnectionsOpen.Provider value={active === id}>
                {content}
              </ConnectionsOpen.Provider>
            ) : (
              content
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
