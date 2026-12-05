import { useEffect, useRef, useState } from 'react';
import type { librarySchema } from '@studio/contracts';
import {
  CirclePlay,
  Layers,
  Workflow,
  Inbox,
  Settings,
  Plus,
  Search,
} from 'lucide-react';
import { FlowIcon } from './FlowSummary';
import { RunDetailDialog } from './RunDetailDialog';
import styles from './WorkspaceNavigation.module.css';

type Entries = ReturnType<typeof librarySchema.parse>;
const pages = [
  ['Runs', '#/runs', CirclePlay],
  ['Flows', '#/library', Layers],
  ['Editor', '#/design', Workflow],
  ['Inbox', '#/inbox', Inbox],
  ['Settings', '#/settings', Settings],
] as const;

export function WorkplotMark({ hero = false }: { hero?: boolean }) {
  const mark = (
    <span className={styles.mark} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
  const leads = (
    <span className={styles.leads}>
      <i />
      <i />
      <i />
    </span>
  );
  return hero ? (
    <span className={styles.hero} aria-hidden="true">
      {leads}
      {mark}
      {leads}
    </span>
  ) : (
    mark
  );
}

export function WorkspaceNavigation({
  page,
  entries,
  editor,
  pending,
  compact,
  dirty,
}: {
  page: string;
  entries: Entries;
  editor: string;
  pending?: number | undefined;
  compact: boolean;
  dirty: boolean;
}) {
  const favorites = entries.filter((item) => item.favorite);
  const group = favorites.length ? favorites : entries.slice(0, 3);
  return (
    <aside
      className={styles.sidebar}
      id="workspace-navigation"
      data-compact={compact}
    >
      <nav className={styles.rail} aria-label="작업공간">
        <button
          className={styles.newFlow}
          type="button"
          title="New Flow"
          aria-label="Start a new Flow"
          aria-current={page === 'New Flow' ? 'page' : undefined}
          onClick={() => {
            location.hash = '#/new';
          }}
        >
          <Plus size={18} aria-hidden />
          <span>New Flow</span>
        </button>
        {pages.map(([name, url, Icon]) => (
          <a
            key={name}
            href={name === 'Editor' ? editor : url}
            aria-label={name}
            title={compact ? name : undefined}
            aria-current={page === name ? 'page' : undefined}
            data-unsaved={(name === 'Editor' && dirty) || undefined}
            aria-description={
              name === 'Inbox' && pending
                ? '확인 필요 ' + pending + '건'
                : name === 'Editor' && dirty
                  ? '미저장 변경 있음'
                  : undefined
            }
            data-pending={name === 'Inbox' && pending ? pending : undefined}
          >
            <Icon size={18} aria-hidden />
            <span>{name}</span>
          </a>
        ))}
        {!!group.length && (
          <div className={styles.shortcuts}>
            <span>{favorites.length ? 'Starred' : 'Recent flows'}</span>
            {group.map((item) => (
              <button
                type="button"
                key={item.id}
                title={item.name}
                aria-label={'Open in Flows · ' + item.name}
                onClick={() => {
                  location.hash = '#/library/' + item.id;
                }}
              >
                <FlowIcon name={item.name} bare />
                <span>{item.name}</span>
              </button>
            ))}
          </div>
        )}
      </nav>
    </aside>
  );
}

export function WorkspaceSearch({
  entries,
  editor,
}: {
  entries: Entries;
  editor: string;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const show = () => {
    setValue('');
    setOpen(true);
  };
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.altKey ||
        e.shiftKey ||
        !(e.metaKey || e.ctrlKey) ||
        e.key.toLowerCase() !== 'k' ||
        document.querySelector('dialog[open], [role="dialog"], [role="menu"]')
      )
        return;
      e.preventDefault();
      show();
    }
    function close() {
      setOpen(false);
    }
    document.addEventListener('keydown', key);
    window.addEventListener('hashchange', close);
    return () => {
      document.removeEventListener('keydown', key);
      window.removeEventListener('hashchange', close);
    };
  }, []);
  const match = (name: string) =>
    name.toLocaleLowerCase().includes(value.trim().toLocaleLowerCase());
  const commands = [['New Flow', '#/new', Plus] as const, ...pages].filter(
    ([name]) => match(name),
  );
  const items = open ? entries.filter((item) => match(item.name)) : [];
  return (
    <>
      <button
        type="button"
        className={styles.search}
        aria-label="Search workspace"
        title="Search workspace"
        aria-haspopup="dialog"
        onClick={show}
      >
        <Search size={16} />
        <kbd>{/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd>
      </button>
      {open && (
        <RunDetailDialog
          title="Search workspace"
          close={() => setOpen(false)}
          initialFocus={input}
          compact
        >
          <div
            className={styles.results}
            ref={results}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              const matches = Array.from(
                results.current?.querySelectorAll('a') ?? [],
              );
              if (e.key === 'Enter' && e.target === input.current) {
                matches[0]?.click();
                return;
              }
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              const index =
                matches.indexOf(e.target as HTMLAnchorElement) +
                (e.key === 'ArrowUp' ? -1 : 1);
              (matches[index] ?? input.current)?.focus();
            }}
          >
            <input
              type="search"
              ref={input}
              value={value}
              aria-label="Search pages and flows"
              placeholder="Search pages and flows"
              onChange={(e) => setValue(e.target.value)}
            />
            {commands.map(([name, url, Icon]) => (
              <a
                href={name === 'Editor' ? editor : url}
                key={name}
                onClick={() => setOpen(false)}
              >
                <Icon size={17} />
                {name}
              </a>
            ))}
            {items.map((item) => (
              <a
                key={item.id}
                href={'#/library/' + item.id}
                onClick={() => setOpen(false)}
              >
                <FlowIcon name={item.name} bare />
                {item.name}
                <small>v{item.version}</small>
              </a>
            ))}
            {!commands.length && !items.length && (
              <p>일치하는 메뉴나 플로우가 없습니다.</p>
            )}
          </div>
        </RunDetailDialog>
      )}
    </>
  );
}
