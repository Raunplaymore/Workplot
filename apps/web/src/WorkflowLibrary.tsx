// Library page for saved flows and their inputs.
import { FlowAccess } from './AgentActivity';
import { NativeDialog } from './NativeDialog';
import { Close as DialogClose } from '@radix-ui/react-dialog';
import { ActionButton } from './ActionButton';
import { RunDetailDialog } from './RunDetailDialog';
import { WorkflowSettingsModal } from './WorkflowSettingsModal';
import { PluginActions, WorkflowExport } from './WorkflowPlugin';
import { WorkflowUsage } from './WorkflowLinks';
import { WorkflowImport, WorkflowOrigin } from './WorkflowPackage';
import {
  readMaterialDraft,
  readMaterialSelection,
  storeMaterialSelection,
  storeMaterialDraft,
  emptyMaterialDraft,
} from './material-draft';
import { RequestAttachments } from './RequestAttachments';
import type { RequestFiles } from '@studio/contracts';
import { useEffect, useId, useRef, useState } from 'react';
import { AutoSession } from './AutoSession';
import { WorkflowSchedule, useWorkflowSchedule } from './WorkflowSchedule';
import { SkillRegistration, useSkillRegistration } from './SkillRegistration';
import {
  ActionMenu,
  ActionMenuButton,
  anchorMenu,
  type MenuPosition,
} from './ActionMenu';
import {
  FileText,
  ListChecks,
  ListOrdered,
  Repeat2,
  SlidersHorizontal,
  ChevronDown,
  Download,
  Ellipsis,
  Plus,
  GitBranch,
  History,
  Workflow,
  ArrowRight,
  FileCheck,
  Play,
  Search,
  Settings2,
  ChevronRight,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { IconButton } from './IconButton';
import {
  librarySchema,
  missingInputFields,
  orderedSteps,
  requiredInputFields,
  runViewSchema,
  workflowVersionSchema,
  workFolderContains,
  workFoldersOverlap,
  type RunList,
  type RunMaterial,
  type WorkflowVersion,
} from '@studio/contracts';
import { localJson, localRequest } from './local-request';
import styles from './WorkflowLibrary.module.css';
import {
  FlowIcon,
  FlowStructure,
  ProjectFilter,
  ProjectName,
  RunStatus,
  pendingStatus,
} from './FlowSummary';
import listStyles from './FlowSummary.module.css';

function libraryFilters() {
  const params = new URLSearchParams(location.hash.split('?')[1]);
  return {
    starred: params.get('starred') === '1',
    project: params.get('project') ?? '',
  };
}

function searchText(value: string) {
  return value.trim().normalize().toLocaleLowerCase().replace(/\s+/gu, ' ');
}

function libraryChoice() {
  return location.hash.startsWith('#/library/')
    ? location.hash.slice('#/library/'.length).split('?')[0]!
    : '';
}
function LibraryAutoSession({ run }: { run: RunList[number] }) {
  const [open, setOpen] = useState(false);
  const [eligible, setEligible] = useState(false);
  const [handoffOnly, setHandoffOnly] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const c = new AbortController();
    void localRequest(
      '/workflows/' +
        run.workflowId +
        '/versions/' +
        run.workflowVersion +
        '?expanded=1',
      'GET',
      undefined,
      c.signal,
    )
      .then((r) => r.json())
      .then((data) => {
        const { steps } = workflowVersionSchema.parse(data).definition;
        if (!c.signal.aborted) {
          setEligible(
            steps.some((s) => s.kind === 'review' && s.startNextSession),
          );
          setHandoffOnly(
            !steps.some((s) => s.kind === 'task' && s.tool === 'workplot-ui'),
          );
        }
      })
      .catch((e: Error) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [run.workflowId, run.workflowVersion]);
  if (error) return <p role="alert">{error}</p>;
  return (
    eligible && (
      <>
        <IconButton
          icon={Repeat2}
          label="Session auto-approval"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        />
        {open && (
          <RunDetailDialog
            title="Session auto-approval"
            close={() => setOpen(false)}
          >
            <div className={styles.autoSession}>
              <p>
                {run.name} · v{run.workflowVersion} · {run.id.slice(0, 8)}
              </p>
              <AutoSession id={run.id} canConfigure handoffOnly={handoffOnly} />
            </div>
          </RunDetailDialog>
        )}
      </>
    )
  );
}

export function WorkflowLibrary({
  modelControl,
  onEntries,
  starting,
  rows,
  blockingRuns,
  prepare,
  startSaved,
  develop,
  developmentBusy,
  slotInfo,
  edit,
  editSettings,
  canEdit,
  busy,
}: {
  rows: RunList | null;
  onEntries?: (entries: ReturnType<typeof librarySchema.parse>) => void;
  blockingRuns: RunList;
  developmentBusy: boolean;
  slotInfo: React.ReactNode;
  modelControl: React.ReactNode;
  develop: (
    version: WorkflowVersion,
    request?: string,
    files?: RequestFiles,
    material?: RunMaterial,
  ) => void;
  startSaved: (
    version: WorkflowVersion,
    request?: string,
    files?: RequestFiles,
    material?: RunMaterial,
  ) => void;
  prepare: (
    version: WorkflowVersion,
    request?: string,
    files?: RequestFiles,
  ) => void;
  edit: (id: string) => void;
  editSettings: (id: string) => void;
  canEdit: boolean;
  starting: boolean;
  busy: boolean;
}) {
  const [entries, setEntries] = useState<ReturnType<
    typeof librarySchema.parse
  > | null>(null);
  useEffect(() => {
    if (entries) onEntries?.(entries);
  }, [entries, onEntries]);
  const [filters, setFilters] = useState(libraryFilters);
  type Entry = NonNullable<typeof entries>[number];
  function readFolder(): Entry['location'] {
    const f = new URLSearchParams(location.hash.split('?')[1]).get('folder');
    return f === 'archived' || f === 'trash' ? f : 'active';
  }
  const [folder, setFolder] = useState(readFolder);
  const [menu, setMenu] = useState<{
    item: Entry;
    position: MenuPosition;
  } | null>(null);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [trashConfirmation, setTrashConfirmation] = useState<Entry[] | null>(
    null,
  );
  const cancelTrash = useRef<HTMLButtonElement>(null);
  const [trashing, setTrashing] = useState(false);
  const [trashNotice, setTrashNotice] = useState('');
  const operation = useRef(false);
  async function act(fn: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true;
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '작업 실패');
    } finally {
      operation.current = false;
    }
  }
  async function refresh() {
    setEntries(await localJson(librarySchema, '/library'));
  }
  function changeLocation(
    item: Entry,
    action: 'archive' | 'restore' | 'trash',
  ) {
    return localRequest('/workflows/' + item.id + '/location', 'PUT', {
      from: item.location,
      action,
    });
  }
  async function move(item: Entry, action: 'archive' | 'restore') {
    await changeLocation(item, action);
    await refresh();
  }
  async function withVersion(
    item: Entry,
    fn: (v: WorkflowVersion) => void | Promise<void>,
  ) {
    const v = await localJson(workflowVersionSchema, '/workflows/' + item.id);
    await fn(v);
  }
  const [query, setQuery] = useState(
    () => new URLSearchParams(location.hash.split('?')[1]).get('q') ?? '',
  );
  const [choice, updateChoice] = useState(libraryChoice);
  const [revealChoice, setRevealChoice] = useState(libraryChoice);
  const openRow = useRef<HTMLButtonElement>(null);
  const [panel, setPanel] = useState<'outline' | 'history' | null>(null);
  function setChoice(
    id: string,
    reveal = false,
    nextQuery = query,
    nextFolder = folder,
    replace = false,
    nextFilters = filters,
  ) {
    const params = new URLSearchParams();
    if (nextQuery) params.set('q', nextQuery);
    if (nextFolder !== 'active') params.set('folder', nextFolder);
    if (nextFilters.starred) params.set('starred', '1');
    if (nextFilters.project) params.set('project', nextFilters.project);
    setFilters(nextFilters);
    updateChoice(id);
    setRevealChoice(reveal ? id : '');
    setMenu(null);
    setPanel(null);
    const url =
      '#/library' + (id ? '/' + id : '') + (params.size ? '?' + params : '');
    if (url !== location.hash)
      window.history[replace ? 'replaceState' : 'pushState'](null, '', url);
  }
  useEffect(() => {
    const sync = () => {
      const id = libraryChoice();
      updateChoice(id);
      setRevealChoice(id);
      setFolder(readFolder());
      setFilters(libraryFilters());
      setQuery(new URLSearchParams(location.hash.split('?')[1]).get('q') ?? '');
      setMenu(null);
      setPanel(null);
      setSelection(null);
      setTrashConfirmation(null);
      setTrashNotice('');
    };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const requested = entries?.find((item) => item.id === choice);
  const currentFolder = requested?.location ?? folder;

  const [record, setRecord] = useState<WorkflowVersion | null>(null);
  const [exporting, setExporting] = useState<WorkflowVersion | null>(null);
  const [result, setResult] = useState<{ id: string; file: string } | null>(
    null,
  );
  const [error, setError] = useState('');
  const [favBusy, setFavBusy] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    localRequest('/library', 'GET', undefined, c.signal)
      .then((r) => r.json())
      .then((data) => {
        if (!c.signal.aborted) setEntries(librarySchema.parse(data));
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, []);
  const historyByFlow = new Map<string, RunList>();
  for (const row of rows ?? []) {
    const list = historyByFlow.get(row.workflowId) ?? [];
    list.push(row);
    historyByFlow.set(row.workflowId, list);
  }
  const activity = (id: string) => historyByFlow.get(id)?.[0]?.recordedAt ?? '';
  const folderEntries = (entries ?? []).filter(
    (entry) => entry.location === currentFolder,
  );
  const search = searchText(query);
  const terms = search.split(' ');
  function filterList(next: typeof filters) {
    setSelection(null);
    setTrashNotice('');
    setFolder(currentFolder);
    setChoice('', false, query, currentFolder, false, next);
  }
  const matched = folderEntries
    .filter((entry) => {
      if (entry.id === choice) return true;
      if (
        filters.project &&
        filters.project !== (entry.projectName ?? entry.project)
      )
        return false;
      const text = searchText(
        [
          entry.name,
          entry.goal,
          entry.project,
          entry.projectName,
          ...(entry.tags ?? []).map((tag) => '#' + tag),
        ]
          .filter(Boolean)
          .join(' '),
      );
      return terms.every((term) => text.includes(term));
    })
    .sort(
      (a, b) =>
        Number(searchText(b.name) === search) -
          Number(searchText(a.name) === search) ||
        Number(b.favorite) - Number(a.favorite) ||
        activity(b.id).localeCompare(activity(a.id)) ||
        b.savedAt.localeCompare(a.savedAt),
    );
  const starred = matched.filter((item) => item.favorite);
  const visible = filters.starred ? starred : matched;
  const selectedFlows = selection
    ? visible.filter(
        (item) => selection.has(item.id) && item.location !== 'trash',
      )
    : [];
  function toggleSelection(id: string, checked: boolean) {
    setSelection((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  function confirmMoveToTrash() {
    if (!trashConfirmation?.length) return;
    void act(async () => {
      setTrashConfirmation(null);
      setTrashing(true);
      setTrashNotice('');
      const moved = new Set<string>();
      const failed = new Set<string>();
      try {
        for (const item of trashConfirmation) {
          try {
            await changeLocation(item, 'trash');
            moved.add(item.id);
          } catch {
            failed.add(item.id);
          }
        }
        setEntries(
          (items) =>
            items?.map((item) =>
              moved.has(item.id) ? { ...item, location: 'trash' } : item,
            ) ?? null,
        );
        if (moved.has(choice)) {
          setFolder(currentFolder);
          setChoice('', false, query, currentFolder, true);
        }
        setSelection((current) => (current && failed.size ? failed : null));
        setTrashNotice(
          [
            moved.size ? moved.size + '개 플로우를 휴지통으로 옮겼습니다.' : '',
            failed.size ? failed.size + '개를 옮기지 못했습니다.' : '',
          ]
            .filter(Boolean)
            .join(' '),
        );
        if (failed.size) await refresh().catch(() => {});
      } finally {
        setTrashing(false);
      }
    });
  }
  const selected = requested;
  const id = selected?.id;
  const [requestDraft, setRequestDraft] = useState({ key: '', text: '' });
  const requestKey = id + '/' + selected?.version;
  const [filesDraft, setFilesDraft] = useState<{
    key: string;
    files: RequestFiles;
  }>();
  const files = filesDraft?.key === requestKey ? filesDraft.files : undefined;
  const attached =
    files && (files.references.length || files.workspace) ? files : undefined;
  const request = requestDraft.key === requestKey ? requestDraft.text : '';
  const selectedVersion = selected?.version;
  const runs = historyByFlow.get(id ?? '') ?? [];
  const activeRun = runs.find((r) =>
    ['queued', 'running', 'waiting'].includes(r.status),
  );
  const waiting = runs.filter((r) => r.status === 'waiting');
  const last = runs.find((r) => r.status === 'completed');
  const lastId = last?.id;
  useEffect(() => {
    const c = new AbortController();
    setRecord(null);
    setError('');
    if (id && selectedVersion)
      localRequest(
        '/workflows/' + id + '/versions/' + selectedVersion,
        'GET',
        undefined,
        c.signal,
      )
        .then((r) => r.json())
        .then((data) => {
          if (!c.signal.aborted) setRecord(workflowVersionSchema.parse(data));
        })
        .catch((e) => {
          if (!c.signal.aborted) setError(e.message);
        });
    return () => c.abort();
  }, [id, selectedVersion]);
  useEffect(() => {
    const c = new AbortController();
    setResult(null);
    if (lastId)
      void (async () => {
        const state = await localJson(
          runViewSchema,
          '/runs/' + lastId + '/view',
          'GET',
          undefined,
          c.signal,
        );
        const file = state.results.at(-1);
        if (file && !c.signal.aborted) setResult({ id: lastId, file });
      })().catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [lastId]);
  async function favorite(entry: NonNullable<typeof selected>) {
    setFavBusy(true);
    try {
      await localRequest('/workflows/' + entry.id + '/favorite', 'PUT', {
        favorite: !entry.favorite,
      });
      if (entry.favorite && filters.starred && entry.id === choice)
        setChoice('', false, query, currentFolder, true);
      setEntries(
        (items) =>
          items?.map((item) =>
            item.id === entry.id
              ? { ...item, favorite: !entry.favorite }
              : item,
          ) ?? null,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : '즐겨찾기 변경 실패');
    } finally {
      setFavBusy(false);
    }
  }
  const version =
    record?.id === id && record?.version === selectedVersion ? record : null;
  useEffect(() => {
    document.title = version
      ? version.definition.name + ' · Flows · Workplot'
      : 'Flows · Workplot';
  }, [version]);
  const menuItem = menu?.item;
  const [loadedMenuVersion, setLoadedMenuVersion] =
    useState<WorkflowVersion | null>(null);
  const menuVersion = [version, loadedMenuVersion].find(
    (flow) =>
      flow && flow.id === menuItem?.id && flow.version === menuItem?.version,
  );
  useEffect(() => {
    if (!menuItem || menuVersion) return;
    const c = new AbortController();
    localRequest(
      '/workflows/' + menuItem.id + '/versions/' + menuItem.version,
      'GET',
      undefined,
      c.signal,
    )
      .then((r) => r.json())
      .then((data) => {
        if (!c.signal.aborted)
          setLoadedMenuVersion(workflowVersionSchema.parse(data));
      })
      .catch(() => {});
    return () => c.abort();
  }, [menuItem, menuVersion]);
  useEffect(() => {
    if (!revealChoice || revealChoice !== choice || !version) return;
    openRow.current?.focus({ preventScroll: true });
    openRow.current?.scrollIntoView({ block: 'nearest' });
    setRevealChoice('');
  }, [choice, revealChoice, version]);
  async function selectSaved(flow: WorkflowVersion) {
    await refresh();
    setRecord(flow);
    setQuery('');
    setFolder('active');
    setChoice(flow.id, true, '', 'active', false, {
      starred: false,
      project: '',
    });
  }
  const plugin = version?.definition.plugin;
  const hasAssignedTools =
    version?.definition.steps.every(
      (step) => step.kind !== 'task' || step.agent !== 'unassigned',
    ) ?? false;
  const runPlugin = version && plugin && (
    <IconButton
      icon={Play}
      label="Run plugin"
      indicator="Run plugin"
      className={styles.launch}
      aria-haspopup="dialog"
      disabled={busy}
      onClick={() => prepare(version, request.trim() || undefined, attached)}
    />
  );
  const pluginActions = version && plugin && currentFolder === 'active' && (
    <PluginActions
      key={'plugin-' + version.id + '/' + version.version}
      flow={version}
      targets={(entries ?? []).filter((x) => x.location === 'active')}
      saved={selectSaved}
      editSteps={canEdit ? () => edit(version.id) : undefined}
    />
  );
  const expanded = requested && (
    <article
      id={'flow-panel-' + choice}
      className={styles.detail}
      aria-label={requested.name}
    >
      {!version && (
        <p role={error ? 'alert' : 'status'}>
          {error || '플로우를 불러오는 중…'}
        </p>
      )}
      {version && (
        <>
          <div className={styles.detailHeader}>
            {version.definition.goal && (
              <p title={version.definition.goal}>{version.definition.goal}</p>
            )}
            <div className={styles.detailTools} data-compact-tools>
              {(!plugin || currentFolder !== 'active') && (
                <IconButton
                  icon={Workflow}
                  indicator="Edit"
                  label={'Edit saved v' + version.version}
                  onClick={() => edit(version.id)}
                  disabled={!canEdit || currentFolder === 'trash'}
                />
              )}
              {currentFolder !== 'trash' && (
                <LibrarySettings
                  key={version.id + '/' + version.version}
                  flow={version}
                  canEdit={canEdit}
                  editSettings={editSettings}
                />
              )}
              {currentFolder !== 'trash' && (
                <IconButton
                  icon={Download}
                  label="Export"
                  aria-haspopup="dialog"
                  onClick={() => setExporting(version)}
                />
              )}

              <IconButton
                icon={ListOrdered}
                label="Flow steps"
                aria-haspopup="dialog"
                onClick={() => setPanel('outline')}
              />
              {runs.length > 0 && (
                <IconButton
                  icon={History}
                  label={'Run history (' + runs.length + ')'}
                  aria-haspopup="dialog"
                  onClick={() => setPanel('history')}
                />
              )}
            </div>
          </div>

          <ol className={styles.path} aria-label="Steps">
            {orderedSteps(version.definition).map((step, i) => (
              <li key={step.id}>
                {i > 0 && <ArrowRight size={14} aria-hidden="true" />}
                {step.kind === 'review' ? (
                  <FileCheck size={15} aria-hidden="true" />
                ) : (
                  <FlowIcon name={step.title} bare />
                )}
                <span title={step.title}>{step.title}</span>
              </li>
            ))}
          </ol>
          {activeRun && (
            <section
              className={styles.activeStrip}
              data-waiting={waiting.length > 0}
              aria-label="Current run"
            >
              <span className={styles.sectionLabel}>
                {waiting.length ? 'Needs attention' : 'Current run'}
              </span>
              <nav
                className={styles.waitingActions}
                aria-label={
                  waiting.length ? 'Awaiting input' : 'Current execution'
                }
              >
                {(waiting.length ? waiting : [activeRun]).map((row) => (
                  <div key={row.id} className={styles.activeRow}>
                    {row.status === 'waiting' ? (
                      <WaitingTarget
                        row={row}
                        distinguish={
                          waiting.filter(
                            (r) => r.workflowVersion === row.workflowVersion,
                          ).length > 1
                        }
                      />
                    ) : (
                      <a
                        className={styles.activeLink}
                        href={'#/runs/' + row.id}
                      >
                        {row.status === 'queued' ? 'Queued' : 'Running'} · v
                        {row.workflowVersion}
                        <ChevronRight size={16} aria-hidden="true" />
                      </a>
                    )}
                    {currentFolder !== 'trash' && (
                      <LibraryAutoSession run={row} />
                    )}
                  </div>
                ))}
              </nav>
            </section>
          )}

          <div className={styles.result}>
            {last && (
              <a
                className={styles.resultLink}
                title={result?.id === last.id ? result.file : undefined}
                aria-label={
                  'Open result · ' + last.name + ' · v' + last.workflowVersion
                }
                href={
                  '#/runs/' +
                  last.id +
                  (result?.id === last.id
                    ? '?file=' + encodeURIComponent(result.file)
                    : '')
                }
              >
                <FileText size={16} aria-hidden="true" />
                <span>
                  {result?.id === last.id ? result.file : 'Latest result'}
                </span>
                <small className={listStyles.version}>
                  v{last.workflowVersion}
                </small>
                <ChevronRight size={15} aria-hidden="true" />
              </a>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
          {currentFolder !== 'trash' && (
            <LibraryInputs
              key={version.id + '/' + version.version}
              version={version}
              busy={busy || !hasAssignedTools}
              starting={starting}
              canWorktree={
                !!(attached?.workspace || version.definition.projectFolder) &&
                version.definition.steps.some(
                  (s) =>
                    s.kind === 'task' &&
                    !s.workflowRef &&
                    (s.agent ?? 'codex') === 'codex',
                )
              }
              developmentBusy={developmentBusy || !hasAssignedTools}
              start={(material) =>
                startSaved(
                  version,
                  request.trim() || undefined,
                  attached,
                  material,
                )
              }
              develop={(material) =>
                develop(
                  version,
                  request.trim() || undefined,
                  attached,
                  material,
                )
              }
              slotInfo={slotInfo}
              blockingRuns={blockingRuns
                .filter(
                  (row) =>
                    attached?.workspace &&
                    row.writeFolder &&
                    workFoldersOverlap(attached.workspace, row.writeFolder) &&
                    !(
                      row.isolatedTask &&
                      workFolderContains(row.writeFolder, attached.workspace)
                    ),
                )
                .map((row) => ({
                  ...row,
                  name:
                    entries?.find((entry) => entry.id === row.workflowId)
                      ?.name ?? row.name,
                }))}
              pluginLaunch={runPlugin}
              customOptions={Boolean(request.trim() || attached)}
            >
              {modelControl}
              <label className={styles.taskRequest}>
                이번 작업 요청 <small>선택</small>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={request}
                  placeholder="이번 실행에서 맡길 일을 적어 주세요."
                  onChange={(e) =>
                    setRequestDraft({
                      key: requestKey,
                      text: e.target.value,
                    })
                  }
                />
              </label>
              <RequestAttachments
                key={requestKey}
                value={files ?? { references: [] }}
                change={(files) => setFilesDraft({ key: requestKey, files })}
              />
            </LibraryInputs>
          )}

          <WorkflowOrigin
            key={'origin-' + version.id + '/' + version.version}
            flow={version}
          />
          {plugin ||
          version.definition.project ||
          version.definition.tags?.length ? (
            <small aria-label="Classification">
              {[
                plugin && 'Plugin · v' + version.version,
                version.definition.project,
                ...(version.definition.tags ?? [])
                  .filter((tag) => !plugin || tag !== 'plugin')
                  .map((tag) => '#' + tag),
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          ) : null}
          {plugin && (
            <dl className={styles.pluginContract}>
              <dt>Input</dt>
              <dd>{plugin.input}</dd>
              <dt>Output</dt>
              <dd>{plugin.output}</dd>
            </dl>
          )}
          {plugin && pluginActions}

          {panel === 'outline' && (
            <RunDetailDialog
              title="Flow steps"
              description={requested.name}
              close={() => setPanel(null)}
            >
              {version.definition.goal && <p>{version.definition.goal}</p>}
              <section className={styles.outline} aria-label="Flow outline">
                <ol>
                  {orderedSteps(version.definition).map((step) => (
                    <li key={step.id}>{step.title}</li>
                  ))}
                </ol>
                {requiredInputFields(version.definition).length > 0 && (
                  <p>
                    <strong>Required input</strong>
                    <br />
                    {requiredInputFields(version.definition).join(' · ')}
                  </p>
                )}
                <WorkflowUsage
                  key={version.id + '/' + version.version}
                  id={version.id}
                />
              </section>
            </RunDetailDialog>
          )}
          {panel === 'history' && (
            <RunDetailDialog
              title="Run history"
              description={requested.name}
              close={() => setPanel(null)}
            >
              <div className={styles.history}>
                <ul>
                  {runs.map((row) => (
                    <li key={row.id}>
                      <a href={'#/runs/' + row.id}>
                        {row.name} · v{row.workflowVersion}
                      </a>{' '}
                      <time dateTime={row.recordedAt}>
                        {new Date(row.recordedAt).toLocaleString('ko-KR')}
                      </time>
                    </li>
                  ))}
                </ul>
              </div>
            </RunDetailDialog>
          )}
        </>
      )}
    </article>
  );
  return (
    <section className={styles.library} aria-label="Flows">
      {exporting && (
        <WorkflowExport
          flow={exporting}
          close={() => setExporting(null)}
          saved={selectSaved}
        />
      )}
      {trashConfirmation && (
        <RunDetailDialog
          title="Move to Trash?"
          description={
            trashConfirmation.length +
            '개 플로우를 휴지통으로 옮깁니다. Trash에서 Restore로 복원할 수 있습니다. 등록된 예약은 일시 정지됩니다.'
          }
          compact
          initialFocus={cancelTrash}
          close={() => setTrashConfirmation(null)}
          footer={
            <>
              <ActionButton
                ref={cancelTrash}
                onClick={() => setTrashConfirmation(null)}
              >
                Cancel
              </ActionButton>
              <ActionButton emphasis="primary" onClick={confirmMoveToTrash}>
                Move to Trash
              </ActionButton>
            </>
          }
        >
          <ul>
            {trashConfirmation.map((item) => (
              <li key={item.id}>{item.name}</li>
            ))}
          </ul>
        </RunDetailDialog>
      )}
      <div className={styles.list + ' ' + listStyles.listPage}>
        <div className={listStyles.top}>
          <h2 className={listStyles.title} aria-hidden="true">
            Flows
          </h2>
          <ProjectFilter
            names={folderEntries.map(
              (item) => item.projectName ?? item.project,
            )}
            value={filters.project}
            disabled={trashing}
            select={(project) => filterList({ ...filters, project })}
          />
          <label className={listStyles.search}>
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search by name, goal, project or tag"
              placeholder="Search flows"
              value={query}
              disabled={trashing}
              onChange={(e) => {
                if (selection) setSelection(new Set());
                setTrashNotice('');
                setFolder(currentFolder);
                setQuery(e.target.value);
                setChoice('', false, e.target.value, currentFolder, true);
              }}
              onKeyDown={(e) => {
                if (
                  !selection &&
                  e.key === 'Enter' &&
                  !e.nativeEvent.isComposing &&
                  query.trim() &&
                  visible.length === 1
                ) {
                  e.preventDefault();
                  setChoice(visible[0]!.id, true, query, currentFolder);
                }
              }}
            />
          </label>
        </div>
        <div className={styles.libraryToolbar}>
          <div className={listStyles.tabs}>
            <button
              aria-pressed={!filters.starred}
              disabled={trashing}
              onClick={() => filterList({ ...filters, starred: false })}
            >
              All <strong>{entries ? matched.length : '—'}</strong>
            </button>
            <button
              aria-pressed={filters.starred}
              disabled={trashing}
              onClick={() => filterList({ ...filters, starred: true })}
            >
              Starred <strong>{entries ? starred.length : '—'}</strong>
            </button>
          </div>
          <select
            aria-label="플로우 위치"
            value={currentFolder}
            disabled={trashing}
            onChange={(e) => {
              setSelection(null);
              setTrashNotice('');
              setFolder(e.target.value as Entry['location']);
              setChoice(
                '',
                false,
                query,
                e.target.value as Entry['location'],
                false,
                { starred: false, project: '' },
              );
              setMenu(null);
            }}
          >
            <option value="active">Active</option>
            <option value="archived">Archive</option>
            <option value="trash">Trash</option>
          </select>
          <div className={styles.libraryActions}>
            {!selection && <WorkflowImport imported={selectSaved} />}
            {selection && (
              <IconButton
                icon={Trash2}
                label={
                  'Move ' + selectedFlows.length + ' selected flows to Trash'
                }
                indicator={'Move to Trash (' + selectedFlows.length + ')'}
                className={styles.trashSelection}
                aria-haspopup="dialog"
                disabled={!selectedFlows.length || trashing}
                onClick={() => setTrashConfirmation(selectedFlows)}
              />
            )}
            {(selection ||
              (currentFolder !== 'trash' && visible.length > 0)) && (
              <IconButton
                icon={selection ? X : ListChecks}
                label={selection ? 'Cancel selection' : 'Select flows'}
                indicator={selection ? undefined : 'Select'}
                disabled={trashing}
                onClick={() => {
                  if (selection) setSelection(null);
                  else {
                    setFolder(currentFolder);
                    setChoice('', false, query, currentFolder, true);
                    setSelection(new Set());
                  }
                  setTrashNotice('');
                }}
              />
            )}
          </div>
        </div>
        {trashNotice && (
          <p role="status" className={styles.searchCount}>
            {trashNotice}
          </p>
        )}
        {query.trim() && entries && (
          <p className={styles.searchCount} role="status">
            {visible.length}개 흐름
          </p>
        )}
        {choice && entries && !requested && (
          <p role="alert">이 주소의 플로우를 찾을 수 없습니다.</p>
        )}
        {entries && !requested && error && <p role="alert">{error}</p>}
        {entries && visible.length > 0 && !selection && (
          <div className={styles.columns} aria-hidden="true">
            <span>Flow</span>
            <span className={styles.project}>Project</span>
            <span className={styles.structure}>Structure</span>
            <span>Latest run</span>
          </div>
        )}
        {entries === null ? (
          error ? (
            <p role="alert">
              목록을 가져오지 못했습니다.{' '}
              <button
                onClick={() => {
                  setError('');
                  void act(refresh);
                }}
              >
                Retry
              </button>
            </p>
          ) : (
            <p>목록을 불러오는 중…</p>
          )
        ) : !visible.length ? (
          <p>
            {currentFolder === 'archived' && !folderEntries.length
              ? '보관한 플로우가 없습니다.'
              : filters.starred && !query && !filters.project
                ? '즐겨찾기한 플로우가 없습니다.'
                : entries.length
                  ? '검색 결과가 없습니다.'
                  : '저장한 플로우가 없습니다.'}{' '}
            {query && (
              <button
                onClick={() => {
                  if (selection) setSelection(new Set());
                  setTrashNotice('');
                  setQuery('');
                  setChoice('', false, '', currentFolder, true);
                }}
              >
                Clear search
              </button>
            )}
            {!entries.length && <a href="#/design">플로우 설계 열기</a>}
          </p>
        ) : (
          <ul>
            {visible.map((item) => {
              if (selection) {
                return (
                  <li key={item.id}>
                    <label
                      className={styles.selectionRow}
                      data-selected={selection.has(item.id)}
                    >
                      <input
                        type="checkbox"
                        checked={selection.has(item.id)}
                        disabled={trashing}
                        onChange={(e) =>
                          toggleSelection(item.id, e.currentTarget.checked)
                        }
                      />
                      <strong>{item.name}</strong>
                    </label>
                  </li>
                );
              }
              const history = historyByFlow.get(item.id);
              const latest = history?.[0];
              const olderPending = history?.find(
                (r) =>
                  r.status === 'waiting' && r !== latest && !r.quotaRetryAt,
              );
              return (
                <li key={item.id} data-expanded={item.id === choice}>
                  <div
                    className={styles.flowRow}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setMenu({
                        item,
                        position: {
                          x: e.clientX,
                          y: e.clientY,
                          anchor:
                            e.currentTarget.querySelector(
                              'button[aria-haspopup="menu"]',
                            ) ?? undefined,
                        },
                      });
                    }}
                    onKeyDown={(e) => {
                      if (
                        (e.shiftKey && e.key === 'F10') ||
                        e.key === 'ContextMenu'
                      ) {
                        e.preventDefault();
                        setMenu({
                          item,
                          position: anchorMenu(e.target as Element),
                        });
                      }
                    }}
                  >
                    <div className={styles.itemInfo}>
                      <button
                        ref={item.id === choice ? openRow : undefined}
                        aria-label={item.name}
                        aria-description={'저장 v' + item.version}
                        aria-expanded={item.id === choice}
                        aria-controls={
                          item.id === choice
                            ? 'flow-panel-' + item.id
                            : undefined
                        }
                        onClick={() =>
                          setChoice(
                            item.id === choice ? '' : item.id,
                            false,
                            query,
                            currentFolder,
                          )
                        }
                      >
                        <ChevronRight size={15} aria-hidden="true" />
                        <FlowIcon name={item.name} />
                        <strong title={item.name}>{item.name}</strong>
                        <FlowAccess version={item.version} id={item.id} />
                        <small
                          aria-hidden="true"
                          className={listStyles.version}
                        >
                          v{item.version}
                        </small>
                      </button>
                    </div>
                    <span className={styles.project}>
                      <ProjectName name={item.projectName ?? item.project} />
                    </span>
                    <span className={styles.structure}>
                      <FlowStructure steps={item.structure} />
                    </span>
                    <div className={styles.latest}>
                      {latest ? (
                        <>
                          {latest.status === 'failed' &&
                          !latest.quotaRetryAt ? (
                            <a
                              className={styles.failureLink}
                              aria-label="최근 실행 실패 로그 열기"
                              href={'#/runs/' + latest.id + '/log'}
                            >
                              <RunStatus row={latest} />
                            </a>
                          ) : (
                            <RunStatus row={latest} />
                          )}
                          {item.version !== latest.workflowVersion && (
                            <small>
                              실행 v{latest.workflowVersion}
                              {!history?.some(
                                (row) => row.workflowVersion === item.version,
                              ) && ' · 최신 버전 실행 전'}
                            </small>
                          )}
                          {olderPending && (
                            <small>
                              v{olderPending.workflowVersion} ·{' '}
                              {pendingStatus(olderPending)}
                            </small>
                          )}
                        </>
                      ) : (
                        <span>{rows ? '실행 전' : '기록 확인 중'}</span>
                      )}
                    </div>
                    <button
                      onClick={() => void favorite(item)}
                      data-tip={
                        item.favorite
                          ? 'Remove from favorites'
                          : 'Add to favorites'
                      }
                      aria-pressed={item.favorite}
                      aria-label={item.name + ' · Toggle favorite'}
                      disabled={favBusy}
                    >
                      <Star
                        size={16}
                        fill={item.favorite ? 'currentColor' : 'none'}
                        aria-hidden="true"
                      />
                    </button>
                    <ActionMenuButton
                      label={item.name + ' · Menu'}
                      expanded={menu?.item.id === item.id}
                      change={(position) =>
                        setMenu(position ? { item, position } : null)
                      }
                    />
                  </div>
                  {item.id === choice && expanded}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {menu && (
        <ActionMenu
          position={menu.position}
          close={() => setMenu(null)}
          label={menu.item.name + ' 작업'}
          items={[
            ...(menu.item.location !== 'trash'
              ? [
                  {
                    label: 'Run with new input…',
                    disabled: busy,
                    action: () =>
                      void act(() => withVersion(menu.item, prepare)),
                  },
                  {
                    label: 'Run saved input',
                    disabled:
                      busy ||
                      !menuVersion?.definition.input?.trim() ||
                      menuVersion.definition.steps.some(
                        (s) => s.kind === 'task' && s.agent === 'unassigned',
                      ),
                    action: () =>
                      void act(() => withVersion(menu.item, startSaved)),
                  },
                  {
                    label: 'Edit',
                    divider: true,
                    disabled: !canEdit,
                    action: () => edit(menu.item.id),
                  },
                  {
                    label: 'Export flow',
                    action: () =>
                      void act(() => withVersion(menu.item, setExporting)),
                  },
                  {
                    label: 'Duplicate',
                    action: () =>
                      void act(() =>
                        withVersion(menu.item, async (v) => {
                          const duplicate = await localJson(
                            workflowVersionSchema,
                            '/workflows',
                            'POST',
                            {
                              ...v.definition,
                              name: v.definition.name.slice(0, 90) + ' 복사본',
                            },
                          );
                          await refresh();
                          setQuery('');
                          setFolder('active');
                          setChoice(duplicate.id, true, '', 'active', false, {
                            starred: false,
                            project: '',
                          });
                        }),
                      ),
                  },
                ]
              : []),
            menu.item.location === 'active'
              ? {
                  label: 'Move to archive',
                  hint: 'Keep schedule',
                  divider: true,
                  action: () => void act(() => move(menu.item, 'archive')),
                }
              : {
                  label: 'Restore',
                  divider: menu.item.location !== 'trash',
                  hint:
                    menu.item.location === 'trash'
                      ? 'Restore to original list with schedule paused'
                      : undefined,
                  action: () => void act(() => move(menu.item, 'restore')),
                },
            ...(menu.item.location !== 'trash'
              ? [
                  {
                    label: 'Move to trash',
                    hint: 'Pause schedule',
                    danger: true,
                    disabled: trashing,
                    action: () => setTrashConfirmation([menu.item]),
                  },
                ]
              : []),
          ]}
        />
      )}
    </section>
  );
}

function LibrarySettings({
  flow,
  canEdit,
  editSettings,
}: {
  flow: WorkflowVersion;
  canEdit: boolean;
  editSettings: (id: string) => void;
}) {
  const [visited, setVisited] = useState(false);
  const schedule = useWorkflowSchedule(flow, visited);
  const skills = useSkillRegistration(flow, visited);
  return (
    <WorkflowSettingsModal
      trigger={
        <IconButton icon={Settings2} label="Flow settings" alignTip="end" />
      }
      description={
        <>
          {flow.definition.name} · 저장 버전 v{flow.version}
        </>
      }
      onOpenChange={(open) => {
        if (open) setVisited(true);
      }}
    >
      <DialogClose disabled={!canEdit} onClick={() => editSettings(flow.id)}>
        Loop settings ·{' '}
        {flow.definition.steps.some(
          (s) => s.kind === 'review' && s.startNextSession,
        )
          ? 'Next session after approval'
          : 'Run once'}
      </DialogClose>
      <WorkflowSchedule state={schedule} />
      <SkillRegistration state={skills} />
    </WorkflowSettingsModal>
  );
}

function WaitingTarget({
  row,
  distinguish,
}: {
  row: RunList[number];
  distinguish: boolean;
}) {
  const [target, setTarget] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void localRequest(
      '/runs/' + row.id + '/view',
      'GET',
      undefined,
      controller.signal,
    )
      .then((r) => r.json())
      .then((data) => {
        const view = runViewSchema.parse(data);
        if (controller.signal.aborted) return;
        if (!view.gate) {
          setTarget('');
          return;
        }
        const label = view.gate.startNextSession
          ? 'Next session'
          : view.gate.kind === 'question'
            ? view.gate.form?.field.prompt || view.gate.text
            : view.results.at(-1);
        setTarget(label || '');
      })
      .catch(() => {});
    return () => controller.abort();
  }, [row]);
  const action =
    row.gateKind === 'question'
      ? 'Answer question'
      : row.gateStartsNextSession
        ? 'Review next session'
        : 'Review document';
  const label =
    target ||
    (row.gateKind === 'question'
      ? 'Question'
      : row.gateStartsNextSession
        ? 'Next session'
        : 'Pending review');
  return (
    <a
      href={'#/runs/' + row.id + '/review'}
      aria-label={
        action +
        ' · ' +
        label +
        ' · v' +
        row.workflowVersion +
        (distinguish ? ' · ' + row.id.slice(0, 8) : '')
      }
    >
      <span className={styles.targetName}>{label}</span>
      <small>
        v{row.workflowVersion}
        {distinguish && ' · ' + row.id.slice(0, 8)}
      </small>
      <ChevronRight size={16} aria-hidden="true" />
    </a>
  );
}

function blockingGate(row: RunList[number]) {
  return row.status === 'waiting' && !row.quotaRetryAt
    ? row.gateKind
    : undefined;
}

function BlockingRunLink({
  row,
  distinguish,
}: {
  row: RunList[number];
  distinguish: boolean;
}) {
  const gate = blockingGate(row);
  const status =
    gate === 'review'
      ? pendingStatus(row)
      : gate === 'question'
        ? '답변 대기'
        : row.status === 'unknown'
          ? '종료 상태 미확인'
          : row.quotaRetryAt
            ? '사용 한도 대기'
            : row.status === 'queued'
              ? '실행 준비 중'
              : row.status === 'waiting'
                ? '실행 대기'
                : '실행 중';
  return (
    <a
      className={styles.blockingLink}
      href={'#/runs/' + row.id + (gate ? '/review' : '')}
    >
      <span>
        <strong>{row.name}</strong>
        <small data-attention={Boolean(gate)}>
          {status} · v{row.workflowVersion}
          {distinguish && ' · ' + row.id.slice(0, 8)}
        </small>
      </span>
      <ChevronRight size={16} aria-hidden="true" />
    </a>
  );
}

function RunBlockers({ id, runs }: { id: string; runs: RunList }) {
  const [showAll, setShowAll] = useState(false);
  const ordered = [...runs].sort(
    (a, b) =>
      Number(Boolean(blockingGate(b))) - Number(Boolean(blockingGate(a))),
  );
  const primary = ordered[0];
  if (!primary) return null;
  const distinguish = (row: RunList[number]) =>
    runs.some(
      (other) =>
        other.id !== row.id &&
        other.name === row.name &&
        other.workflowVersion === row.workflowVersion,
    );
  return (
    <section className={styles.blockers} aria-labelledby={id}>
      <h4 id={id}>Run blocked</h4>
      <p id={id + '-reason'}>같은 작업 폴더를 사용 중인 실행이 있습니다.</p>
      <div className={styles.blockerRow} id={id + '-runs'}>
        <BlockingRunLink row={primary} distinguish={distinguish(primary)} />
        {ordered.length > 1 && (
          <IconButton
            icon={Ellipsis}
            label="View all blocking runs"
            indicator={'+' + (ordered.length - 1)}
            alignTip="end"
            aria-haspopup="dialog"
            onClick={() => setShowAll(true)}
          />
        )}
      </div>
      {showAll && (
        <RunDetailDialog title="Blocking runs" close={() => setShowAll(false)}>
          <ul className={styles.blockerList}>
            {ordered.map((row) => (
              <li key={row.id}>
                <BlockingRunLink row={row} distinguish={distinguish(row)} />
              </li>
            ))}
          </ul>
        </RunDetailDialog>
      )}
    </section>
  );
}

function LibraryInputs({
  canWorktree,
  version,
  busy,
  starting,
  developmentBusy,
  blockingRuns,
  start,
  develop,
  slotInfo,
  pluginLaunch,
  children,
  customOptions,
}: {
  version: WorkflowVersion;
  busy: boolean;
  starting: boolean;
  developmentBusy: boolean;
  canWorktree: boolean;
  blockingRuns: RunList;
  start: (material?: RunMaterial) => void;
  develop: (material?: RunMaterial) => void;
  slotInfo: React.ReactNode;
  pluginLaunch: React.ReactNode;
  children: React.ReactNode;
  customOptions: boolean;
}) {
  const [selection, setSelection] = useState(() =>
    readMaterialSelection(version),
  );
  const { materials, index } = selection;
  const [selectionStored, setSelectionStored] = useState(true);
  function selectMaterial(next: typeof selection) {
    const stored = storeMaterialSelection(version, next);
    setSelectionStored(stored);
    setSelection(next);
    return stored;
  }
  const [adding, setAdding] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsId = useId();
  const pickerId = useId();
  const reasonId = useId();
  const blocked = blockingRuns.length > 0;
  const material = materials[index];
  const saved = version.definition.input?.trim();
  const source = material?.source ?? saved;
  const name = (m: RunMaterial) => m.name || m.source.split('\n')[0]!;
  const selected = material
    ? name(material)
    : saved
      ? 'Saved input'
      : 'Select input';
  return (
    <section className={styles.controls} aria-label="New run">
      {(!version.definition.plugin || saved) && (
        <div role="group" aria-label="Input" className={styles.inputBar}>
          <span className={styles.sectionLabel}>
            Input · v{version.version}
          </span>
          <div className={styles.inputField}>
            {source && (
              <button
                type="button"
                className={styles.selector}
                popoverTarget={pickerId}
                aria-label={'Select input · ' + selected}
                disabled={!source}
              >
                <FileText size={16} aria-hidden="true" />
                <span>
                  {selected}
                  <small className={styles.inputExcerpt}>
                    {source.trim().replace(/\s+/g, ' ').slice(0, 120)}
                  </small>
                </span>
                <ChevronDown size={15} aria-hidden="true" />
              </button>
            )}
            <div id={pickerId} popover="auto" className={styles.inputPicker}>
              {materials.length > 0 ? (
                <label>
                  Input
                  <select
                    size={Math.min(
                      5,
                      Math.max(2, materials.length + Number(!!saved)),
                    )}
                    value={index}
                    onChange={(e) =>
                      selectMaterial({
                        materials,
                        index: Number(e.target.value),
                      })
                    }
                  >
                    {saved && (
                      <option value={-1}>
                        Saved input · v{version.version}
                      </option>
                    )}
                    {materials.map((m, i) => (
                      <option key={i} value={i}>
                        {name(m)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <strong>
                  {selected} · v{version.version}
                </strong>
              )}
              <pre tabIndex={0}>{source}</pre>
              <button
                type="button"
                popoverTarget={pickerId}
                popoverTargetAction="hide"
              >
                Done
              </button>
            </div>
            {!version.definition.plugin && (
              <IconButton
                icon={Plus}
                indicator={source ? undefined : 'Add input'}
                label="New input"
                alignTip="end"
                aria-haspopup="dialog"
                onClick={() => setAdding(true)}
              />
            )}
          </div>
        </div>
      )}
      {!selectionStored && (
        <p role="alert">
          선택한 자료를 이 탭에 저장할 수 없습니다. 화면을 떠나기 전에 자료를
          복사하세요.
        </p>
      )}
      <div
        className={styles.summaryActions}
        role="group"
        aria-label="Execution"
      >
        {pluginLaunch}
        <IconButton
          icon={SlidersHorizontal}
          label="Run options"
          alignTip="end"
          aria-expanded={optionsOpen}
          aria-controls={optionsId}
          data-configured={customOptions || undefined}
          onClick={() => setOptionsOpen(!optionsOpen)}
        />
        <div className={styles.capacity}>{slotInfo}</div>
        {canWorktree && (
          <IconButton
            icon={GitBranch}
            label="Worktree run"
            indicator="Worktree run"
            className={styles.devLaunch}
            disabled={developmentBusy}
            onClick={() => develop(material)}
          />
        )}
        {(!version.definition.plugin || saved) && (
          <IconButton
            icon={Play}
            indicator="Run"
            className={styles.launch}
            label={starting ? 'Starting…' : 'Run selected input'}
            disabled={busy || blocked || !source}
            aria-describedby={
              blocked ? `${reasonId}-reason ${reasonId}-runs` : undefined
            }
            onClick={() => start(material)}
          />
        )}
      </div>
      <div id={optionsId} hidden={!optionsOpen} className={styles.runOptions}>
        {children}
      </div>
      {blocked && <RunBlockers id={reasonId} runs={blockingRuns} />}
      {adding && (
        <MaterialDialog
          adding
          version={version}
          busy={false}
          error=""
          close={() => setAdding(false)}
          start={(_, m) => {
            if (
              selectMaterial({
                materials: [...materials, m],
                index: materials.length,
              })
            )
              storeMaterialDraft(version, emptyMaterialDraft);
            setAdding(false);
          }}
        />
      )}
    </section>
  );
}

export function MaterialDialog({
  isolated = false,
  adding = false,
  goal,
  taskRequest,
  changeRequest,
  version,
  busy,
  start,
  close,
  error,
}: {
  version: WorkflowVersion;
  busy: boolean;
  goal?: string;
  taskRequest?: string;
  isolated?: boolean;
  adding?: boolean;
  changeRequest?: (value: string | undefined) => void;
  start: (v: WorkflowVersion, m: RunMaterial) => void;
  close: () => void;
  error: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(() =>
    isolated ? emptyMaterialDraft : readMaterialDraft(version),
  );
  const [stored, setStored] = useState(true);
  const { name, paste, answers } = draft;
  function update(next: typeof draft) {
    setDraft(next);
    if (!isolated) setStored(storeMaterialDraft(version, next));
  }
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const fields = requiredInputFields(version.definition);
  const remaining = missingInputFields(fields, paste);
  const source = [
    paste.trim(),
    ...remaining
      .filter((k) => answers[k]?.trim())
      .map((k) => k + ': ' + answers[k]!.trim()),
  ]
    .filter(Boolean)
    .join('\n');
  const missing = missingInputFields(fields, source);
  return (
    <NativeDialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="material-title"
      onCancel={(e) => {
        e.preventDefault();
        if (busy) return;
        e.currentTarget.close();
        close();
      }}
    >
      <small>
        {version.definition.name} · v{version.version}
      </small>
      <h2 id="material-title">{adding ? 'New input' : '새 자료로 실행'}</h2>
      {version.definition.plugin?.sample && (
        <button
          onClick={() =>
            update({ ...draft, paste: version.definition.plugin!.sample! })
          }
        >
          Use sample input
        </button>
      )}
      {goal && (
        <section aria-label="Original goal">
          <h3>Original goal</h3>
          <p>{goal}</p>
          <label>
            <input
              type="checkbox"
              checked={taskRequest !== undefined}
              onChange={(e) =>
                changeRequest?.(e.target.checked ? goal : undefined)
              }
            />
            Use goal as task request
          </label>
        </section>
      )}
      {taskRequest !== undefined && (
        <label>
          Task request
          <textarea
            aria-label="Task request"
            value={taskRequest}
            onChange={(e) => changeRequest?.(e.target.value)}
          />
        </label>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (source && source.length <= 8000 && !missing.length)
            start(version, { source, name: name.trim() });
        }}
      >
        <label>
          이번 작업 이름 (선택)
          <input
            value={name}
            disabled={busy}
            maxLength={100}
            onChange={(e) => update({ ...draft, name: e.target.value })}
          />
        </label>
        <label>
          이번 작업 자료
          <textarea
            rows={4}
            disabled={busy}
            maxLength={8000}
            value={paste}
            onChange={(e) => update({ ...draft, paste: e.target.value })}
            placeholder={
              fields.length
                ? fields.map((key) => key + ': …').join('\n')
                : '이번에 사용할 자료를 붙여 넣으세요.'
            }
          />
        </label>
        {remaining.map((k) => (
          <label key={k}>
            {k}
            <input
              required
              value={answers[k] ?? ''}
              disabled={busy}
              maxLength={8000}
              onChange={(e) =>
                update({
                  ...draft,
                  answers: { ...answers, [k]: e.target.value },
                })
              }
            />
          </label>
        ))}
        {source.length > 8000 && (
          <p role="alert">자료는 8,000자까지 입력할 수 있습니다.</p>
        )}
        {error && <p role="alert">{error}</p>}
        {source && (
          <details>
            <summary>Run input</summary>
            <pre className={styles.materialPreview}>{source}</pre>
          </details>
        )}
        {isolated && <small>이 창을 닫으면 입력한 자료가 사라집니다.</small>}
        {!stored && (
          <p role="alert">
            이 탭에 입력을 저장할 수 없습니다. 닫기 전에 자료를 복사하세요.
          </p>
        )}
        <div role="status" aria-live="polite" aria-atomic="true">
          {busy && <p>Starting…</p>}
          {missing.length > 0 && (
            <p>입력이 필요한 필수 항목: {missing.join(', ')}</p>
          )}
        </div>
        <footer>
          {(name || paste || Object.values(answers).some(Boolean)) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => update(emptyMaterialDraft)}
            >
              Clear input
            </button>
          )}
          <button type="button" disabled={busy} onClick={close}>
            Close
          </button>
          <button
            className={styles.primary}
            disabled={
              busy || !source || source.length > 8000 || missing.length > 0
            }
          >
            {busy ? 'Starting…' : adding ? 'Add input' : 'Start run'}
          </button>
        </footer>
      </form>
    </NativeDialog>
  );
}
