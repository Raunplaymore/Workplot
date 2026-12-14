import { FlowChoices, linkedEntries, type Entries } from './ProjectFlows';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { FolderOpen, Paperclip, X } from 'lucide-react';
import {
  eligible,
  fromFiles,
  pathOf,
  inspect,
  pickDirectory,
  recommendations,
  memory,
  type Memory,
  type FolderState,
  type Project,
} from './project-context';
import { localJson } from './local-request';
import {
  librarySchema,
  chatSourcesSchema,
  type ChatSources,
} from '@studio/contracts';
import { NativeDialog } from './NativeDialog';
import styles from './NewFlowChat.module.css';

export type Selection = {
  flowIds?: string[];
  project?: Project;
  data: ChatSources;
  candidates: File[];
  selected: File[];
};
export function suggestions(selection: Selection) {
  return recommendations(
    (
      selection.project ??
      fromFiles(
        selection.selected.length ? selection.selected : selection.candidates,
      )
    ).summary,
  );
}

function withoutMemory(item: Selection): Selection {
  return {
    ...item,
    flowIds: undefined,
    project: item.project && { ...item.project, previous: undefined },
    data: {
      ...item.data,
      purpose:
        item.data.purpose === item.project?.previous?.purpose
          ? undefined
          : item.data.purpose,
    },
  };
}
export function SourcePicker({
  reuse,
  entries,
  value,
  change,
  disabled,
}: {
  reuse: (id: string, version: number) => void;
  entries: Entries;
  value?: Selection;
  change: (next?: Selection) => void;
  disabled: boolean;
}) {
  const folder = useRef<HTMLInputElement>(null),
    attach = useRef<HTMLInputElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Selection>();
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState<File>();
  const [state, setState] = useState<FolderState>({
    revision: 0,
    paused: false,
  });
  const { recent, paused, revision } = state;
  const [suggested, suggest] = useState<Entries[number]>();
  const channel = useRef<BroadcastChannel | null>(null);
  const pending = useRef(0);
  const [dismissed, dismiss] = useState(false);
  const [remember, setRemember] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [resume, setResume] = useState(false);
  const reading = !!loading || scanning;
  const invalidate = useEffectEvent((next: FolderState) => {
    if (next.revision <= revision) return;
    pending.current++;
    setScanning(false);
    setLoading(undefined);
    setRemember(false);
    suggest(undefined);
    setState(next);
    if (value?.project?.previous) change(withoutMemory(value));
    if (dialog.current?.open) dialog.current.close();
  });
  useEffect(() => {
    if (!pickDirectory) return;
    let alive = true;
    const bus =
      typeof BroadcastChannel === 'function'
        ? new BroadcastChannel('workplot.project')
        : null;
    channel.current = bus;
    const refresh = () =>
      void memory()
        .then((next) => {
          if (alive) invalidate(next);
        })
        .catch(() => {});
    if (bus) bus.onmessage = refresh;
    window.addEventListener('focus', refresh);
    void memory()
      .then((next) => {
        if (alive)
          setState((old) => (old.revision > next.revision ? old : next));
      })
      .catch(() => {});
    return () => {
      alive = false;
      bus?.close();
      window.removeEventListener('focus', refresh);
      pending.current++;
    };
  }, []);
  async function updateMemory(action: 'forget' | 'pause' | 'resume' | Memory) {
    const next = await memory(
      typeof action === 'object'
        ? { action: 'save', revision, value: action }
        : { action, revision },
    );
    setState((old) => (old.revision > next.revision ? old : next));
    channel.current?.postMessage(next.revision);
    setRemember(false);
    suggest(undefined);
    if (typeof action === 'string' && value?.project?.previous)
      change(withoutMemory(value));
  }
  async function manage(action: 'forget' | 'pause' | 'resume') {
    setScanning(true);
    try {
      await updateMemory(action);
      dialog.current?.close();
    } catch {
      suggest(undefined);
      setError('기억 설정을 변경하지 못했습니다. 새로고침 후 다시 시도하세요.');
    } finally {
      setScanning(false);
    }
  }
  function show() {
    if (!dialog.current?.open) dialog.current?.showModal();
  }
  async function browse(stored?: Memory) {
    if (!pickDirectory) {
      folder.current?.click();
      return;
    }
    const id = ++pending.current;
    setScanning(true);
    setError('');
    try {
      const root = stored?.root ?? (await pickDirectory({ mode: 'read' }));
      if (stored) {
        const handle = root as FileSystemDirectoryHandle & {
          requestPermission?: (o: { mode: 'read' }) => Promise<PermissionState>;
        };
        if (
          handle.requestPermission &&
          (await handle.requestPermission({ mode: 'read' })) !== 'granted'
        )
          throw Error();
      }
      if (id !== pending.current) return;
      const { project, candidates } = await inspect(root, recent);
      if (id !== pending.current) return;
      const links = project.previous?.links;
      const available = links?.length
        ? await localJson(librarySchema, '/library').catch(() => [])
        : [];
      if (id !== pending.current) return;
      const matched = links?.flatMap(
        (link) =>
          available.find(
            (item) =>
              item.location === 'active' &&
              item.id === link.id &&
              item.version === link.version,
          ) ?? [],
      );
      open({
        project,
        candidates,
        flowIds: matched?.map((item) => item.id),
        data: {
          project: root.name,
          purpose: project.previous?.purpose,
          files: [],
        },
        selected: [],
      });
      if (!dismissed && matched?.length === 1 && links?.length === 1)
        suggest(matched[0]);
    } catch (e) {
      if (
        id !== pending.current ||
        (e instanceof DOMException && e.name === 'AbortError')
      )
        return;
      setError('폴더를 열 수 없습니다. 다시 선택하거나 파일을 첨부하세요.');
      setResume(true);
      show();
    } finally {
      if (id === pending.current) setScanning(false);
    }
  }
  async function confirm(next: Selection) {
    if (!chatSourcesSchema.safeParse(next.data).success) {
      setError('폴더 이름과 파일 이름을 확인하세요.');
      return;
    }
    const project = next.project;
    const id = ++pending.current;
    setScanning(true);
    try {
      if (project?.root && remember && !paused) {
        const saved = {
          root: project.root,
          links: linkedEntries(entries, next.flowIds).map(
            ({ id, version }) => ({ id, version }),
          ),
          purpose: next.data.purpose,
          summary: project.summary,
          refs: next.selected
            .filter((file) => pathOf(file).includes('/'))
            .map((file) => ({
              path: pathOf(file),
              size: file.size,
              modified: file.lastModified,
            })),
        };
        await updateMemory(saved);
        next = { ...next, project: { ...project, previous: saved } };
      }
      if (id === pending.current) {
        change(next);
        dialog.current?.close();
      }
    } catch {
      setError(
        '브라우저에서 폴더를 기억할 수 없습니다. 기억 옵션을 해제하고 다시 시도하세요.',
      );
    } finally {
      setScanning(false);
    }
  }

  function open(next: Selection) {
    suggest(undefined);
    setResume(false);
    setRemember(!!next.project?.previous);
    setQuery('');
    setDraft(next);
    setError('');
    show();
  }
  function choose(input: HTMLInputElement, isFolder: boolean) {
    const all = Array.from(input.files ?? []);
    input.value = '';
    if (!all.length) return;
    const project = isFolder
      ? all[0]!.webkitRelativePath.split('/')[0]
      : value?.data.project;
    const candidates = [
      ...(isFolder ? [] : (value?.candidates ?? [])),
      ...all.filter(eligible),
    ];
    open({
      project: isFolder ? fromFiles(all) : value?.project,
      flowIds: isFolder ? undefined : value?.flowIds,
      data: {
        project,
        purpose: isFolder ? undefined : value?.data.purpose,
        files: isFolder ? [] : (value?.data.files ?? []),
      },
      candidates,
      selected: isFolder ? [] : (value?.selected ?? []),
    });
  }
  async function toggle(file: File) {
    if (!draft || reading) return;
    const { files } = draft.data;
    const name = file.name;
    const update = (files: ChatSources['files'], selected: File[]) =>
      setDraft({ ...draft, selected, data: { ...draft.data, files } });
    setError('');
    const index = draft.selected.indexOf(file);
    if (index >= 0) {
      update(
        files.filter((_, i) => i !== index),
        draft.selected.filter((item) => item !== file),
      );
      return;
    }
    if (files.some((item) => item.name === name)) {
      setError('이름이 같은 파일은 하나만 선택하세요.');
      return;
    }
    const id = ++pending.current;
    setLoading(file);
    try {
      const excerpt = (await file.slice(0, 12004).text()).slice(0, 3000);
      if (id !== pending.current) return;
      if (!excerpt.trim() || excerpt.includes('\u0000')) throw Error();
      update([...files, { name, excerpt }], [...draft.selected, file]);
    } catch {
      if (id === pending.current)
        setError('읽을 수 있는 텍스트 파일을 선택하세요.');
    } finally {
      if (id === pending.current) setLoading(undefined);
    }
  }
  const data = draft?.data;
  const visible = draft?.candidates
    .filter((f) => pathOf(f).toLowerCase().includes(query.toLowerCase()))
    .slice(0, 60);
  const label = scanning
    ? 'Opening…'
    : value?.data.project ||
      (value
        ? 'Files'
        : recent
          ? 'Recent · ' + recent.root.name
          : paused
            ? 'Memory paused'
            : 'Select project');
  const prev = draft?.project?.previous;
  const status = (file: File) => {
    const ref = prev?.refs.find((r) => r.path === pathOf(file));
    return ref
      ? ref.size === file.size && ref.modified === file.lastModified
        ? '이전 선택'
        : '변경됨'
      : '';
  };
  const missing = prev?.refs.filter(
    (r) => !draft?.candidates.some((f) => pathOf(f) === r.path),
  );
  return (
    <>
      <input
        hidden
        type="file"
        ref={folder}
        {...{ webkitdirectory: '' }}
        onChange={(e) => choose(e.currentTarget, true)}
      />
      <input
        hidden
        type="file"
        ref={attach}
        multiple
        accept=".md,.txt,.csv,.tsv,.markdown,.rst"
        onChange={(e) => choose(e.currentTarget, false)}
      />
      <button
        type="button"
        className={styles.project}
        disabled={disabled || scanning}
        aria-haspopup="dialog"
        title={label}
        onClick={() => {
          if (value) open(value);
          else if (recent || paused) {
            setResume(true);
            setError('');
            show();
          } else void browse();
        }}
      >
        <FolderOpen size={16} />
        <span>{label}</span>
        {!!value?.data.files.length && (
          <strong>{value.data.files.length}</strong>
        )}
      </button>
      <button
        type="button"
        disabled={disabled || scanning}
        aria-haspopup="dialog"
        title="Attach files"
        aria-label="Attach files"
        onClick={() => attach.current?.click()}
      >
        <Paperclip size={16} />
      </button>
      <NativeDialog
        ref={dialog}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            dialog.current?.close();
          }
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement)
            e.preventDefault();
        }}
        aria-label="Project context"
        className={styles.sources}
        onClose={() => {
          pending.current++;
          setLoading(undefined);
          setDraft(undefined);
          setScanning(false);
          setResume(false);
        }}
      >
        {resume ? (
          <>
            <header>
              <h2>
                {paused
                  ? 'Memory paused'
                  : (recent?.root.name ?? 'Select project')}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => dialog.current?.close()}
              >
                <X size={17} />
              </button>
            </header>
            <p>{recent?.summary.join(' · ')}</p>
            {recent && (
              <p>
                폴더 구조와 이전 선택 항목의 변경 여부를 다시 확인합니다. AI에
                공유할 파일은 다시 선택하세요.
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            {paused && (
              <p>
                폴더 기억과 추천이 꺼져 있습니다. 직접 폴더를 선택할 수
                있습니다.
              </p>
            )}
            {(recent || paused) && (
              <p>
                Forget은 이 브라우저의 폴더 기억만 삭제합니다. 원본과 Flow는
                유지됩니다.
              </p>
            )}
            <footer>
              {(recent || paused) && (
                <>
                  <button
                    type="button"
                    disabled={reading}
                    onClick={() => void manage('forget')}
                  >
                    Forget
                  </button>
                  <button
                    type="button"
                    disabled={reading}
                    onClick={() => void manage(paused ? 'resume' : 'pause')}
                  >
                    {paused ? 'Resume' : 'Pause'}
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={reading}
                onClick={() => void browse()}
              >
                Change folder
              </button>
              {recent && (
                <button
                  type="button"
                  disabled={reading}
                  onClick={() => void browse(recent)}
                >
                  Reopen
                </button>
              )}
            </footer>
          </>
        ) : (
          draft &&
          data && (
            <>
              <header>
                <h2>{data.project || 'Attachments'}</h2>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => dialog.current?.close()}
                >
                  <X size={17} />
                </button>
              </header>
              <p>
                메시지를 보내거나 Flow를 만들 때 폴더명, 설명, 선택한 파일의
                이름과 앞 3,000자를 AI에 공유합니다. 실행 권한은 별도입니다.
              </p>
              {suggested &&
                draft.flowIds?.includes(suggested.id) &&
                entries.some(
                  (item) =>
                    item.id === suggested.id &&
                    item.version === suggested.version &&
                    item.location === 'active',
                ) && (
                  <div className={styles.recommendation}>
                    <div>
                      <small>이 폴더에 연결한 Flow</small>
                      <strong>
                        {suggested.name} · v{suggested.version}
                      </strong>
                    </div>
                    <button
                      type="button"
                      disabled={reading}
                      onClick={() => {
                        dialog.current?.close();
                        reuse(suggested.id, suggested.version);
                      }}
                    >
                      New input
                    </button>
                    <button
                      type="button"
                      title="Dismiss"
                      aria-label="Dismiss"
                      onClick={() => {
                        dismiss(true);
                        suggest(undefined);
                      }}
                    >
                      <X size={15} />
                    </button>
                  </div>
                )}
              {draft.project && (
                <div className={styles.profile}>
                  <strong>
                    {draft.project.summary.join(' · ') || '일반 폴더'}
                  </strong>
                  {draft.project.partial && (
                    <p>
                      일부만 확인했습니다. 최대 5,000개 항목과 문서 300개를
                      살펴봅니다.
                    </p>
                  )}
                  {prev &&
                    prev.summary.join() !== draft.project.summary.join() && (
                      <p>이전 구성 · {prev.summary.join(' · ')}</p>
                    )}
                  {missing?.map((ref) => (
                    <p key={ref.path}>찾지 못함 · {ref.path}</p>
                  ))}
                </div>
              )}
              {draft.project && (
                <input
                  className={styles.purpose}
                  aria-label="Project description"
                  maxLength={300}
                  placeholder="프로젝트 목적이나 작업 기준 (선택)"
                  value={data.purpose ?? ''}
                  disabled={reading}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      data: { ...data, purpose: e.target.value || undefined },
                    })
                  }
                />
              )}
              {draft.candidates.length > 8 && (
                <input
                  type="search"
                  placeholder="Find files"
                  aria-label="Find files"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              )}
              <div className={styles.files}>
                {visible?.map((file, i) => {
                  const chosen = draft.selected.includes(file);
                  return (
                    <label key={i}>
                      <input
                        type="checkbox"
                        checked={chosen || loading === file}
                        disabled={
                          !chosen &&
                          loading !== file &&
                          (reading || data.files.length >= 4)
                        }
                        onChange={() => void toggle(file)}
                      />
                      {pathOf(file)}
                      {status(file) && <strong>{status(file)}</strong>}
                    </label>
                  );
                })}
                {!visible?.length && (
                  <p>
                    표시할 문서가 없습니다. Markdown, TXT, CSV, TSV, RST를
                    지원합니다.
                  </p>
                )}
              </div>
              {visible?.length === 60 && (
                <p>처음 60개만 표시합니다. 검색으로 좁혀 주세요.</p>
              )}
              {data.files.map((item) => (
                <details key={item.name}>
                  <summary>
                    {item.name} · {item.excerpt.length}자
                  </summary>
                  <pre>{item.excerpt}</pre>
                </details>
              ))}
              {data.project && (
                <FlowChoices
                  key={data.project}
                  entries={entries}
                  project={data.project}
                  disabled={reading}
                  ids={linkedEntries(entries, draft.flowIds).map(
                    (item) => item.id,
                  )}
                  change={(flowIds) => {
                    suggest(undefined);
                    setDraft({ ...draft, flowIds });
                  }}
                />
              )}
              {draft.project?.root && !paused && !prev && (
                <label className={styles.remember}>
                  <input
                    type="checkbox"
                    disabled={reading}
                    checked={remember}
                    onChange={(e) => setRemember(e.currentTarget.checked)}
                  />
                  이 브라우저에 {recent ? '이전 폴더 대신 ' : ''}이 폴더의
                  구조·설명·문서 목록·Flow 연결 기억
                </label>
              )}
              {(prev || paused) && (
                <div className={styles.memoryActions}>
                  <small>
                    {paused ? '폴더 기억 중지됨' : '이 브라우저에 기억 중'}
                  </small>
                  <button
                    type="button"
                    disabled={reading}
                    onClick={() => void manage(paused ? 'resume' : 'pause')}
                  >
                    {paused ? 'Resume' : 'Pause'}
                  </button>
                  {prev && (
                    <button
                      type="button"
                      disabled={reading}
                      title="이 폴더 기억만 삭제"
                      onClick={() => void manage('forget')}
                    >
                      Forget
                    </button>
                  )}
                </div>
              )}
              {error && <p role="alert">{error}</p>}
              <footer>
                {value && (
                  <button
                    type="button"
                    onClick={() => {
                      change();
                      dialog.current?.close();
                    }}
                  >
                    Remove
                  </button>
                )}
                <button
                  type="button"
                  disabled={reading}
                  onClick={() => void browse()}
                >
                  Change folder
                </button>
                <button
                  type="button"
                  disabled={reading || (!data.project && !data.files.length)}
                  onClick={() =>
                    void confirm({
                      ...draft,
                      data: {
                        ...data,
                        purpose: data.purpose?.trim() || undefined,
                      },
                    })
                  }
                >
                  {data.files.length
                    ? 'Use files (' + data.files.length + '/4)'
                    : data.purpose?.trim() || draft.flowIds?.length
                      ? 'Use project'
                      : 'Use name only'}
                </button>
              </footer>
            </>
          )
        )}
      </NativeDialog>
    </>
  );
}
