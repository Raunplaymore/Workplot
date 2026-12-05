import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Bot,
  CodeXml,
  FileCode2,
  FileText,
  Folder,
  Component,
  Info,
  Package,
  Search,
  SquarePen,
  Waypoints,
  Zap,
} from 'lucide-react';
import type {
  ProjectStructure as Structure,
  StructureDetail,
  StructureEntry,
  StructureSearchItem,
  TaskSkill,
  WorkflowDefinition,
} from '@studio/contracts';
import { IconButton } from './IconButton';
import { MarkdownDocument } from './MarkdownDocument';
import { RunDetailDialog } from './RunDetailDialog';
import { SkillAdaptation } from './SkillAdaptation';
import { localRequest } from './local-request';
import styles from './ProjectStructure.module.css';

const icons = { skill: Component, agent: Bot, plugin: Package, hook: Zap };
type Selection = { entry: StructureEntry; file?: string };
type Folder = NonNullable<WorkflowDefinition['projectFolder']>;

export function ProjectStructure({
  folder,
  binding,
  navigationBlocked,
  openStep,
}: {
  folder: Folder;
  binding?: TaskSkill;
  navigationBlocked: boolean;
  openStep: (id: string, step: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const filename = binding?.reference?.file.split('/').at(-1) ?? 'SKILL.md';
  function show(event: MouseEvent<HTMLButtonElement>) {
    event.currentTarget.focus({ preventScroll: true });
    setOpen(true);
  }
  return (
    <>
      {binding ? (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={'Open skill source ' + filename}
          className={styles.openSource}
          title={binding.reference?.file}
          onClick={show}
        >
          <FileText size={15} aria-hidden="true" /> {filename}
        </button>
      ) : (
        <IconButton
          icon={Component}
          label={'Project structure · ' + folder.folder}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={show}
        />
      )}
      {open && (
        <RunDetailDialog
          title={
            (binding ? 'Skill source · ' : 'Project structure · ') +
            folder.folder
          }
          close={() => setOpen(false)}
        >
          <StructureBrowser
            folder={folder}
            binding={binding}
            navigationBlocked={navigationBlocked}
            openStep={(id, step) => {
              setOpen(false);
              openStep(id, step);
            }}
          />
        </RunDetailDialog>
      )}
    </>
  );
}

function Entries({
  items,
  selected,
  choose,
}: {
  items: StructureEntry[];
  selected?: string;
  choose: (item: StructureEntry) => void;
}) {
  return (
    <ul className={styles.tree}>
      {items.map((item) => {
        const Icon = icons[item.kind];
        const row = (
          <button
            type="button"
            className={styles.row}
            aria-current={item.id === selected ? 'true' : undefined}
            onClick={() => choose(item)}
            title={item.path}
          >
            <Icon size={15} aria-hidden="true" />
            <span>{item.name}</span>
          </button>
        );
        return (
          <li key={item.id}>
            {item.children?.length ? (
              <>
                {row}
                <ul className={styles.branch}>
                  <li>
                    <details>
                      <summary>
                        Contents <span>{item.children.length}</span>
                      </summary>
                      <Entries
                        items={item.children}
                        choose={choose}
                        selected={selected}
                      />
                    </details>
                  </li>
                </ul>
              </>
            ) : (
              row
            )}
          </li>
        );
      })}
    </ul>
  );
}

const normalizeSearch = (input: string) =>
  input.normalize('NFKC').trim().toLowerCase();

function resultTitle(item: StructureSearchItem) {
  return item.parents.length > 1
    ? item.parents.at(-1) + ' › ' + item.name
    : item.name;
}

function matchingItems(items: StructureSearchItem[], search: string) {
  if (!search) return [];
  const words = search.split(/\s+/);
  return items
    .flatMap((item) => {
      const name = normalizeSearch(item.name);
      const indexText = normalizeSearch(
        [
          name,
          item.path,
          ...item.parents,
          item.matcher,
          ...(item.terms ?? []),
        ].join(' '),
      );
      if (!words.every((word) => indexText.includes(word))) return [];
      const score =
        name === search || name.replace(/\.md$/, '') === search
          ? 0
          : name.startsWith(search)
            ? 1
            : 2;
      return [{ item, score }];
    })
    .sort((a, b) => a.score - b.score)
    .map(({ item }) => item);
}

function StructureBrowser({
  folder,
  binding,
  navigationBlocked,
  openStep,
}: {
  folder: Folder;
  binding?: TaskSkill;
  navigationBlocked: boolean;
  openStep: (id: string, step: string) => void;
}) {
  const [structure, setStructure] = useState<Structure>();
  const [search, setSearch] = useState('');
  const [index, setIndex] = useState<StructureSearchItem[]>();
  const [searchError, setSearchError] = useState('');
  const [searchRetry, setSearchRetry] = useState(0);
  const searchText = normalizeSearch(search);
  const searching = Boolean(searchText);
  const matches = useMemo(
    () => matchingItems(index ?? [], searchText),
    [index, searchText],
  );

  const [history, setHistory] = useState<Selection[]>(() =>
    binding
      ? [
          {
            entry: {
              id: binding.id,
              name: binding.title,
              kind: 'skill',
              path: 'SKILL.md',
            },
            file: binding.reference?.file,
          },
        ]
      : [],
  );
  const [detail, setDetail] = useState<StructureDetail>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [line, setLine] = useState<number>();
  const [raw, setRaw] = useState(false);
  const [panel, setPanel] = useState<'source' | 'used' | 'details' | 'adapt'>(
    'source',
  );
  const selection = history.at(-1);
  const treeTrigger = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const highlighted = useRef<HTMLElement>(null);
  const bodyId = useId();
  const navigation = useRef<HTMLElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLUListElement>(null);
  const infoId = useId();
  const query =
    '/project-structure?' +
    new URLSearchParams({
      serviceId: folder.serviceId,
      checkoutId: folder.checkoutId,
      folderKey: folder.folderKey,
    });
  useEffect(() => {
    if (binding) return;
    const ctrl = new AbortController();
    setError('');
    localRequest(query, 'GET', undefined, ctrl.signal)
      .then((r) => r.json())
      .then((data: Structure) => {
        if (!ctrl.signal.aborted) setStructure(data);
      })
      .catch((e: Error) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [binding, query, retry]);
  useEffect(() => {
    if (!searching || index) return;
    const ctrl = new AbortController();
    setSearchError('');
    localRequest(query + '&index=1', 'GET', undefined, ctrl.signal)
      .then((r) => r.json())
      .then((data: StructureSearchItem[]) => {
        if (!ctrl.signal.aborted) setIndex(data);
      })
      .catch((e: Error) => {
        if (!ctrl.signal.aborted) setSearchError(e.message);
      });
    return () => ctrl.abort();
  }, [query, searching, index, searchRetry]);
  useEffect(() => {
    if (!selection) return;
    const ctrl = new AbortController();
    const params = new URLSearchParams({ id: selection.entry.id });
    if (selection.file) params.set('file', selection.file);
    setError('');
    localRequest(query + '&' + params, 'GET', undefined, ctrl.signal)
      .then((r) => r.json())
      .then((data: StructureDetail) => {
        if (!ctrl.signal.aborted) setDetail(data);
      })
      .catch((e: Error) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [query, selection, retry]);
  useEffect(() => {
    if (selection) heading.current?.focus();
  }, [selection]);
  useEffect(() => {
    if (line !== undefined && raw && panel === 'source')
      highlighted.current?.focus();
  }, [line, raw, panel]);

  function focusResult(from: HTMLElement | null, offset: number) {
    const buttons = Array.from(
      results.current?.querySelectorAll('button') ?? [],
    );
    const index = buttons.findIndex((button) => button === from);
    if (index === -1) {
      (offset > 0 ? buttons[0] : buttons.at(-1))?.focus();
    } else if (index === 0 && offset < 0) {
      searchInput.current?.focus();
    } else {
      buttons[index + offset]?.focus();
    }
  }

  function choose(entry: StructureEntry, file?: string, trigger?: HTMLElement) {
    treeTrigger.current =
      trigger ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
    setDetail(undefined);
    setLine(undefined);
    setRaw(false);
    setPanel('source');
    setHistory([{ entry, file }]);
  }

  function openFile(file: string) {
    if (!selection || selection.file === file) return;
    setDetail(undefined);
    setLine(undefined);
    setRaw(false);
    setPanel('source');
    const index = history.findIndex(
      (item) => (item.file ?? 'SKILL.md') === file,
    );
    setHistory(
      index >= 0
        ? history.slice(0, index + 1)
        : [...history, { entry: selection.entry, file }],
    );
  }

  function back() {
    setDetail(undefined);
    setLine(undefined);
    setRaw(false);
    setError('');
    setPanel('source');
    setHistory((items) => items.slice(0, -1));
    if (history.length === 1) {
      requestAnimationFrame(() => {
        const previous = treeTrigger.current;
        (previous?.isConnected
          ? previous
          : (searchInput.current ?? navigation.current)
        )?.focus();
      });
    }
  }

  function relativeLink(href: string) {
    if (!selection || !detail || /^(?:[a-z][a-z0-9+.-]*:|[/#\\])/i.test(href))
      return;
    const base = 'https://workplot.invalid/skill/';
    const current = (selection.file ?? 'SKILL.md')
      .split('/')
      .map(encodeURIComponent)
      .join('/');
    try {
      const target = new URL(href, base + current).href;
      if (!target.startsWith(base)) return;
      const path = decodeURIComponent(
        target.slice(base.length).split(/[?#]/, 1)[0] ?? '',
      );
      if (detail.relations.some((ref) => ref.available && ref.file === path))
        return () => openFile(path);
    } catch {
      return;
    }
  }

  function renderSource(text: string) {
    if (line === undefined) return text;
    return text.split('\n').map((value, index) =>
      index + 1 === line ? (
        <mark key={index} ref={highlighted} tabIndex={-1}>
          {value + '\n'}
        </mark>
      ) : (
        value + '\n'
      ),
    );
  }

  const markdown = Boolean(detail && /\.md$/i.test(detail.path));
  const canInspectDocument = markdown || Boolean(selection?.file || binding);
  const showMap =
    selection?.entry.kind === 'skill' && panel === 'source' && !raw;
  const text = detail?.text ?? '';
  const previewText =
    detail?.path.endsWith('/SKILL.md') || detail?.path === 'SKILL.md'
      ? text.replace(/^---\r?\n(?=[\w-]+:)[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
      : text;
  const boundSource =
    binding &&
    selection &&
    binding.id === selection.entry.id &&
    binding.reference?.file === selection.file;
  const sourceChanged =
    boundSource &&
    detail?.skillSource &&
    (binding.digest !== detail.skillSource.digest ||
      binding.reference?.digest !== detail.skillSource.referenceDigest);
  const collisionCounts = new Map<string, number>();
  for (const result of matches) {
    const key = result.parents[0] + resultTitle(result);
    collisionCounts.set(key, (collisionCounts.get(key) ?? 0) + 1);
  }
  return (
    <div
      className={styles.layout}
      data-selection={Boolean(selection)}
      data-source-only={Boolean(binding)}
    >
      {!binding && (
        <nav
          ref={navigation}
          aria-label="Project items"
          tabIndex={-1}
          className={styles.sidebar}
        >
          <label className={styles.search}>
            <Search size={16} aria-hidden="true" />
            <input
              ref={searchInput}
              type="search"
              aria-label="Search project items"
              placeholder="Search skills and files"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || matches.length === 0)
                  return;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  focusResult(null, event.key === 'ArrowDown' ? 1 : -1);
                }
                if (event.key === 'Enter') {
                  event.preventDefault();
                  if (matches.length === 1)
                    choose(matches[0]!.entry, matches[0]!.file);
                  else focusResult(null, 1);
                }
              }}
            />
          </label>
          {searching &&
            (searchError ? (
              <div role="alert">
                <p>{searchError}</p>
                <button
                  type="button"
                  onClick={() => setSearchRetry((value) => value + 1)}
                >
                  Retry search
                </button>
              </div>
            ) : !index ? (
              <p role="status">검색할 항목을 읽는 중…</p>
            ) : matches.length === 0 ? (
              <p role="status" className={styles.muted}>
                검색 결과가 없습니다.
              </p>
            ) : (
              <ul
                ref={results}
                className={styles.tree}
                aria-label="Search results"
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    focusResult(
                      document.activeElement instanceof HTMLElement
                        ? document.activeElement
                        : null,
                      event.key === 'ArrowDown' ? 1 : -1,
                    );
                  }
                }}
              >
                {matches.map((item) => {
                  const Icon = item.file ? FileText : icons[item.entry.kind];
                  const title = resultTitle(item);
                  const duplicate =
                    (collisionCounts.get(item.parents[0] + title) ?? 0) > 1;
                  return (
                    <li key={item.entry.id + ':' + (item.file ?? '')}>
                      <button
                        type="button"
                        className={styles.row}
                        aria-current={
                          item.entry.id === selection?.entry.id &&
                          item.file === selection.file
                            ? 'true'
                            : undefined
                        }
                        onClick={(event) =>
                          choose(item.entry, item.file, event.currentTarget)
                        }
                        title={item.path}
                      >
                        <Icon size={15} aria-hidden="true" />
                        <span className={styles.searchResult}>
                          <span>{title}</span>
                          <small>
                            {item.parents[0]}
                            {item.matcher && ' · ' + item.matcher}
                            {duplicate && ' · ' + item.path}
                          </small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ))}
          {!searching && structure && (
            <>
              {structure.catalogUnavailable && (
                <p className={styles.muted}>
                  Codex 스킬 목록을 불러오지 못했습니다. 폴더에서 찾은 파일을
                  표시합니다.
                </p>
              )}
              <details name={infoId + '-scope'} open>
                <summary>
                  <Folder size={15} aria-hidden="true" /> Project{' '}
                  <span>{structure.project.length}</span>
                </summary>
                <Entries
                  items={structure.project}
                  choose={choose}
                  selected={selection?.entry.id}
                />
                {!structure.project.length && (
                  <p className={styles.muted}>프로젝트 항목이 없습니다.</p>
                )}
              </details>
              {structure.user.length > 0 && (
                <details name={infoId + '-scope'}>
                  <summary>
                    <Folder size={15} aria-hidden="true" /> User{' '}
                    <span>{structure.user.length}</span>
                  </summary>
                  <Entries
                    items={structure.user}
                    choose={choose}
                    selected={selection?.entry.id}
                  />
                </details>
              )}
            </>
          )}
          {!searching && !structure && !error && (
            <p role="status">구조를 읽는 중…</p>
          )}
          {!searching && error && !selection && (
            <div role="alert">
              <p>{error}</p>
              <button
                type="button"
                onClick={() => setRetry((value) => value + 1)}
              >
                Retry
              </button>
            </div>
          )}
        </nav>
      )}
      {selection && (
        <section className={styles.inspector} aria-labelledby={infoId}>
          <header className={styles.header}>
            {(!binding || history.length > 1) && (
              <IconButton
                icon={ArrowLeft}
                label={
                  history.length > 1
                    ? 'Back to previous source'
                    : searching
                      ? 'Back to search results'
                      : 'Back to project items'
                }
                onClick={back}
              />
            )}
            <div className={styles.sourceTitle}>
              <h3 ref={heading} tabIndex={-1} id={infoId}>
                {selection.file?.split('/').at(-1) ??
                  (binding ? 'SKILL.md' : selection.entry.name)}
              </h3>
              {(selection.file || binding) && (
                <small>{selection.entry.name}</small>
              )}
              {sourceChanged && (
                <small className={styles.sourceChanged} role="status">
                  Source changed
                </small>
              )}
            </div>
            {canInspectDocument && detail && (
              <div className={styles.documentTools}>
                {!binding && !selection.file && detail.skillSource && (
                  <IconButton
                    icon={SquarePen}
                    label="Adapt skill"
                    alignTip="end"
                    aria-pressed={panel === 'adapt'}
                    onClick={() =>
                      setPanel(panel === 'adapt' ? 'source' : 'adapt')
                    }
                  />
                )}
                {markdown && (
                  <IconButton
                    icon={CodeXml}
                    label="View source"
                    alignTip="end"
                    aria-controls={panel === 'source' ? bodyId : undefined}
                    aria-pressed={raw && panel === 'source'}
                    onClick={() => {
                      setLine(undefined);
                      setRaw(!(raw && panel === 'source'));
                      setPanel('source');
                    }}
                  />
                )}
                {detail.usedIn.length > 0 && (
                  <IconButton
                    icon={Waypoints}
                    label="Used in"
                    indicator={String(detail.usedIn.length)}
                    alignTip="end"
                    aria-pressed={panel === 'used'}
                    onClick={() =>
                      setPanel(panel === 'used' ? 'source' : 'used')
                    }
                  />
                )}
                <IconButton
                  icon={Info}
                  label="File details"
                  alignTip="end"
                  aria-pressed={panel === 'details'}
                  onClick={() =>
                    setPanel(panel === 'details' ? 'source' : 'details')
                  }
                />
              </div>
            )}
          </header>
          {!binding && !selection.file && detail?.skillSource && (
            <SkillAdaptation
              active={panel === 'adapt'}
              preview={panel === 'source' && !raw}
              updatePath={detail.skillUpdatePath}
              hasBindings={detail.usedIn.length > 0}
              onUpdated={() => setRetry((value) => value + 1)}
              target={{
                serviceId: folder.serviceId,
                checkoutId: folder.checkoutId,
                folderKey: folder.folderKey,
                id: selection.entry.id,
                digest: detail.skillSource.digest,
              }}
            />
          )}
          {detail && panel !== 'adapt' ? (
            <>
              {(!canInspectDocument || panel === 'details') && (
                <code className={styles.path}>{detail.path}</code>
              )}
              {detail.hook && (
                <dl className={styles.hook}>
                  <dt>Event</dt>
                  <dd>{detail.hook.event}</dd>
                  <dt>Matcher</dt>
                  <dd>{detail.hook.matcher ?? 'Any'}</dd>
                  <dt>Actions</dt>
                  <dd>
                    {detail.hook.actions.map((action, index) => (
                      <div key={index}>
                        <code>{action.target ?? action.type}</code>
                      </div>
                    ))}
                  </dd>
                </dl>
              )}
              {selection.entry.kind === 'skill' &&
                (!canInspectDocument || panel === 'used') && (
                  <section className={styles.group} aria-label="Used in">
                    <h4>Used in</h4>
                    {detail.usedIn.length === 0 && (
                      <p className={styles.muted}>
                        연결된 저장 플로우가 없습니다.
                      </p>
                    )}
                    {detail.usedIn.map((use) => (
                      <div
                        className={styles.usage}
                        key={use.id + ':' + use.step}
                      >
                        {navigationBlocked ? (
                          <span>
                            {use.name} · v{use.version} · {use.title}
                          </span>
                        ) : (
                          <a
                            href={
                              '#/design/' +
                              use.id +
                              '?step=' +
                              encodeURIComponent(use.step)
                            }
                            onClick={(event) => {
                              if (
                                event.ctrlKey ||
                                event.metaKey ||
                                event.shiftKey ||
                                event.altKey
                              )
                                return;
                              event.preventDefault();
                              openStep(use.id, use.step);
                            }}
                          >
                            {use.name} · v{use.version} · {use.title}{' '}
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </a>
                        )}
                        {use.sourceChanged && <small>Source changed</small>}
                      </div>
                    ))}
                    {navigationBlocked && detail.usedIn.length > 0 && (
                      <p className={styles.muted}>
                        편집 중인 플로우를 저장하면 해당 노드로 이동할 수
                        있습니다.
                      </p>
                    )}
                  </section>
                )}
              {detail.relations.length > 0 &&
                (!canInspectDocument || panel === 'details' || showMap) && (
                  <section
                    className={showMap ? styles.skillMap : styles.group}
                    aria-label="References"
                  >
                    {showMap ? (
                      <strong>
                        <Component size={16} aria-hidden="true" />
                        {detail.path.split('/').at(-1)}
                      </strong>
                    ) : (
                      <h4>References</h4>
                    )}
                    <ul className={styles.references}>
                      {detail.relations.map((ref, index) => (
                        <li key={index}>
                          <button
                            type="button"
                            className={styles.reference}
                            disabled={!ref.available}
                            onClick={() => openFile(ref.file)}
                          >
                            {showMap ? (
                              <FileText size={16} aria-hidden="true" />
                            ) : (
                              <span>{ref.command ?? ref.label}</span>
                            )}
                            <code>{ref.file}</code>
                            {!ref.available && <small>Unavailable</small>}
                          </button>
                          {!showMap && (
                            <IconButton
                              icon={FileCode2}
                              label={'View declaration at line ' + ref.line}
                              onClick={() => {
                                setRaw(true);
                                if (line === ref.line)
                                  highlighted.current?.focus();
                                setLine(ref.line);
                                setPanel('source');
                              }}
                            />
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              {detail.skillDescription && !raw && panel === 'source' && (
                <dl className={styles.hook}>
                  <dt>When to use</dt>
                  <dd>{detail.skillDescription}</dd>
                </dl>
              )}
              {!detail.hook && panel === 'source' && (
                <div
                  id={bodyId}
                  className={
                    raw || !markdown ? styles.source : styles.documentPreview
                  }
                >
                  {markdown && !raw ? (
                    <MarkdownDocument
                      text={previewText}
                      view="preview"
                      openRelativeLink={relativeLink}
                    />
                  ) : (
                    <pre
                      tabIndex={0}
                      data-markdown-source={markdown ? '' : undefined}
                      aria-label={markdown ? 'Markdown source' : 'Source'}
                    >
                      {renderSource(detail.text)}
                    </pre>
                  )}
                </div>
              )}
            </>
          ) : panel === 'adapt' ? null : error ? (
            <div role="alert" className={styles.detailError}>
              <p>{error}</p>
              <button
                type="button"
                onClick={() => setRetry((value) => value + 1)}
              >
                Retry
              </button>
            </div>
          ) : (
            <p role="status">원문을 읽는 중…</p>
          )}
        </section>
      )}
    </div>
  );
}
