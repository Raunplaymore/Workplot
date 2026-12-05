import { createContext, useId, useRef, useState, type ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import { ActionMenu, ActionMenuButton, type MenuPosition } from './ActionMenu';
import { IconButton } from './IconButton';
import styles from './StepProperties.module.css';

export const ConnectionsOpen = createContext(false);

export function StepPicker({
  value,
  title,
  options,
  select,
  rename,
  save,
  canSave,
  disabled,
}: {
  value: string;
  title: string;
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
      <select
        ref={picker}
        aria-label="편집할 단계"
        value={value}
        onChange={(event) => select(event.target.value)}
      >
        {options}
      </select>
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
}: {
  roleContent: ReactNode;
  hasPrompt: boolean;
  connections: ReactNode;
  execution?: ReactNode;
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
    <div className={styles.panels}>
      <div className={styles.sections} role="group" aria-label="단계 속성 항목">
        {sections.map(({ id, title }) => (
          <button
            key={id}
            type="button"
            aria-expanded={active === id}
            aria-controls={prefix + '-' + id}
            onClick={() => setActive(id)}
          >
            {title}
          </button>
        ))}
      </div>
      {sections.map(({ id, content }) => (
        <div
          key={id}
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
      ))}
    </div>
  );
}
