import {
  ClipboardCheck,
  FileSearch,
  GitCompare,
  ListChecks,
  Workflow,
  Monitor,
  Table2,
  NotebookPen,
} from 'lucide-react';

export const pathOf = (file: File) =>
  paths.get(file) ?? (file.webkitRelativePath || file.name);
const paths = new WeakMap<File, string>();
const excluded =
  /^(?:\.(?!agents$|claude$|codex$)|node_modules$|vendor$|dist$|build$|coverage$|target$|DerivedData$|__pycache__$)|secret|credential|password|token|private[-_]?key/i;
const documentFile = /\.(md|txt|csv|tsv|markdown|rst)$/i;
export const eligible = (file: File) =>
  documentFile.test(file.name) &&
  !pathOf(file)
    .split('/')
    .slice(file.webkitRelativePath ? 1 : 0)
    .some((part) => excluded.test(part)) &&
  file.name.length <= 240 &&
  file.size > 0;
const signals = [
  [
    '테스트',
    /(^|\/)(tests?|e2e|__tests__|spec)\/|\.(spec|test)\.|playwright\.config\.|vitest\.config\./i,
  ],
  ['화면', /\.(tsx|jsx|vue|svelte|css|html)$|\.storyboard$/i],
  ['iOS', /\.swift$|\.xcodeproj\//i],
  ['Android', /\.kt$|AndroidManifest\.xml$/i],
  [
    '소스',
    /\.(ts|js|py|go|rs|java|cs|rb|c|cpp)$|(^|\/)(package\.json|Cargo.toml|pyproject.toml)$/i,
  ],
  ['스킬', /(^|\/)(SKILL|CLAUDE|AGENTS)\.md$|(^|\/)(skills|agents|hooks)\//i],
  ['표', /\.(csv|tsv)$|견적/i],
  ['회의', /회의|인계|meeting|notes/i],
  ['문서', documentFile],
] as const;
export function profile(names: string[]) {
  const counts = new Map<string, number>();
  for (const name of names)
    for (const [key, re] of signals)
      if (re.test(name)) counts.set(key, (counts.get(key) ?? 0) + 1);
  return signals.flatMap(([key]) =>
    counts.has(key) ? [key + ' ' + counts.get(key)] : [],
  );
}
export type Memory = {
  links?: { id: string; version: number }[];
  purpose?: string;
  root: FileSystemDirectoryHandle;
  summary: string[];
  refs: { path: string; size: number; modified: number }[];
};
export type Project = {
  root?: FileSystemDirectoryHandle;
  summary: string[];
  partial: boolean;
  previous?: Memory;
};
export function fromFiles(files: File[]) {
  const names = files
    .map((f) =>
      pathOf(f)
        .split('/')
        .slice(f.webkitRelativePath ? 1 : 0),
    )
    .filter((parts) => !parts.some((part) => excluded.test(part)))
    .map((parts) => parts.join('/'));
  return { summary: profile(names), partial: false };
}
export const pickDirectory = (
  window as Window & {
    showDirectoryPicker?: (options: {
      mode: 'read';
    }) => Promise<FileSystemDirectoryHandle>;
  }
).showDirectoryPicker?.bind(window);

export async function inspect(
  root: FileSystemDirectoryHandle,
  remembered?: Memory,
) {
  const previous =
    remembered && (await root.isSameEntry(remembered.root).catch(() => false))
      ? remembered
      : undefined;
  const queue: [FileSystemDirectoryHandle, string][] = [[root, '']];
  const names: string[] = [],
    candidates: File[] = [];
  let visited = 0,
    partial = false;
  outer: while (queue.length) {
    const [folder, prefix] = queue.shift()!;
    for await (const [name, child] of folder.entries()) {
      if (++visited > 5000) {
        partial = true;
        break outer;
      }
      if (excluded.test(name)) continue;
      const path = prefix + name;
      if (child.kind === 'directory') {
        queue.push([child, path + '/']);
        continue;
      }
      names.push(path);
      if (!documentFile.test(name)) continue;
      if (candidates.length >= 300) {
        partial = true;
        continue;
      }
      try {
        const file = await child.getFile();
        paths.set(file, root.name + '/' + path);
        if (eligible(file)) candidates.push(file);
      } catch {
        partial = true;
      }
    }
  }
  const previousPaths = new Set(previous?.refs.map((r) => r.path));
  candidates.sort(
    (a, b) =>
      Number(previousPaths.has(pathOf(b))) -
        Number(previousPaths.has(pathOf(a))) ||
      pathOf(a).localeCompare(pathOf(b)),
  );
  return {
    project: { root, summary: profile(names), previous, partial },
    candidates,
  };
}

export type FolderState = {
  revision: number;
  paused: boolean;
  recent?: Memory;
};
type Update = { revision: number } & (
  { action: 'save'; value: Memory } | { action: 'forget' | 'pause' | 'resume' }
);
export function memory(update?: Update): Promise<FolderState> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('workplot.project', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('recent');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('recent', update ? 'readwrite' : 'readonly');
      db.close();
      const store = tx.objectStore('recent');
      const read = store.get('state');
      let result: FolderState;
      read.onsuccess = () => {
        const { revision = 0, paused = false } = read.result ?? {};
        if (
          update &&
          (revision !== update.revision || (paused && update.action === 'save'))
        ) {
          tx.abort();
          return;
        }
        result = { revision, paused };
        if (update) {
          result.revision++;
          if (update.action === 'pause' || update.action === 'resume')
            result.paused = update.action === 'pause';
          if (update.action === 'save') store.put(update.value, 'last');
          if (update.action === 'forget') store.delete('last');
          store.put(result, 'state');
        }
        if (!result.paused) {
          const last = store.get('last');
          last.onsuccess = () => {
            result.recent = last.result;
          };
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? Error('Folder memory changed'));
    };
  });
}

export function recommendations(summary: string[]) {
  const has = (k: string) => summary.some((s) => s.startsWith(k + ' '));
  const rows: { icon: typeof FileSearch; title: string; hint: string }[] = [];
  function add(icon: typeof FileSearch, title: string, hint: string) {
    rows.push({ icon, title, hint });
  }
  if (has('iOS') && has('Android'))
    add(
      GitCompare,
      '앱 기능 대조',
      'iOS와 Android에서 동작이 다른 기능과 확인 절차를 정리해 줘',
    );
  if (has('화면'))
    add(Monitor, '화면 검토', '화면별 불편과 수정 전후 비교 절차를 정리해 줘');
  if (has('테스트'))
    add(ListChecks, '회귀 검증', '핵심 동작과 빠진 테스트를 정리해 줘');
  if (has('스킬'))
    add(
      Workflow,
      '작업 규칙 검토',
      '스킬과 프로젝트 지침 사이의 충돌을 찾아 줘',
    );
  if (has('표'))
    add(Table2, '자료 대조', '같은 기준으로 누락과 중복, 달라진 값을 찾아 줘');
  if (has('회의'))
    add(
      NotebookPen,
      '후속 작업',
      '지난 기록과 대조해 아직 남은 일과 담당자를 정리해 줘',
    );
  if (has('소스'))
    add(
      FileSearch,
      '변경 영향',
      '변경 범위와 함께 확인해야 할 모듈을 정리해 줘',
    );
  if (has('문서'))
    add(FileSearch, '문서 점검', '사용 절차에서 빠진 설명과 모순을 찾아 줘');
  if (has('표'))
    add(
      ListChecks,
      '보고서 작성',
      '매번 같은 형식으로 핵심 수치와 예외 항목을 정리해 줘',
    );
  add(ClipboardCheck, '검수 기준', '다음 작업에도 쓸 체크리스트를 만들어 줘');
  add(GitCompare, '변경 검토', '이전 자료와 새 자료의 차이와 영향을 정리해 줘');
  add(FileSearch, '작업 파악', '이 자료에서 반복해서 확인할 일을 찾아 줘');
  return rows.slice(0, 3).map((row) => ({
    ...row,
    text:
      row.hint +
      '. 제공한 자료로 확인할 수 있는 범위만 근거와 함께 정리하고, 부족한 자료는 먼저 물어봐 줘. 다음에도 같은 절차를 쓸 수 있게 해 줘.',
  }));
}
