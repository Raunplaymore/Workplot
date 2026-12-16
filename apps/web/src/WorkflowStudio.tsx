import { AstraSettings } from './AstraSettings';
// Flow editor and run details workspace.
import { AgentMark, agentStepLabels } from './AgentActivity';
import * as Dialog from '@radix-ui/react-dialog';
import { WorkspaceDialogSurface } from './WorkspaceDialogSurface';
import { NativeDialog } from './NativeDialog';
import { DocumentWorksheet } from './DocumentWorksheet';
import { readWorksheet } from './worksheet';
import { ReviewSuggestions } from './ReviewSuggestions';
import { NewFlowChat, meetingPrompt } from './NewFlowChat';
import { IconButton } from './IconButton';
import { ActionButton } from './ActionButton';
import { X } from 'lucide-react';
import {
  WorkplotMark,
  WorkspaceNavigation,
  WorkspaceSearch,
} from './WorkspaceNavigation';
import { RunDocuments } from './RunDocuments';
import { RunDocumentSearch, RunJump } from './RunLookup';
import {
  lastRunFile,
  rememberRun,
  RunWorkflowSwitch,
} from './RunWorkflowSwitch';
import { WorkflowLinkPicker } from './WorkflowLinks';
import { EditorChat, type ChatTarget } from './EditorChat';
import { WorkflowClassification } from './WorkflowClassification';
import {
  QuestionSetEditor,
  RunQuestionForm,
  RunQuestionAnswer,
} from './QuestionForm';
import { StepPicker, StepProperties } from './StepProperties';
import { ApprovalChanges } from './ApprovalChanges';
import { RunDetailDialog } from './RunDetailDialog';
import { WorkflowSettingsDialog } from './WorkflowSettingsDialog';
import { ProjectStructure } from './ProjectStructure';
import {
  initialProperties,
  rememberCanvas,
  rememberProperties,
  restoreCanvas,
  type EditorPreferences,
} from './EditorSettings';
import { ProjectSkills } from './ProjectSkills';
import { projectFolder, GitRun } from './GitRun';
import { NodeInstructions } from './NodeInstructions';
import { LinkedInstructions } from './LinkedInstructions';
import { documentSourceLabel, type DocumentSource } from './document-source';
import { DesignDocument } from './DesignDocument';
import { MasterRun, MasterLinks, routeMaster } from './MasterRun';
import { RunWireComparison, useSavedVersion } from './RunWireComparison';
import { RunPromptComparison } from './RunPromptComparison';
import { SessionTrail, sessionHeadline } from './SessionTrail';
import {
  FlowIcon,
  ProjectName,
  ProjectFilter,
  RunStatus,
  RunProgress,
  pendingStatus,
  runLabels,
  waitingRunLabels,
} from './FlowSummary';
import listStyles from './FlowSummary.module.css';
import { EvidenceCaptures } from './EvidenceCaptures';
import { RunDocumentReader } from './RunDocumentReader';
import { RunDivider } from './RunDivider';
import { storeMaterialDraft, emptyMaterialDraft } from './material-draft';
import { SessionRequests } from './SessionRequests';
import { AutoSession } from './AutoSession';
import {
  ActionMenu,
  ActionMenuButton,
  anchorMenu,
  type MenuPosition,
} from './ActionMenu';
import { recoveryKey, readEditorRecovery } from './editor-recovery';
import { NodeShelf } from './NodeShelf';
import { WorkflowLibrary, MaterialDialog } from './WorkflowLibrary';
import { SkillRegistrationDialog } from './SkillRegistration';
import {
  MemoryStick,
  Archive,
  ArchiveRestore,
  ClipboardCheck,
  ArrowUpRight,
  Check,
  Pencil,
  RefreshCw,
  MessageSquare,
  ArrowLeft,
  MoveHorizontal,
  MoveVertical,
  CodeXml,
  ArrowRight,
  ChevronDown,
  Map as MapIcon,
  FileClock,
  NotebookPen,
  FilePlus,
  FolderOpen,
  GitCompareArrows,
  ListTree,
  ListFilter,
  Search,
  PanelLeft,
  PanelRight,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Scissors,
  Settings2,
  ScanLine,
  AlignLeft,
  FileText,
  FileInput,
  FileCheck2,
  Split,
  Square,
  Trash2,
  Undo2,
  Workflow,
} from 'lucide-react';
import { DocumentComparison } from './DocumentComparison';
import { localJson, LocalRequestError, localRequest } from './local-request';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import {
  Background,
  MiniMap,
  Controls,
  useViewport,
  MarkerType,
  Position,
  ReactFlow,
  type XYPosition,
  type Dimensions,
  type ReactFlowInstance,
} from '@xyflow/react';
import {
  orderedSteps,
  insertWorkflowStep,
  removeWorkflowStep,
  runViewSchema,
  runEventsSchema,
  timeoutReportSchema,
  runListSchema,
  slotSettingsSchema,
  portCheckSchema,
  type RunList,
  type RunMaterial,
  type RequestFiles,
  requiredInputFields,
  writableStep,
  workflowDefinitionSchema,
  workflowIdSchema,
  librarySchema,
  workflowPlan,
  workflowVersionSchema,
  missingInputFields,
  type RunDecision,
  executionModesSchema,
  persistentModel,
  effortLevels,
  type ModelSettings,
  type RunView,
  type WorkflowDefinition,
  type WorkflowVersion,
} from '@studio/contracts';
import { WorkflowProposal } from './WorkflowProposal';
import { FlowChangeChat } from './FlowChangeChat';
import styles from './WorkflowStudio.module.css';

type Step = WorkflowDefinition['steps'][number];
const blank: WorkflowDefinition = {
  name: '새 작업 흐름',
  input: '',
  steps: [
    {
      id: 'draft',
      kind: 'task',
      title: 'AI 작업',
      instructions: '',
      agent: 'codex',
      position: { x: 0, y: 90 },
    },
  ],
  links: [],
};
const runClock = new Intl.DateTimeFormat('ko-KR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
function runDay(date: Date) {
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return 'Today';
  today.setDate(today.getDate() - 1);
  return date.toDateString() === today.toDateString()
    ? 'Yesterday'
    : date.toLocaleDateString('ko-KR');
}
const runPageSizes = [30, 50, 100] as const;
const activeStatuses = new Set(['queued', 'running', 'waiting']);
function needsInput(row: RunList[number]) {
  return row.status === 'waiting' && !!row.gateKind && !row.quotaRetryAt;
}

function chain(steps: Step[]) {
  return steps.flatMap((step, index) => {
    const previous = steps[index - 1];
    return previous ? [{ from: previous.id, to: step.id }] : [];
  });
}
function message(error: unknown) {
  return error instanceof Error ? error.message : '작업을 완료할 수 없습니다.';
}

function stepType(step: Step) {
  if (step.kind === 'review') return 'User review';
  if (step.workflowRef) return 'Linked flow · v' + step.workflowRef.version;
  const role =
    step.agent === 'claude'
      ? 'Claude Code'
      : step.agent === 'unassigned'
        ? '담당 미지정'
        : 'Codex';
  const tool =
    step.tool === 'market-calendar'
      ? ' · 공식 웹 조회'
      : step.tool === 'workplot-ui'
        ? ' · 화면 작업본'
        : '';
  return (
    (step.aiReview || step.title === 'AI 검토'
      ? 'AI review · '
      : 'AI task · ') +
    role +
    tool
  );
}

function StepIcon({ item, first }: { item: Step; first: boolean }) {
  const Icon =
    item.kind === 'review'
      ? FileCheck2
      : item.workflowRef
        ? Workflow
        : item.improvementRoutes
          ? Split
          : first
            ? FileInput
            : ScanLine;
  return (
    <span
      className={styles.stepIcon}
      data-kind={item.kind === 'review' ? 'review' : first ? 'input' : 'task'}
      aria-hidden="true"
    >
      <Icon size={18} />
    </span>
  );
}

const wireScale = 1.5;
const cardWidth = 220;

function isRouter(item: Step) {
  return item.kind === 'task' && !!item.improvementRoutes;
}

function canvasPosition(item: Step, vertical: boolean) {
  const { x, y } = item.position;
  return vertical
    ? {
        x: y * wireScale - (isRouter(item) ? cardWidth / 2 : 0),
        y: x / wireScale,
      }
    : item.position;
}

function routeFork(merge: boolean) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 440 24"
      style={{ transform: merge ? 'scaleY(-1)' : undefined }}
    >
      <path d="M220 0 Q220 12 208 12 H114 Q102 12 102 24 M220 0 Q220 12 232 12 H326 Q338 12 338 24" />
    </svg>
  );
}

function ZoomPercent() {
  const { zoom } = useViewport();
  return <span className={styles.zoom}>{Math.round(zoom * 100)}%</span>;
}

function instructionPreview(instructions: string) {
  const text = instructions.trim().replace(/\s+/g, ' ');
  if (!text) return 'Describe what this node should do.';
  const firstSentence = text.split(/(?<=[.!?。！？])\s/, 1)[0]!;
  return firstSentence.length > 80
    ? firstSentence.slice(0, 80).trimEnd() + '…'
    : firstSentence;
}

function inboxRoute() {
  return /^#\/inbox(?:\/|$)/.test(location.hash);
}

function routeRun() {
  const parsed = workflowIdSchema.safeParse(
    location.hash
      .slice(inboxRoute() ? '#/inbox/'.length : '#/runs/'.length)
      .split('?')[0]!
      .replace(/\/(?:compare|review|log)$/, ''),
  );
  return (inboxRoute() || location.hash.startsWith('#/runs/')) && parsed.success
    ? parsed.data
    : null;
}

function readRunFile() {
  return new URLSearchParams(location.hash.split('?')[1]).get('file');
}

function designTarget() {
  return location.hash.startsWith('#/design/')
    ? location.hash.slice('#/design/'.length).split('?')[0]
    : null;
}
function designUrl(id?: string) {
  return id ? '#/design/' + id : '#/design';
}
const skillSetupQuery = '?setup=skill';
function readSkillSetup() {
  return (
    new URLSearchParams(location.hash.split('?')[1]).get('setup') === 'skill'
  );
}
type DocumentRoute = {
  workflow: string;
  step: string;
  version: number;
  run?: string;
  compare?: boolean;
};
function readDocumentRoute(): DocumentRoute | null {
  const workflow = designTarget();
  const params = new URLSearchParams(location.hash.split('?')[1]);
  const step = params.get('node');
  const version = Number(params.get('version'));
  if (!workflow || !step || !Number.isSafeInteger(version) || version < 1)
    return null;
  return {
    workflow,
    step,
    version,
    compare: params.get('compare') === 'previous',
    run: params.get('run') ?? undefined,
  };
}
function documentUrl(route: DocumentRoute) {
  const params = new URLSearchParams({
    node: route.step,
    version: String(route.version),
  });
  if (route.compare) params.set('compare', 'previous');
  if (route.run) params.set('run', route.run);
  return designUrl(route.workflow) + '?' + params;
}
function screen() {
  if (location.hash === '#/new') return 'chat';
  if (location.hash.split('?')[0] === '#/settings') return 'settings';
  if (routeMaster()) return 'master';
  if (routeRun())
    return location.hash.endsWith('/compare') ? 'compare' : 'detail';
  if (inboxRoute()) return 'inbox';
  if (
    location.hash.split('?')[0] === '#/library' ||
    location.hash.startsWith('#/library/')
  )
    return 'library';
  return location.hash.split('?')[0] === '#/design' || designTarget() !== null
    ? 'design'
    : 'monitor';
}

type DocumentSelection = {
  name: string;
  focusOnMobile?: boolean;
  evidenceQuote?: string;
  searchMatch?: { query: string };
};

export type RunListSnapshot = { rows: RunList | null; error: string };

export function WorkflowStudio({
  codexAvailable,
  connected,
  settings,
  editorPreferences,
  panelWidthRevision,
  runList: { rows, error: dashboardError },
  setRunList,
}: {
  codexAvailable: boolean;
  connected: boolean;
  settings: ReactNode;
  editorPreferences: EditorPreferences;
  panelWidthRevision: number;
  runList: RunListSnapshot;
  setRunList: Dispatch<SetStateAction<RunListSnapshot>>;
}) {
  const [initial] = useState(() =>
    designTarget() ? null : readEditorRecovery(),
  );
  const [olderDraft, setOlderDraft] = useState<{
    id: string;
    version: number;
    draft: WorkflowDefinition;
  } | null>(null);
  const [restored, setRestored] = useState(Boolean(initial));
  const [storageFailed, setStorageFailed] = useState(false);
  const [surface, setSurface] = useState(screen);
  useEffect(() => {
    try {
      if (
        !location.hash &&
        !localStorage.getItem('workplot.visited') &&
        !initial
      ) {
        location.replace('#/new');
      }
      localStorage.setItem('workplot.visited', '1');
    } catch {}
  }, [initial]);
  const inbox = surface === 'inbox' || (surface === 'detail' && inboxRoute());
  const menuName = inbox
    ? 'Inbox'
    : surface === 'design'
      ? 'Editor'
      : surface === 'settings'
        ? 'Settings'
        : surface === 'chat'
          ? 'New Flow'
          : surface === 'library'
            ? 'Flows'
            : 'Runs';
  const pending =
    connected && !dashboardError ? rows?.filter(needsInput) : undefined;
  const [target, setTarget] = useState(designTarget);
  const [routeProblem, setRouteProblem] = useState('');
  const [routeAttempt, retryRoute] = useState(0);
  const [masterId, setMasterId] = useState(routeMaster);
  const [logRoute, setLogRoute] = useState(() =>
    (location.hash.split('?')[0] ?? '').endsWith('/log'),
  );
  const [proposalMode, setProposalMode] = useState<'create' | 'guided' | null>(
    null,
  );
  const [selectedWire, setSelectedWire] = useState('');
  const [connecting, setConnecting] = useState<{
    id: string;
    source: boolean;
  } | null>(null);
  const [overview, setOverview] = useState(false);
  const [promptTarget, setPromptTarget] = useState(0);
  useEffect(() => {
    if (!promptTarget) return;
    const frame = requestAnimationFrame(() =>
      stepPanel.current
        ?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Prompt"]')
        ?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [promptTarget]);
  const [editSession, setEditSession] = useState(0);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [properties, setProperties] = useState(() =>
    initialProperties(editorPreferences.properties),
  );
  useEffect(() => {
    if (surface === 'design')
      setProperties(initialProperties(editorPreferences.properties));
  }, [surface, editorPreferences.properties]);
  useEffect(() => {
    if (surface === 'design') rememberProperties(properties);
  }, [surface, properties]);
  const [flowSettings, setFlowSettings] = useState(
    initial?.flowSettings ?? false,
  );
  const [editorSetup, setEditorSetup] = useState(initial?.setup ?? []);
  const [skillSetup, setSkillSetup] = useState(readSkillSetup);
  const [skillRegistrationOpen, setSkillRegistrationOpen] = useState(false);
  const [materialGoal, setMaterialGoal] = useState<string>();
  const [materialRequest, setMaterialRequest] = useState<string>();
  const [materialFiles, setMaterialFiles] = useState<RequestFiles>();
  const [folderInput, setFolderInput] = useState(false);
  function prepareMaterial(
    v: WorkflowVersion,
    request?: string,
    files?: RequestFiles,
    goal?: string,
    fromFolder = false,
  ) {
    setFolderInput(fromFolder);
    setMaterialGoal(goal);
    setMaterialFiles(files);
    setMaterialRequest(request);
    setMaterialVersion(v);
  }
  const [materialVersion, setMaterialVersion] =
    useState<WorkflowVersion | null>(null);
  const [library, setLibrary] = useState(false);
  const flow = useRef<Pick<
    ReactFlowInstance,
    'getViewport' | 'setViewport'
  > | null>(null);
  const graph = useRef<HTMLDivElement>(null);
  const reveal = useRef<string | null>(null);
  const [canvasSession, setCanvasSession] = useState(0);
  const [vertical, setVertical] = useState(() => {
    try {
      return localStorage.getItem('workplot.editor.direction') !== 'horizontal';
    } catch {
      return true;
    }
  });
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [wireMenu, setWireMenu] = useState<{
    id: string;
    position: MenuPosition;
  } | null>(null);
  const [shelf, setShelf] = useState<'save' | 'browse' | null>(null);
  const [draft, setDraft] = useState<WorkflowDefinition>(
    initial?.draft ?? blank,
  );
  const [baseline, setBaseline] = useState<WorkflowDefinition>(
    initial?.baseline ?? blank,
  );
  const [saved, setSaved] = useState<WorkflowVersion | null>(
    initial?.saved ?? null,
  );
  const [history, setHistory] = useState<
    { definition: WorkflowDefinition; selection: string; wire: string }[]
  >([]);
  const [compactNav, setCompactNav] = useState(false);
  const [entries, setEntries] = useState<
    ReturnType<typeof librarySchema.parse>
  >([]);
  const list = useMemo(
    () => entries.filter((item) => item.location === 'active'),
    [entries],
  );
  const [selected, select] = useState(initial?.selected ?? 'draft');
  const [choice, setChoice] = useState(initial?.saved?.id ?? '');
  const [run, setRun] = useState<RunView | null>(null);
  const [endedStep, setEndedStep] = useState<{
    runId: string;
    stepId: string;
  } | null>(null);
  const { record, executionSteps } = useRunDefinition(
    surface === 'detail' ? run : null,
  );
  const formStep =
    run &&
    ['running', 'waiting'].includes(run.summary.status) &&
    executionSteps.find(
      (s) => s.id === run.stepId && s.kind === 'task' && s.questionSet,
    );
  const hasForm = !!(formStep || run?.gate?.form);
  const interviewOnly = hasForm && !run?.results.length;
  const taskFocus =
    !logRoute &&
    !!run &&
    !run.gate?.startNextSession &&
    (!!run.gate ||
      (['running', 'waiting'].includes(run.summary.status) &&
        executionSteps.some(
          (s) => s.kind === 'task' && s.questionSet?.length,
        )));
  const [detailsRun, setDetailsRun] = useState('');
  const [hiddenDetailsRun, setHiddenDetailsRun] = useState('');
  const [hiddenDocumentsRun, setHiddenDocumentsRun] = useState(() =>
    inboxRoute() ? (routeRun() ?? '') : '',
  );
  const compactPanels = taskFocus || inbox;
  const showRunDetails = compactPanels
    ? detailsRun === run?.summary.id
    : hiddenDetailsRun !== run?.summary.id;
  const [mobileReader, setMobileReader] = useState(
    () => window.matchMedia('(max-width: 800px)').matches,
  );
  useEffect(() => {
    const media = window.matchMedia('(max-width: 800px)');
    const changed = () => setMobileReader(media.matches);
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);

  const [lookup, setLookup] = useState<'jump' | 'documents' | 'workflow'>();
  const [runFile, setRunFile] = useState(readRunFile);
  const [missingRun, setMissingRun] = useState('');
  const [runId, setRunId] = useState(
    () => routeRun() ?? sessionStorage.getItem('studio-run'),
  );
  const [documentSelection, setDocumentSelection] =
    useState<DocumentSelection>();
  const [performing, setPerforming] = useState(false);
  const busy = performing || !!documentSelection;
  const [lastSaved, setLastSaved] = useState<{
    id: string;
    version: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);
  const requestedStart = useRef<{ id: string; key: string } | null>(null);
  const [error, setError] = useState('');
  const [handoffFlow, setHandoffFlow] = useState('');

  const [modelOptionsOpen, setModelOptionsOpen] = useState(false);
  const modelOptions = useRef<HTMLDivElement>(null);
  const modelOptionsId = useId();
  const [modelChoice, setModelChoice] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [effort, setEffort] = useState<ModelSettings['effort']>();
  const [availableAstra, setAvailableAstra] = useState(false);
  const [execution, setExecution] = useState<ModelSettings['execution']>();
  useEffect(() => {
    let active = true;
    if (connected && (surface === 'design' || surface === 'library'))
      void localJson(executionModesSchema, '/execution-modes')
        .then((modes) => {
          if (active)
            setAvailableAstra(
              modes.some(
                (m) =>
                  m.provider === 'openai' &&
                  m.model === persistentModel &&
                  m.mode === 'persistent',
              ),
            );
        })
        .catch(() => {
          if (active) setAvailableAstra(false);
        });
    return () => {
      active = false;
    };
  }, [connected, surface]);
  const modelFields = (
    <>
      <label>
        모델{' '}
        <select
          aria-label="모델"
          value={modelChoice}
          onChange={(e) => {
            setExecution(undefined);
            setModelChoice(e.target.value);
          }}
        >
          <option value="">자동</option>
          {(availableAstra || modelChoice === persistentModel) && (
            <option value={persistentModel}>Astra 6.3 · OpenAI</option>
          )}
          <option value="gpt-6.2-sol">Sol (gpt-6.2-sol)</option>
          <option value="gpt-6.2-astra">Astra (gpt-6.2-astra)</option>
          <option value="gpt-6.1-terra">Terra (gpt-6.1-terra)</option>
          <option value="custom">직접 입력</option>
        </select>
      </label>
      {modelChoice === 'custom' && (
        <label>
          모델 ID
          <input
            value={customModel}
            placeholder="예: gpt-6.2-sol"
            maxLength={96}
            onChange={(e) => setCustomModel(e.target.value)}
          />
        </label>
      )}
      {modelChoice === persistentModel && (
        <AstraSettings
          available={availableAstra}
          value={{ model: persistentModel, execution }}
          change={(v) => {
            setExecution(v?.execution);
            setEffort(v?.effort);
          }}
        />
      )}
      {!execution && (
        <label>
          추론 강도{' '}
          <select
            aria-label="추론 강도"
            value={effort ?? ''}
            onChange={(e) =>
              setEffort(effortLevels.find((v) => v === e.target.value))
            }
          >
            <option value="">자동</option>
            {effortLevels.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      )}
    </>
  );
  const modelControl = (
    <details>
      <summary>AI settings</summary>
      {modelFields}
    </details>
  );
  const [starting, setStarting] = useState(false);
  const [preview, setPreview] = useState<
    (DocumentSelection & { text: string }) | null
  >(null);
  const documentBrowser = useRef<HTMLDivElement>(null);
  const documentHeading = useRef<HTMLHeadingElement>(null);
  const runList = useRef<HTMLDivElement>(null);
  const reviewPrompt = useRef<HTMLElement>(null);
  const [reviewAction, setReviewAction] = useState<HTMLButtonElement | null>(
    null,
  );
  const [visibleReviewAction, setVisibleReviewAction] =
    useState<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!reviewAction) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setVisibleReviewAction(
          entry!.intersectionRatio >= 0.99 ? reviewAction : null,
        );
      },
      { threshold: 0.99 },
    );
    observer.observe(reviewAction);
    return () => observer.disconnect();
  }, [reviewAction]);
  const stepPanel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (
      preview?.focusOnMobile &&
      window.matchMedia('(max-width: 800px)').matches
    ) {
      documentHeading.current?.focus({ preventScroll: true });
      documentHeading.current?.scrollIntoView({ block: 'start' });
    }
  }, [preview]);
  const [editing, setEditing] = useState<{
    gate: string;
    rule?: string;
    selectedRules?: string[];
    original: string;
    text: string;
  }>();
  const chosenRule =
    editing?.rule === undefined
      ? undefined
      : [...(editing.selectedRules ?? []), editing.rule.trim()]
          .filter(Boolean)
          .join('\n');
  const reviewDirty =
    !!editing &&
    editing.gate === run?.gate?.id &&
    (editing.original !== editing.text || !!chosenRule);
  useEffect(() => {
    if (!reviewDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [reviewDirty]);
  useEffect(() => {
    setHandoffFlow('');
  }, [runId, preview?.name]);
  const [previewedGate, setPreviewedGate] = useState('');
  const [nodeSizes, setNodeSizes] = useState<Record<string, Dimensions>>({});
  const mouseNodeDrag = useRef(false);
  useEffect(() => {
    function finish() {
      if (!mouseNodeDrag.current) return;
      mouseNodeDrag.current = false;
      window.dispatchEvent(
        new MouseEvent('mouseup', { view: window, button: 0 }),
      );
    }
    function checkButtons(event: MouseEvent) {
      if ((event.buttons & 1) === 0) finish();
    }
    window.addEventListener('mousemove', checkButtons, true);
    window.addEventListener('blur', finish);
    return () => {
      window.removeEventListener('mousemove', checkButtons, true);
      window.removeEventListener('blur', finish);
      finish();
    };
  }, [surface, canvasSession]);
  const [dragging, setDragging] = useState<{
    id: string;
    position: XYPosition;
  } | null>(null);
  useEffect(() => {
    const id = reveal.current;
    const container = graph.current;
    if (!id || !flow.current || !container) return;
    if (!container.clientWidth) {
      reveal.current = null;
      return;
    }
    const node = draft.steps.find((s) => s.id === id);
    const size = nodeSizes[id];
    if (!node || !size) return;
    reveal.current = null;
    const { x, y, zoom } = flow.current.getViewport();
    const pan = (start: number, length: number, limit: number) => {
      const end = start + length * zoom;
      return Math.max(0, 16 - start) || Math.min(0, limit - 16 - end);
    };
    const position = canvasPosition(node, vertical);
    const dx = pan(position.x * zoom + x, size.width, container.clientWidth);
    const dy = pan(position.y * zoom + y, size.height, container.clientHeight);
    if (dx || dy) void flow.current.setViewport({ x: x + dx, y: y + dy, zoom });
  }, [draft, nodeSizes, vertical, selected, properties]);
  const mobileSelection = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    mobileSelection.current?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
    });
  }, [surface, selected, properties, flowSettings]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const confirmedRoute = useRef<string | null>(null);
  function finishEdit(destination: string) {
    if (location.hash === destination) return;
    confirmedRoute.current = destination;
    location.hash = destination;
  }
  const flowsUrl = saved ? '#/library/' + saved.id : '#/library';
  useLayoutEffect(() => {
    if (designTarget() && designTarget() !== saved?.id) return;
    try {
      if (dirty)
        sessionStorage.setItem(
          recoveryKey(saved?.id),
          JSON.stringify({
            draft,
            baseline,
            saved,
            selected,
            flowSettings,
            setup: editorSetup,
          }),
        );
      else {
        sessionStorage.removeItem(recoveryKey(saved?.id));
        setRestored(false);
      }
      setStorageFailed(false);
    } catch {
      setStorageFailed(dirty);
      if (dirty) {
        const warn = (event: BeforeUnloadEvent) => {
          event.preventDefault();
          event.returnValue = true;
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
      }
    }
  }, [draft, baseline, saved, selected, flowSettings, editorSetup, dirty]);
  const ordered = orderedSteps(draft);
  const joined = ordered.length === draft.steps.length;
  const steps = joined ? ordered : draft.steps;
  const [slotSettings, setSlotSettings] = useState<ReturnType<
    typeof slotSettingsSchema.parse
  > | null>(null);
  const slotDialog = useRef<HTMLDialogElement>(null);
  const [pageSize, setPageSize] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('workplot.runList.pageSize'));
      return runPageSizes.find((size) => size === saved) ?? runPageSizes[0];
    } catch {
      return runPageSizes[0];
    }
  });
  function listLocation() {
    const params = new URLSearchParams(location.hash.split('?')[1]);
    const f = params.get('filter'),
      p = Number(params.get('page'));
    return {
      page: Number.isSafeInteger(p) && p > 0 ? p : 1,
      filter:
        f === 'waiting' ||
        f === 'running' ||
        f === 'stopped' ||
        f === 'other' ||
        f === 'failed' ||
        f === 'completed'
          ? f
          : 'all',
      query: params.get('q') ?? '',
      project: params.get('project') ?? '',
    } as const;
  }
  const [requestedPage, setPage] = useState(() => listLocation().page);
  const [runProject, setRunProject] = useState(() => listLocation().project);
  const [runQuery, setRunQuery] = useState(() => listLocation().query);
  const [filter, setFilter] = useState<
    ReturnType<typeof listLocation>['filter']
  >(() => listLocation().filter);
  useEffect(() => {
    function route(event: HashChangeEvent) {
      const from = new URL(event.oldURL);
      const destination = new URL(event.newURL).hash;
      const path = destination.split('?')[0]!;
      const confirmed = confirmedRoute.current === destination;
      confirmedRoute.current = null;
      if (
        dirty &&
        !confirmed &&
        path !== from.hash.split('?')[0] &&
        (path === '#/new' ||
          path === '#/library' ||
          path.startsWith('#/library/') ||
          (path.startsWith('#/design/') && path !== designUrl(saved?.id)))
      ) {
        window.history.replaceState(window.history.state, '', from);
        setLeaveTo(destination);
        return;
      }
      if (location.hash.split('?')[0] === '#/runs') {
        const next = listLocation();
        setRunQuery(next.query);
        setRunProject(next.project);
        setFilter(next.filter);
        setPage(next.page);
      }
      const id = routeRun();
      setDocumentSelection(undefined);
      setLookup(undefined);
      setRunFile(id ? readRunFile() : null);
      if (id && inboxRoute()) setHiddenDocumentsRun(id);
      setError('');
      if (id && id !== runId) {
        setRunId(id);
        setDetailsRun('');
        sessionStorage.setItem('studio-run', id);
        setRun(null);
        setPreview(null);
        setPreviewedGate('');
      }
      setMaterialVersion(null);
      setGitPrep(null);
      const openLog = (location.hash.split('?')[0] ?? '').endsWith('/log');
      setLogRoute(openLog);
      if (openLog) setHiddenDetailsRun('');
      setMasterId(routeMaster());
      setTarget(designTarget());
      setSkillSetup(readSkillSetup());
      setSkillRegistrationOpen(false);
      setDocumentRequest(readDocumentRoute());
      setRouteProblem('');
      setSurface(screen());
      setProposalMode(null);
      setLibrary(false);
      titleRef.current?.focus({ preventScroll: true });
    }
    window.addEventListener('hashchange', route);
    return () => window.removeEventListener('hashchange', route);
  }, [runId, dirty, saved?.id]);
  const running = (status: RunView['summary']['status']) =>
    status === 'queued' || status === 'running';
  const byId = new Map(rows?.map((row) => [row.id, row]));
  const parentIds = new Set(rows?.map((row) => row.previousSessionId));
  const latestRows = rows?.filter((row) => !parentIds.has(row.id));
  function earlierSessions(row: RunList[number]) {
    const chain: RunList = [];
    const seen = new Set([row.id]);
    let parent = row.previousSessionId;
    while (parent && !seen.has(parent)) {
      const previous = byId.get(parent);
      if (!previous) break;
      chain.push(previous);
      seen.add(parent);
      parent = previous.previousSessionId;
    }
    return chain;
  }
  const terms = runQuery.trim().normalize().toLocaleLowerCase().split(/\s+/u);
  const searchedRows = latestRows?.filter((row) => {
    if (runProject && runProject !== row.projectName) return false;
    if (!runQuery.trim()) return true;
    const text = [
      row.name,
      row.requestedByAgent,
      row.flowName,
      row.projectName,
      row.projectBranch,
      row.failureStep,
      row.failureHint,
      row.sessionSummary,
      row.id,
    ]
      .join(' ')
      .normalize()
      .toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
  const groupedRows = {
    all: searchedRows,
    running: searchedRows?.filter((row) => running(row.status)),
    waiting: searchedRows?.filter(needsInput),
    failed: searchedRows?.filter(
      (row) => row.status === 'failed' && !row.quotaRetryAt,
    ),
    stopped: searchedRows?.filter((row) => row.status === 'stopped'),
    other: searchedRows?.filter(
      (row) =>
        !running(row.status) &&
        !needsInput(row) &&
        row.status !== 'completed' &&
        row.status !== 'stopped' &&
        (row.status !== 'failed' || !!row.quotaRetryAt),
    ),
    completed: searchedRows?.filter((row) => row.status === 'completed'),
  };
  const visibleRows = groupedRows[filter];
  const pageCount = Math.max(
    1,
    Math.ceil((visibleRows?.length ?? 0) / pageSize),
  );
  const currentPage = Math.min(requestedPage, pageCount);
  const offset = (currentPage - 1) * pageSize;
  useEffect(() => {
    if (
      surface !== 'monitor' ||
      !rows ||
      location.hash.split('?')[0] !== '#/runs'
    )
      return;
    const q = new URLSearchParams();
    if (filter !== 'all') q.set('filter', filter);
    if (runQuery) q.set('q', runQuery);
    if (runProject) q.set('project', runProject);
    if (currentPage > 1) q.set('page', String(currentPage));
    window.history.replaceState(
      window.history.state,
      '',
      '#/runs' + (q.size ? '?' + q : ''),
    );
  }, [surface, rows, filter, runQuery, runProject, currentPage]);
  const pageRows = visibleRows?.slice(offset, offset + pageSize) ?? [];
  useEffect(() => {
    if (!connected) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const [result, settings] = await Promise.all([
          localJson(runListSchema, '/runs'),
          localJson(slotSettingsSchema, '/development-slots').catch(() => null),
        ]);
        if (!disposed) {
          setRunList({ rows: result, error: '' });
          setSlotSettings(settings);
        }
      } catch (error) {
        if (!disposed)
          setRunList((previous) => ({ ...previous, error: message(error) }));
      } finally {
        if (!disposed) timer = setTimeout(refresh, 2000);
      }
    }
    void refresh();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [connected, run?.summary.status, run?.summary.id, setRunList]);
  const step = steps.find((item) => item.id === selected) ?? steps[0];
  const link = step?.kind === 'task' ? step.workflowRef : undefined;
  const [documentRequest, setDocumentRequest] = useState(readDocumentRoute);
  const [chatTargets, setChatTargets] = useState<ChatTarget[]>([]);
  const [openChat, setOpenChat] = useState('');
  function askEditor(
    targetStep: Step | undefined,
    file?: string,
    sessions?: ChatTarget['sessions'],
  ) {
    const key = JSON.stringify([
      saved?.id,
      targetStep?.id,
      file,
      sessions?.map((r) => r.id),
    ]);
    const editable = targetStep?.kind === 'task' && !targetStep.workflowRef;
    const target: ChatTarget = {
      key,
      label: [
        draft.name,
        targetStep?.title ?? (file ? undefined : 'Flow'),
        file,
        sessions?.map((r) => 'Session ' + r.runNumber).join(' / '),
      ]
        .filter(Boolean)
        .join(' › '),
      context: JSON.stringify({
        goal: draft.goal,
        doneWhen: draft.doneWhen,
        steps: steps.map((s) => ({
          id: s.id,
          title: s.title,
          kind: s.kind,
          inputs: s.kind === 'task' ? s.inputFrom : undefined,
        })),
        links: draft.links,
      }).slice(0, 8000),
      prompt: editable ? targetStep.instructions : null,
      stepId: targetStep?.id,
      file,
      sessions,
    };
    setChatTargets((items) => [...items.filter((i) => i.key !== key), target]);
    setOpenChat(key);
  }
  const documentTrigger = useRef<HTMLElement | null>(null);
  function openDocument(route: DocumentRoute) {
    documentTrigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    window.history.pushState(null, '', documentUrl(route));
    setDocumentRequest(route);
  }
  useEffect(() => {
    if (documentRequest && documentRequest.workflow === saved?.id)
      inspect(documentRequest.step);
  }, [documentRequest?.step, documentRequest?.workflow, saved?.id]);
  useEffect(() => {
    function restoreStep() {
      const id = new URLSearchParams(location.hash.split('?')[1]).get('step');
      if (
        id &&
        saved?.id === designTarget() &&
        saved?.definition.steps.some((s) => s.id === id)
      )
        inspect(id, false);
    }
    restoreStep();
    window.addEventListener('hashchange', restoreStep);
    return () => window.removeEventListener('hashchange', restoreStep);
  }, [saved?.id, saved?.version]);
  const [linkedRecord, setLinkedRecord] = useState<WorkflowVersion | null>(
    null,
  );
  useEffect(() => {
    setLinkedRecord(null);
    if (!link) return;
    const cancel = new AbortController();
    void localRequest(
      '/workflows/' + link.id + '/versions/' + link.version,
      'GET',
      undefined,
      cancel.signal,
    )
      .then((r) => r.json())
      .then((value) => {
        if (!cancel.signal.aborted)
          setLinkedRecord(workflowVersionSchema.parse(value));
      })
      .catch((e) => {
        if (!cancel.signal.aborted) setError(message(e));
      });
    return () => cancel.abort();
  }, [link?.id, link?.version]);
  useEffect(() => {
    if (surface === 'library') return;
    const name =
      surface === 'design'
        ? draft.name
        : rows?.find((row) => row.id === routeRun())?.name;
    const menu = menuName;
    document.title = [name, menu, 'Workplot'].filter(Boolean).join(' · ');
  }, [surface, draft.name, rows, runId, menuName]);
  const plan = workflowPlan(draft);
  const index = steps.findIndex(({ id }) => id === step?.id);
  const canDeleteStep = joined && steps.length >= 2;
  const previousStep = steps[index - 1];
  const nextStep = steps[index + 1];
  const affectedTasks =
    canDeleteStep && step
      ? steps
          .slice(index + 1)
          .filter(
            (item) => item.kind === 'task' && item.inputFrom?.includes(step.id),
          )
      : [];
  const precedingTasks = steps
    .slice(0, index)
    .filter((item) => item.kind === 'task');
  const selectedInputs = step?.kind === 'task' ? step.inputFrom : undefined;
  const plannedInputs =
    plan.steps.find((item) => item.id === step?.id)?.inputs ?? [];
  const invalidInputs =
    selectedInputs?.filter(
      (id) => !precedingTasks.some((item) => item.id === id),
    ) ?? [];
  const connectedInputs = plannedInputs.filter(
    (id) => !invalidInputs.includes(id),
  );
  const titleFor = (id: string) => {
    const item = steps.find((step) => step.id === id);
    return item ? item.title.trim() || 'Untitled' : '삭제된 단계';
  };
  const active = Boolean(run && activeStatuses.has(run.summary.status));
  const checkingRun = runId !== null && run?.summary.id !== runId;
  const reviewReady =
    !run?.results.length ||
    (previewedGate === run.gate?.id && preview?.name === run.results.at(-1));

  async function updateList() {
    setEntries(await localJson(librarySchema, '/library'));
  }
  const inLibrary = surface === 'library';
  useEffect(() => {
    if (!connected || inLibrary) return;
    void updateList().catch((error: unknown) => setError(message(error)));
  }, [connected, inLibrary]);
  const reviewFile = run?.results.at(-1);
  const activeWorksheetText =
    taskFocus &&
    reviewReady &&
    run?.gate?.kind === 'review' &&
    !run.gate.startNextSession &&
    editing?.gate !== run.gate.id &&
    preview?.name === reviewFile &&
    !preview?.searchMatch?.query
      ? preview?.text
      : undefined;
  const worksheet = useMemo(
    () => (activeWorksheetText ? readWorksheet(activeWorksheetText) : null),
    [activeWorksheetText],
  );
  const documentReview = !worksheet && run?.gate?.kind === 'review';
  const separateBrowser =
    !taskFocus || (documentReview && !mobileReader && !!reviewFile);
  const hasDocumentBrowser = separateBrowser && !!run?.results.length;
  const showDocumentBrowser =
    hasDocumentBrowser && hiddenDocumentsRun !== run?.summary.id;
  const reviewAuthor = executionSteps.find(
    (s) => s.kind === 'task' && s.id + '.md' === reviewFile,
  );
  const ruleLimit =
    reviewAuthor?.kind === 'task'
      ? Math.min(2000, 7998 - reviewAuthor.instructions.length)
      : 0;
  const previewStep = record?.definition.steps.find(
    (item) => item.id + '.md' === preview?.name,
  );
  const origin = run?.summary.origin;
  const previewIndex = executionSteps.findIndex(
    (item) => item.id + '.md' === preview?.name,
  );
  const executedPreviewStep = executionSteps[previewIndex];
  const originIndex = origin
    ? executionSteps.findIndex((item) => item.id === origin.stepId)
    : -1;
  const inheritedResult = previewIndex >= 0 && previewIndex < originIndex;
  const linkedResult =
    !previewStep ||
    (previewStep.kind === 'task' && Boolean(previewStep.workflowRef));
  const promptSource = linkedResult
    ? 'linked'
    : inheritedResult
      ? 'inherited'
      : 'direct';
  const comparablePrompt =
    executedPreviewStep?.kind === 'task' &&
    (!origin || originIndex >= 0) &&
    (promptSource === 'direct' || run?.summary.status === 'completed')
      ? executedPreviewStep
      : null;
  const gateId = run?.gate?.kind === 'review' ? run.gate.id : undefined;
  const chosenFile = routeRun() === run?.summary.id ? runFile : null;
  const rememberedRun = run?.summary.id;
  const rememberedWorkflow = run?.summary.workflowId;
  const visibleFile = preview?.name;
  const rememberedFile =
    visibleFile && run?.results.includes(visibleFile) ? visibleFile : undefined;
  useEffect(() => {
    if (
      surface === 'detail' &&
      rememberedRun &&
      rememberedWorkflow &&
      rememberedRun === routeRun()
    )
      rememberRun(rememberedWorkflow, rememberedRun, rememberedFile);
  }, [surface, rememberedRun, rememberedWorkflow, rememberedFile]);
  const autoOpenReview =
    run?.gate?.kind === 'review' &&
    routeRun() === run.summary.id &&
    (location.hash.endsWith('/review') ||
      location.hash === '#/runs/' + run.summary.id);
  const readingResult =
    surface === 'detail' &&
    !logRoute &&
    run?.summary.id === routeRun() &&
    (run?.summary.status === 'completed' || run?.summary.status === 'failed');
  const availableFile = (name?: string | null) =>
    name && run?.results.includes(name) ? name : undefined;
  const fileToOpen =
    documentSelection?.name ??
    availableFile(chosenFile) ??
    (autoOpenReview && gateId ? reviewFile : undefined) ??
    (readingResult && run
      ? (availableFile(preview?.name) ??
        availableFile(lastRunFile(run.summary.workflowId, run.summary.id)) ??
        run.results.at(-1))
      : undefined);
  useEffect(() => {
    const file = fileToOpen;
    if (surface !== 'detail' || !file || !runId || routeRun() !== runId) return;
    const selection = documentSelection;
    if (
      !selection &&
      preview?.name === file &&
      (!gateId || file !== reviewFile || previewedGate === gateId)
    )
      return;
    const controller = new AbortController();
    let requestHash = location.hash;
    const current = () =>
      !controller.signal.aborted && location.hash === requestHash;
    void localRequest(
      '/runs/' + runId + '/results/' + encodeURIComponent(file),
      'GET',
      undefined,
      controller.signal,
    )
      .then((response) => response.text())
      .then((text) => {
        if (!current()) return;
        if (selection) {
          const url =
            (inboxRoute() ? '#/inbox/' : '#/runs/') +
            runId +
            '?file=' +
            encodeURIComponent(file);
          window.history.replaceState(window.history.state, '', url);
          requestHash = location.hash;
          setRunFile(file);
          if (taskFocus && mobileReader) setDetailsRun('');
        }
        if (
          (selection?.focusOnMobile ?? true) &&
          window.matchMedia('(max-width: 800px)').matches
        )
          setHiddenDocumentsRun(runId);
        setPreview({
          ...selection,
          name: file,
          text,
          evidenceQuote:
            selection?.evidenceQuote && text.includes(selection.evidenceQuote)
              ? selection.evidenceQuote
              : undefined,
        });
        if (file === reviewFile && gateId) setPreviewedGate(gateId);
      })
      .catch((error) => {
        if (current()) setError(message(error));
      })
      .finally(() => {
        if (selection && current()) setDocumentSelection(undefined);
      });
    return () => controller.abort();
  }, [
    surface,
    fileToOpen,
    reviewFile,
    gateId,
    runId,
    documentSelection,
    taskFocus,
    mobileReader,
  ]);
  const failedCommit =
    run?.summary.status === 'failed' &&
    executionSteps.some(
      (s) =>
        s.id === run.stepId &&
        s.kind === 'task' &&
        s.tool === 'verified-commit',
    );
  const observedStatus = rows?.find((row) => row.id === runId)?.status;
  useEffect(() => {
    if (!runId || !connected || busy) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const updated = await localJson(
          runViewSchema,
          '/runs/' + runId + '/view',
        );
        if (!disposed) {
          setMissingRun('');
          setRun(updated);
          if (
            activeStatuses.has(updated.summary.status) ||
            updated.quotaRetryAt
          )
            timer = setTimeout(refresh, 700);
          else if (updated.retention && !updated.retention.expired)
            timer = setTimeout(refresh, 60_000);
          if (updated.retention?.expired)
            setPreview((current) =>
              current && !updated.results.includes(current.name)
                ? null
                : current,
            );
        }
      } catch (error) {
        if (!disposed) {
          setError(message(error));
          if (error instanceof LocalRequestError && error.status === 404)
            setMissingRun(runId!);
          else timer = setTimeout(refresh, 2000);
        }
      }
    }
    void refresh();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [runId, connected, busy, observedStatus]);

  function change(next: WorkflowDefinition) {
    setHistory((previous) => [
      ...previous.slice(-29),
      {
        definition: draft,
        selection: step?.id ?? selected,
        wire: selectedWire,
      },
    ]);
    setDraft(next);
    setError('');
  }
  function reset(
    definition: WorkflowDefinition,
    record: WorkflowVersion | null,
    keepView = false,
  ) {
    setEditorSetup([]);
    setChatTargets([]);
    setOpenChat('');
    setSelectedWire('');
    setEditSession((n) => n + 1);
    setDraft(definition);
    setBaseline(definition);
    setSaved(record);
    setHistory([]);
    reveal.current = null;
    if (!keepView) {
      setCanvasSession((s) => s + 1);
      setNodeSizes({});
      setDragging(null);
      setFlowSettings(false);
      setProperties(initialProperties(editorPreferences.properties));
    }
    const restored =
      keepView && definition.steps.some((s) => s.id === selected);
    select(restored ? selected : (orderedSteps(definition)[0]?.id ?? ''));
    setChoice(record?.id ?? '');
    setLibrary(false);
  }
  const canvasId = saved && (vertical ? saved.id + '.vertical' : saved.id);
  const openingViewport = useMemo(
    () =>
      surface === 'design' && editorPreferences.canvas === 'restore' && canvasId
        ? restoreCanvas(canvasId)
        : undefined,
    [surface, editorPreferences.canvas, canvasId, canvasSession],
  );
  const waitingForDesign =
    surface === 'design' && target !== null && saved?.id !== target;
  useEffect(() => {
    if (surface !== 'design') return;
    if (target === null) {
      if (saved && location.hash === '#/design') {
        window.history.replaceState(
          window.history.state,
          '',
          designUrl(saved.id),
        );
        setTarget(saved.id);
      }
      return;
    }
    if (saved?.id === target || designTarget() !== target) return;
    if (!workflowIdSchema.safeParse(target).success) {
      setRouteProblem('플로우 주소가 올바르지 않습니다.');
      return;
    }
    const recovered = readEditorRecovery(target);
    const controller = new AbortController();
    setRouteProblem('');
    localRequest('/workflows/' + target, 'GET', undefined, controller.signal)
      .then((r) => r.json())
      .then((raw) => {
        if (controller.signal.aborted || designTarget() !== target) return;
        const record = workflowVersionSchema.parse(raw);
        if (recovered?.saved?.version === record.version) {
          reset(recovered.baseline, record);
          setDraft(recovered.draft);
          select(recovered.selected);
          setFlowSettings(recovered.flowSettings);
          setEditorSetup(recovered.setup ?? []);
          setRestored(true);
          return;
        }
        const key = recoveryKey(target) + '.previous';
        if (recovered?.saved) {
          sessionStorage.setItem(
            key + '.' + recovered.saved.version,
            JSON.stringify(recovered),
          );
          sessionStorage.setItem(key, String(recovered.saved.version));
        }
        const version = Number(sessionStorage.getItem(key));
        const archived = version && sessionStorage.getItem(key + '.' + version);
        setOlderDraft(
          archived
            ? { id: record.id, version, draft: JSON.parse(archived).draft }
            : null,
        );
        reset(record.definition, record);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setRouteProblem(message(e));
      });
    return () => controller.abort();
  }, [surface, target, saved?.id, routeAttempt]);
  function replaceStep(next: Step) {
    change({
      ...draft,
      steps: draft.steps.map((item) => (item.id === next.id ? next : item)),
    });
  }
  function changeOrder(next: Step[]) {
    change({ ...draft, steps: next, links: chain(next) });
  }
  function wire(
    from: string,
    to: string,
    previous?: { source: string; target: string },
  ) {
    if (
      busy ||
      from === to ||
      draft.links.some((link) => link.from === from && link.to === to)
    )
      return;
    const links = draft.links.filter(
      (link) =>
        link.from !== from &&
        link.to !== to &&
        !(previous?.source === link.from && previous.target === link.to),
    );
    if (cycle(from, to, links)) {
      setError('이 연결은 순환합니다. 기존 연결을 먼저 해제하세요.');
      return;
    }
    change({ ...draft, links: to ? [...links, { from, to }] : links });
    setSelectedWire(previous && to ? from + ':' + to : '');
  }
  function openRun(id: string) {
    location.hash = '/runs/' + id;
    setSurface('detail');
  }
  function move(offset: number) {
    const index = steps.findIndex((item) => item.id === step?.id);
    const next = [...steps];
    const current = next[index];
    const adjacent = next[index + offset];
    if (!current || !adjacent) return;
    next[index] = { ...adjacent, position: current.position };
    next[index + offset] = { ...current, position: adjacent.position };
    reveal.current = current.id;
    changeOrder(next);
  }
  function add(kind: Step['kind'] | 'ai-review' | 'router', after = step?.id) {
    const index = steps.findIndex((s) => s.id === after),
      anchor = steps[index];
    if (!anchor || !joined || busy || steps.length >= 32) return;
    const entry = {
      id: 'step-' + crypto.randomUUID(),
      title:
        kind === 'router'
          ? '개선 경로 선택'
          : kind === 'ai-review'
            ? 'AI 검토'
            : kind === 'task'
              ? '새 작업'
              : '사용자 검토',
      position: anchor.position,
    };
    const created: Step =
      kind === 'review'
        ? { ...entry, kind }
        : {
            ...entry,
            kind: 'task',
            ...(kind === 'router' && {
              workspaceAccess: 'read-only' as const,
              improvementRoutes: {
                screen:
                  '화면 구성이나 조작이 불편한 경우, 개선할 화면과 확인 방법을 제안한다.',
                feature:
                  '기능이 없거나 동작이 잘못된 경우, 필요한 변경과 검사 방법을 제안한다.',
              },
            }),
            ...(kind === 'ai-review' && { aiReview: true as const }),
            instructions:
              kind === 'router'
                ? '앞 단계의 계획을 읽고 필요한 개선 경로를 선택한다. 선택한 경로의 개선안을 다음 단계에 전달한다.'
                : kind === 'ai-review'
                  ? '첫 회차에는 작업 요청과 완료 기준을 원본 자료 및 선행 결과와 대조하세요. 후속 회차에는 인계된 요청의 달성 근거와 남은 질문도 확인하세요. 첫 단계나 직접 빈 선택처럼 정의에 맞는 빈 입력은 전달 누락에서 제외하세요. 오류와 미확인 항목을 구분해 검토 의견에 기록하세요.'
                  : '',
            agent: 'codex',
          };
    reveal.current = entry.id;
    const inserted = insertWorkflowStep(steps, index, created);
    const consumer = inserted
      .slice(index + 2)
      .find((item) => item.kind === 'task');
    if (kind === 'router' && consumer?.kind === 'task' && consumer.inputFrom) {
      const prior = steps
        .slice(0, index + 1)
        .findLast((item) => item.kind === 'task');
      const sources = consumer.inputFrom.filter((id) => id !== prior?.id);
      if (sources.length >= 4) {
        setError(
          '다음 단계가 이미 문서 4개를 받습니다. 전달할 문서를 조정한 뒤 분기를 추가하세요.',
        );
        return;
      }
      inserted[inserted.indexOf(consumer)] = {
        ...consumer,
        inputFrom: [...sources, entry.id],
      };
    }
    changeOrder(inserted);
    inspect(entry.id);
  }
  const sessionGate = steps.find(
    (s) => s.kind === 'review' && s.startNextSession,
  );
  function addSessionLoop() {
    const last = steps.at(-1);
    if (!last || !joined || busy || sessionGate || steps.length > 30) return;
    const handoff: Step = {
      id: 'handoff-' + crypto.randomUUID(),
      kind: 'task',
      title: '다음 회차 준비',
      position: last.position,
      agent: 'codex',
      workspaceAccess: 'read-only',
      inputFrom: steps
        .filter((s) => s.kind === 'task')
        .slice(-4)
        .map((s) => s.id),
      instructions:
        '이번 회차의 작업 요청과 전달받은 결과를 읽고 다음 회차의 첫 단계가 사용할 인계 문서를 작성한다. 완료한 일과 근거, 아직 확인할 점을 구분하고 다음에 진행할 과제 한 가지와 선택 이유를 제시한다. 완료한 과제를 반복하지 않는다. 남은 과제가 없으면 종료를 권한다. 2,000자 이내로 작성한다.',
    };
    const next = insertWorkflowStep(steps, steps.length - 1, handoff);
    const gate: Step = {
      id: 'continue-' + crypto.randomUUID(),
      kind: 'review',
      title: '다음 회차 시작 승인',
      startNextSession: true,
      position: last.position,
    };
    changeOrder(insertWorkflowStep(next, next.length - 1, gate));
    reveal.current = gate.id;
  }
  function undo() {
    const old = history.at(-1);
    if (!old) return;
    select(old.selection);
    setSelectedWire(old.wire);
    setError('');
    reveal.current = old.selection;
    setDraft(old.definition);
    setHistory(history.slice(0, -1));
  }
  function perform(work: () => Promise<unknown>) {
    if (busyRef.current || documentSelection) return;
    busyRef.current = true;
    setPerforming(true);
    setError('');
    void work()
      .catch((error: unknown) => setError(message(error)))
      .finally(() => {
        busyRef.current = false;
        setPerforming(false);
      });
  }
  function save(destination?: string) {
    perform(async () => {
      setSaving(true);
      try {
        if (!joined) throw new Error('모든 단계를 하나의 흐름으로 연결하세요.');
        const empty = steps.find(
          (s) => s.kind === 'task' && !s.workflowRef && !s.instructions.trim(),
        );
        if (empty) {
          setPromptTarget((t) => t + 1);
          reveal.current = empty.id;
          inspect(empty.id);
          throw new Error(
            '‘' + titleFor(empty.id) + '’의 Prompt에 할 일을 적어 주세요.',
          );
        }
        const parsed = workflowDefinitionSchema.safeParse(draft);
        if (!parsed.success) {
          const connection = parsed.error.issues.find(
            (issue) => issue.path.at(-1) === 'inputFrom',
          );
          if (connection) {
            const item = draft.steps[Number(connection.path[1])];
            if (item) inspect(item.id);
            throw new Error(
              '‘' +
                (item?.title || '작업') +
                '’ 단계의 전달받을 문서를 확인하세요. 앞서 실행되는 작업의 결과만 연결할 수 있습니다.',
            );
          }
          throw new Error(
            '플로우 이름과 각 작업 단계의 제목·지침을 입력하세요.',
          );
        }
        const response = saved
          ? await localRequest('/workflows/' + saved.id, 'PUT', {
              baseVersion: saved.version,
              definition: parsed.data,
            })
          : await localRequest('/workflows', 'POST', parsed.data);
        const record = workflowVersionSchema.parse(await response.json());
        if (!saved) sessionStorage.removeItem(recoveryKey());
        if (
          !destination &&
          screen() === 'design' &&
          designTarget() !== record.id
        )
          finishEdit(
            designUrl(record.id) + (skillSetup ? skillSetupQuery : ''),
          );
        setSaved(record);
        setLastSaved({ id: record.id, version: record.version });
        setDraft(record.definition);
        setBaseline(record.definition);
        setChoice(record.id);
        if (destination) finishEdit(destination);
        await updateList();
      } finally {
        setSaving(false);
      }
    });
  }
  const [connectingProject, setConnectingProject] = useState(false);
  const [gitPrep, setGitPrep] = useState<{
    version: WorkflowVersion;
    material?: RunMaterial;
    request?: string;
    files?: RequestFiles;
  } | null>(null);
  function prepareGit(
    version: WorkflowVersion,
    request?: string,
    files?: RequestFiles,
    material?: RunMaterial,
  ) {
    setError('');
    setGitPrep({ version, request, files, material });
  }
  function start(
    version: WorkflowVersion | null = saved,
    material?: RunMaterial,
    taskRequest?: string,
    requestFiles?: RequestFiles,
  ) {
    if (!version) return;
    perform(async () => {
      if (
        version.definition.projectFolder &&
        !requestFiles?.workspace &&
        !requestFiles?.gitTarget
      ) {
        prepareGit(version, taskRequest, requestFiles, material);
        return;
      }
      if (requestFiles?.workspace && !requestFiles.gitTarget) {
        const { location } = await (
          await localRequest('/git/inspect', 'POST', {
            path: requestFiles.workspace,
          })
        ).json();
        if (location) {
          prepareGit(version, taskRequest, requestFiles, material);
          return;
        }
      }
      const usesCodex = version.definition.steps.some(
        (s) =>
          s.kind === 'task' &&
          !s.workflowRef &&
          (s.agent ?? 'codex') === 'codex',
      );
      const model = modelChoice === 'custom' ? customModel.trim() : modelChoice;
      if (usesCodex && modelChoice === 'custom' && !model)
        throw Error('실행할 모델 ID를 입력하세요.');
      const modelSettings =
        usesCodex && (model || effort)
          ? { model: model || undefined, effort, execution }
          : undefined;
      if (
        modelSettings?.model &&
        !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(modelSettings.model)
      )
        throw Error(
          '모델 ID에는 영문, 숫자, 점, 밑줄, 하이픈을 사용할 수 있습니다.',
        );
      const key = JSON.stringify([
        modelSettings,
        version.id,
        version.version,
        material,
        taskRequest,
        requestFiles,
      ]);
      const id =
        requestedStart.current?.key === key
          ? requestedStart.current.id
          : crypto.randomUUID();
      requestedStart.current = { id, key };
      setStarting(true);
      try {
        const started = await localJson(runViewSchema, '/runs', 'POST', {
          id,
          workflowId: version.id,
          workflowVersion: version.version,
          modelSettings,
          material,
          taskRequest,
          requestFiles,
        });
        if (material && !(materialVersion && folderInput))
          storeMaterialDraft(version, emptyMaterialDraft);
        setMaterialVersion(null);
        setGitPrep(null);
        setRun(started);
        setRunId(id);
        sessionStorage.setItem('studio-run', id);
        openRun(id);
        requestedStart.current = null;
        setPreview(null);
      } finally {
        setStarting(false);
      }
    });
  }
  function decide(
    decision: RunDecision,
    edit?: { file: string; text: string; original: string; rule?: string },
    afterSuccess?: () => void,
  ) {
    perform(async () => {
      if (edit && decision.decision === 'accept') {
        const bytes = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(edit.original),
        );
        decision = {
          ...decision,
          edit: {
            file: edit.file,
            text: edit.text,
            ...(edit.rule?.trim() && { rule: edit.rule.trim() }),
            expected: Array.from(new Uint8Array(bytes), (b) =>
              b.toString(16).padStart(2, '0'),
            ).join(''),
          },
        };
      }
      const path = '/runs/' + runId;
      let updated: RunView;
      try {
        updated = await localJson(
          runViewSchema,
          path + '/decision',
          'POST',
          decision,
        );
      } catch (error) {
        if (!(error instanceof LocalRequestError) || error.status !== 409)
          throw error;
        updated = await localJson(runViewSchema, path + '/view');
        if (edit) {
          if (routeRun() === runId) setRun(updated);
          throw Error(
            edit.rule
              ? '규칙과 수정본을 저장하지 못했습니다. 현재 플로우 버전과 승인 상태를 확인하거나 이번 결과만 승인하세요.'
              : '승인 상태가 변경되어 수정본을 저장하지 못했습니다. 현재 결과를 확인하세요.',
            { cause: error },
          );
        }
        if (updated.gate?.id === decision.gateId) throw error;
      }
      afterSuccess?.();
      if (routeRun() !== runId) return;
      setRun(updated);
      if (edit) setPreview({ name: edit.file, text: edit.text });
      setEditing(undefined);
      if (inboxRoute() && !updated.gate) {
        setRunList((current) => ({
          ...current,
          rows:
            current.rows?.map((row) =>
              row.id === runId
                ? {
                    ...row,
                    status: updated.summary.status,
                    gateKind: undefined,
                  }
                : row,
            ) ?? null,
        }));
        location.replace('#/inbox');
      }
    });
  }
  function showFile(
    name: string,
    focusOnMobile = true,
    evidenceQuote?: string,
    searchMatch?: { query: string },
  ) {
    if (busyRef.current || !runId || routeRun() !== runId) return;
    setError('');
    setDocumentSelection({ name, focusOnMobile, evidenceQuote, searchMatch });
  }

  const [documentSources, setDocumentSources] = useState<{
    key: string;
    files: Record<string, DocumentSource | null | undefined>;
  }>();
  const sourceKey = saved ? saved.id + '/' + saved.version : '';
  useEffect(() => {
    if (!saved || !connected || surface !== 'design') return;
    const controller = new AbortController();
    const tasks = saved.definition.steps.filter((item) => item.kind === 'task');
    async function load() {
      const entries = await Promise.all(
        tasks.map(async (item) => {
          try {
            const response = await localRequest(
              '/workflows/' +
                saved!.id +
                '/versions/' +
                saved!.version +
                '/documents/' +
                encodeURIComponent(item.id + '.md'),
              'GET',
              undefined,
              controller.signal,
            );
            const sources: DocumentSource[] = await response.json();
            return [item.id, sources[0] ?? null] as const;
          } catch {
            return [item.id, undefined] as const;
          }
        }),
      );
      if (!controller.signal.aborted)
        setDocumentSources({
          key: sourceKey,
          files: Object.fromEntries(entries),
        });
    }
    void load();
    window.addEventListener('focus', load);
    return () => {
      controller.abort();
      window.removeEventListener('focus', load);
    };
  }, [saved, sourceKey, connected, surface]);
  function documentButton(item: Step) {
    const files =
      documentSources?.key === sourceKey ? documentSources.files : undefined;
    const run = files?.[item.id];
    const status = run
      ? documentSourceLabel(run, true)
      : !saved ||
          !saved.definition.steps.some((s) => s.id === item.id) ||
          run === null
        ? 'No results'
        : !connected || files
          ? 'Session unavailable'
          : 'Loading session…';
    return (
      <button
        type="button"
        disabled={!run}
        className={'nodrag nopan ' + styles.nodeFile}
        aria-label={item.id + '.md · Open · ' + status}
        title={item.id + '.md · ' + status}
        onClick={(event) => {
          event.stopPropagation();
          if (saved && run) {
            inspect(item.id);
            openDocument({
              workflow: saved.id,
              step: item.id,
              version: saved.version,
              run: run.id,
            });
          }
        }}
      >
        <span>
          {item.kind === 'task' &&
            !item.workflowRef &&
            steps.some((s) => s.kind === 'task' && s.agent === 'claude') &&
            (item.agent === 'claude'
              ? 'Claude Code · '
              : item.agent === 'unassigned'
                ? ''
                : 'Codex · ')}
          {item.id.startsWith('step-') ? '결과 문서' : item.id + '.md'}
        </span>
        <small>{status}</small>
      </button>
    );
  }
  const fitCanvas = {
    maxZoom: 1.25,
    padding: vertical ? ({ x: 0.12, y: '82px' } as const) : 0.18,
  };
  const sourcePosition = vertical ? Position.Bottom : Position.Right;
  const targetPosition = vertical ? Position.Top : Position.Left;
  function cycle(from: string, to: string, links = draft.links) {
    let id: string | undefined = to;
    const seen = new Set<string>();
    while (id && !seen.has(id)) {
      if (id === from) return true;
      seen.add(id);
      id = links.find((link) => link.from === id)?.to;
    }
    return false;
  }
  function connectionClass(id: string) {
    if (!connecting || connecting.id === id) return '';
    const from = connecting.source ? connecting.id : id,
      to = connecting.source ? id : connecting.id;
    return cycle(from, to) ||
      draft.links.some((l) => l.from === from && l.to === to)
      ? ''
      : connecting.source
        ? styles.targetReady
        : styles.sourceReady;
  }
  function inputNote(item: Step) {
    if (item.kind !== 'task' || !item.inputFrom) return null;
    const names = item.inputFrom.map(titleFor).join(', ');
    return (
      <small className={styles.inputNote} title={names || '선행 문서 없음'}>
        {names ? '↳ ' + names : '선행 문서 없음'}
      </small>
    );
  }
  const nodes = steps.map((item, index) => ({
    id: item.id,
    className: [
      vertical && isRouter(item) ? styles.routerNode : '',
      connectionClass(item.id),
    ].join(' '),
    style: vertical
      ? { width: isRouter(item) ? cardWidth * 2 : cardWidth }
      : undefined,
    data: {
      label: (
        <div
          className={styles.nodeBody}
          title={[
            item.title,
            stepType(item),
            item.kind === 'task' && instructionPreview(item.instructions),
          ]
            .filter(Boolean)
            .join('\n')}
        >
          <StepIcon item={item} first={index === 0} />
          <div>
            <strong>{item.title || 'Untitled'}</strong>
            {saved && !dirty && connected && !dashboardError && (
              <AgentMark
                labels={agentStepLabels(rows, saved.id, saved.version, item.id)}
              />
            )}
            {item.kind === 'review' ? (
              <code>
                {item.startNextSession
                  ? '↩ 승인 → 1단계 · 종료 → 끝'
                  : '사용자 승인 대기'}
              </code>
            ) : (
              <>
                <small className={styles.srOnly}>
                  {stepType(item)} · Role ·{' '}
                  {instructionPreview(item.instructions)}
                </small>
                {inputNote(item)}
                {documentButton(item)}
              </>
            )}
          </div>
          {item.kind === 'task' && item.improvementRoutes && (
            <div
              className={styles.routerPaths}
              aria-label="선택 가능한 개선 경로"
            >
              {vertical && routeFork(false)}
              <span title={item.improvementRoutes.screen}>
                {vertical && <ScanLine size={17} aria-hidden />}화면 개선
              </span>
              <span title={item.improvementRoutes.feature}>
                {vertical && <CodeXml size={17} aria-hidden />}기능 개선
              </span>
              {vertical && routeFork(true)}
            </div>
          )}
          {item.kind === 'task' && item.codexSkill && (
            <small className={styles.boundSkill} title={item.codexSkill.title}>
              ${item.codexSkill.title}
            </small>
          )}
        </div>
      ),
    },
    position:
      dragging?.id === item.id
        ? dragging.position
        : canvasPosition(item, vertical),
    measured: nodeSizes[item.id],
    handles: nodeSizes[item.id]
      ? [
          {
            type: 'source' as const,
            position: sourcePosition,
            x: nodeSizes[item.id]!.width * (vertical ? 0.5 : 1),
            y: nodeSizes[item.id]!.height * (vertical ? 1 : 0.5),
            width: 0,
            height: 0,
          },
          {
            type: 'target' as const,
            position: targetPosition,
            x: vertical ? nodeSizes[item.id]!.width / 2 : 0,
            y: vertical ? 0 : nodeSizes[item.id]!.height / 2,
            width: 0,
            height: 0,
          },
        ]
      : undefined,
    sourcePosition,
    targetPosition,
    selected: !flowSettings && item.id === step?.id,
  }));
  const starts = steps.filter(
    (item) => !draft.links.some((link) => link.to === item.id),
  );
  const paths = starts.map((start) => {
    const path: Step[] = [];
    let current: Step | undefined = start;
    while (current && !path.includes(current)) {
      path.push(current);
      const next = draft.links.find((link) => link.from === current?.id)?.to;
      current = steps.find((item) => item.id === next);
    }
    return path;
  });
  const edges = draft.links.map(({ from, to }) => {
    const afterApproval =
      steps.find((item) => item.id === from)?.kind === 'review';
    return {
      id: from + ':' + to,
      source: from,
      target: to,
      selected: selectedWire === from + ':' + to,
      className:
        !selectedWire && !flowSettings && (step?.id === from || step?.id === to)
          ? styles.stepWire
          : undefined,
      ariaLabel:
        titleFor(from) +
        (afterApproval ? ' → 승인 후 → ' : ' → ') +
        titleFor(to),
      label: afterApproval ? '승인 후' : undefined,
      labelStyle: { fontSize: 12, fontWeight: 600 },
      type: vertical ? 'smoothstep' : 'default',
      pathOptions: { borderRadius: 18, offset: 10 },
      interactionWidth: 28,
      markerEnd: { type: MarkerType.Arrow, color: 'context-stroke' },
    };
  });
  const chosenWire = edges.find((edge) => edge.id === selectedWire);
  const insertAfter = chosenWire?.source ?? step?.id;
  const insertBefore = draft.links.find((l) => l.from === insertAfter)?.to;
  const insertion = insertAfter
    ? titleFor(insertAfter) +
      ' → 새 단계 → ' +
      (insertBefore ? titleFor(insertBefore) : '끝')
    : '단계 선택 필요';
  const codexTasks = steps.filter(
    (s) =>
      s.kind === 'task' && !s.workflowRef && (s.agent ?? 'codex') === 'codex',
  );
  const codexCount = codexTasks.length;
  const overrides = codexTasks.filter(
    (s) => s.kind === 'task' && s.modelSettings,
  );
  function disconnect(id: string) {
    const edge = edges.find((item) => item.id === id);
    if (!edge || busy) return;
    change({
      ...draft,
      links: draft.links.filter(
        (link) => !(link.from === edge.source && link.to === edge.target),
      ),
    });
    setSelectedWire('');
  }
  const invalidAgent = steps.some(
    (item) => item.kind === 'task' && item.agent === 'unassigned',
  );
  const activeRows =
    rows?.filter((row) => row.occupiesSlot ?? activeStatuses.has(row.status)) ??
    [];
  const runListReady = connected && rows !== null && !dashboardError;
  const slotInfo = (
    <>
      <IconButton
        icon={MemoryStick}
        alignTip="end"
        aria-haspopup="dialog"
        disabled={!runListReady}
        onClick={() => slotDialog.current?.showModal()}
        label={
          runListReady
            ? `Active runs · ${activeRows.length}`
            : 'Checking active runs…'
        }
        indicator={runListReady ? 'Active ' + activeRows.length : '—'}
      />
      <NativeDialog
        ref={slotDialog}
        className={styles.slotDialog}
        aria-label="Active runs"
      >
        <div className={styles.slotHeading}>
          <h2>Active runs</h2>
          <button type="button" onClick={() => slotDialog.current?.close()}>
            Close
          </button>
        </div>
        <div className={styles.slotInfo}>
          {runListReady && <p>실행 {activeRows.length}개 · 슬롯 한도 없음</p>}
          {runListReady &&
            activeRows.map((row) => (
              <a
                key={row.id}
                href={'#/runs/' + row.id}
                onClick={() => slotDialog.current?.close()}
              >
                {list.find((flow) => flow.id === row.workflowId)?.name ??
                  row.name}{' '}
                v{row.workflowVersion} ·{' '}
                {row.status === 'waiting'
                  ? row.gateKind === 'question'
                    ? '답변 대기'
                    : '승인 대기'
                  : row.status === 'queued'
                    ? '시작 대기'
                    : row.status === 'unknown'
                      ? '상태 확인 필요'
                      : '실행 중'}
              </a>
            ))}
        </div>
        {slotSettings && (
          <p>
            사용 가능 CPU {slotSettings.cores}코어 · 여유 메모리{' '}
            {slotSettings.availableGiB} GiB
          </p>
        )}
      </NativeDialog>
    </>
  );
  function startDisabledReason(development = false): string {
    if (starting) return 'Starting the run.';
    if (!saved || dirty) {
      const empty = steps.find(
        (s) => s.kind === 'task' && !s.workflowRef && !s.instructions.trim(),
      );
      return empty
        ? '‘' + titleFor(empty.id) + '’의 Prompt를 작성하고 저장하세요.'
        : '먼저 Save로 변경 사항을 저장하세요.';
    }
    if (!connected) return 'Check the local server connection.';
    if (development && !runListReady) return 'Checking active runs.';
    if (
      !codexAvailable &&
      steps.some(
        (s) => s.kind === 'task' && !s.workflowRef && s.agent !== 'claude',
      )
    )
      return 'Check the Codex connection in Agent tools.';

    if (invalidAgent) return 'Assign a tool to each task.';
    if (checkingRun || busy) return 'Processing the current request.';
    return '';
  }
  const startHint = startDisabledReason(!!saved?.definition.projectFolder);
  const saveDisabled = !connected || busy || (!!saved && !dirty);
  const saveTrigger = useRef<HTMLButtonElement>(null);
  const impactVersion = dirty
    ? (saved?.version ?? 0) + 1
    : saved && lastSaved?.id === saved.id && lastSaved.version === saved.version
      ? saved.version
      : null;
  const impactMessage =
    impactVersion === null
      ? undefined
      : (dirty ? '저장하면' : '저장 완료 ·') +
        ' 새로 시작하는 실행에 v' +
        impactVersion +
        '이 적용됩니다. 진행 중인 실행과 그 루프의 다음 회차는 시작 버전을 유지합니다.';
  const saveStatus = (
    <span role="status" className={styles.version}>
      {saving
        ? 'Saving…'
        : dirty
          ? 'Unsaved changes'
          : saved
            ? `Saved · v${saved.version}`
            : 'Unsaved'}
    </span>
  );
  const saveButton = (
    <ActionButton
      className={styles.saveButton}
      emphasis={!saved || dirty ? 'primary' : 'secondary'}
      type="button"
      aria-disabled={saveDisabled}
      aria-label="Save"
      ref={saveTrigger}
      aria-keyshortcuts="Meta+S Control+S"
      title="Save flow (⌘S / Ctrl+S)"
      onClick={() => {
        if (!saveDisabled) save();
      }}
    >
      {saved && !dirty ? (
        <>
          <Check size={15} aria-hidden="true" /> {saveStatus}
        </>
      ) : (
        <>
          <Save size={15} aria-hidden="true" /> Save
        </>
      )}
    </ActionButton>
  );
  const actionIcons = {
    'Move earlier': ArrowLeft,
    'Move later': ArrowRight,
    'Delete step': Trash2,
    'Stop run': Square,
    'Retry failed step': Redo2,
    'Open flow': FolderOpen,
    'New flow': FilePlus,
  };
  const button = (label: string, action: () => void, disabled = false) => {
    const Icon = actionIcons[label as keyof typeof actionIcons];
    return (
      <button type="button" onClick={action} disabled={disabled}>
        {Icon && <Icon size={15} aria-hidden="true" />}
        {label}
      </button>
    );
  };

  function openWorkflow(id: string, stepId?: string, settings = false) {
    if (dirty || !connected) return;
    if (!stepId && !settings) {
      if (saved?.id === id && surface === 'design') {
        select(orderedSteps(saved.definition)[0]?.id ?? '');
        setFlowSettings(false);
        setSelectedWire('');
        setLibrary(false);
      }
      location.hash = designUrl(id);
      return;
    }
    const sourceHash = location.hash;
    perform(async () => {
      const record = await localJson(workflowVersionSchema, '/workflows/' + id);
      if (location.hash !== sourceHash) return;
      if (
        stepId &&
        !record.definition.steps.some((item) => item.id === stepId)
      ) {
        setError('선택한 단계는 최신 저장 플로우에서 삭제되었습니다.');
        return;
      }
      reset(record.definition, record);
      if (settings) {
        setFlowSettings(true);
        setProperties(true);
      }
      if (stepId) {
        inspect(stepId);
        reveal.current = stepId;
      }
      location.hash =
        designUrl(record.id) +
        (stepId ? '?step=' + encodeURIComponent(stepId) : '');
    });
  }
  function inspect(id: string, revealProperties = true) {
    if (saved && designTarget() === saved.id && !readDocumentRoute())
      window.history.replaceState(
        window.history.state,
        '',
        designUrl(saved.id) + '?step=' + encodeURIComponent(id),
      );
    select(id);
    setSelectedWire('');
    setFlowSettings(false);
    if (revealProperties) setProperties(true);
  }
  const stopRunButton =
    active &&
    button(
      'Stop run',
      () =>
        perform(async () => {
          setRun(
            await localJson(runViewSchema, '/runs/' + runId + '/stop', 'POST'),
          );
        }),
      busy || !connected,
    );
  function goToReview() {
    if (
      preview?.searchMatch &&
      preview.name === reviewFile &&
      readWorksheet(preview.text)
    ) {
      setPreview({ name: preview.name, text: preview.text });
      return;
    }
    requestAnimationFrame(() => {
      reviewPrompt.current?.focus({ preventScroll: true });
      reviewPrompt.current?.scrollIntoView({ block: 'center' });
    });
  }
  const gateControls = run?.gate && !run.gate.form && (
    <div
      className={styles.gate}
      data-approval={run.gate.kind === 'review'}
      data-editing={editing?.gate === run.gate.id}
    >
      <div className={styles.gateHeading}>
        <strong ref={reviewPrompt} tabIndex={-1}>
          {run.gate.kind === 'review'
            ? run.gate.startNextSession
              ? '이번 세션을 마칠까요, 다음 세션을 시작할까요?'
              : '검토 후 계속할까요?'
            : 'AI가 확인을 요청했습니다'}
        </strong>
        {reviewFile &&
        !run.gate.startNextSession &&
        run.gate.kind === 'review' ? (
          <details>
            <summary>Review instructions</summary>
            <p>{run.gate.text}</p>
          </details>
        ) : (
          <p>
            {run.gate.startNextSession
              ? run.gate.repeatsSession
                ? '반복 감지 · 이전 세션 ' +
                  run.gate.repeatsSession.slice(0, 8) +
                  '과 이번 회차의 소스와 화면 검사 결과가 같습니다. 승인하면 다음 회차에서 미달 항목을 다른 방법으로 점검합니다. Finish session은 현재 회차를 완료하고 Decline은 실행을 중단합니다.'
                : '승인하면 이 계획으로 다음 회차를 시작합니다. Finish session은 현재 회차를 완료하고 Decline은 실행을 중단합니다.'
              : run.gate.text}
          </p>
        )}
      </div>
      {run.gate.kind === 'review' && reviewFile && (
        <div className={styles.reviewTarget}>
          {!run.gate.startNextSession &&
            reviewReady &&
            preview &&
            editing?.gate !== run.gate.id && (
              <IconButton
                icon={Pencil}
                label="Edit document"
                disabled={busy}
                onClick={() =>
                  setEditing({
                    gate: run.gate!.id,
                    original: preview.text,
                    text: preview.text,
                  })
                }
              />
            )}
          <span>
            {run.gate.startNextSession ? '다음 회차 계획' : '승인 대상'} ·{' '}
            <code>{reviewFile}</code> · v{run.summary.workflowVersion}
          </span>
        </div>
      )}
      {run.gate.kind === 'review' &&
        !run.gate.startNextSession &&
        reviewReady &&
        preview &&
        preview.name === reviewFile &&
        editing?.gate === run.gate.id && (
          <div className={styles.reviewEdits}>
            <label>
              승인할 수정본
              <textarea
                rows={8}
                aria-label="승인할 수정본"
                value={editing.text}
                maxLength={128000}
                onChange={(e) =>
                  setEditing({ ...editing, text: e.target.value })
                }
              />
            </label>
            {reviewAuthor?.kind === 'task' && (
              <fieldset>
                <legend>수정 적용 범위</legend>
                <label>
                  <input
                    type="radio"
                    name="review-scope"
                    checked={editing.rule === undefined}
                    onChange={() =>
                      setEditing({
                        ...editing,
                        rule: undefined,
                        selectedRules: undefined,
                      })
                    }
                  />
                  이번 결과만 수정
                </label>
                <label>
                  <input
                    type="radio"
                    name="review-scope"
                    checked={editing.rule !== undefined}
                    onChange={() => setEditing({ ...editing, rule: '' })}
                  />
                  다음 실행에도 규칙 적용
                </label>
                {editing.rule !== undefined && (
                  <>
                    <small>
                      이번 실행은 v{run.summary.workflowVersion}로 유지됩니다.
                      승인하면 이 Flow를 v{run.summary.workflowVersion + 1}로
                      저장합니다. 어느 프로젝트에서든 새 버전으로 시작하는
                      실행부터 적용됩니다.
                    </small>
                    <ReviewSuggestions
                      key={editing.gate}
                      run={run.summary.id}
                      instructions={reviewAuthor.instructions}
                      selected={editing.selectedRules ?? []}
                      change={(selectedRules) =>
                        setEditing({ ...editing, selectedRules })
                      }
                    />
                    <label>
                      {reviewAuthor.title}에 추가할 규칙
                      <textarea
                        placeholder="직접 작성 (선택)"
                        rows={3}
                        maxLength={Math.max(0, ruleLimit)}
                        value={editing.rule}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            rule: e.target.value,
                          })
                        }
                      />
                    </label>
                    {chosenRule && chosenRule.length > ruleLimit && (
                      <p role="alert">
                        규칙을 {chosenRule.length - ruleLimit}자 줄여 주세요.
                      </p>
                    )}
                    <details>
                      <summary>Preview node instructions</summary>
                      <p style={{ whiteSpace: 'pre-wrap' }}>
                        {reviewAuthor.instructions}
                      </p>
                      <ins style={{ whiteSpace: 'pre-wrap' }}>{chosenRule}</ins>
                    </details>
                  </>
                )}
              </fieldset>
            )}
            <div className={styles.buttons}>
              <ActionButton
                onClick={() => setEditing(undefined)}
                disabled={busy}
              >
                Cancel edits
              </ActionButton>
              <ActionButton
                emphasis="primary"
                onClick={() =>
                  decide(
                    { gateId: run.gate!.id, decision: 'accept' },
                    { file: preview.name, ...editing, rule: chosenRule },
                  )
                }
                disabled={
                  busy ||
                  !connected ||
                  !editing.text.trim() ||
                  (chosenRule === undefined
                    ? editing.text === editing.original
                    : !chosenRule || chosenRule.length > ruleLimit)
                }
              >
                {editing.rule === undefined
                  ? 'Approve edits'
                  : 'Save rule and approve'}
              </ActionButton>
            </div>
          </div>
        )}
      {run.gate.kind === 'review' ? (
        <div className={styles.buttons}>
          {run.results.length > 0 &&
            !reviewReady &&
            button(
              run.gate.startNextSession
                ? 'View next session plan'
                : 'Open document for review',
              () => showFile(run.results.at(-1)!),
              busy,
            )}
          <ActionButton
            className={styles.declineReview}
            disabled={busy || !connected}
            onClick={() =>
              decide({ gateId: run.gate!.id, decision: 'decline' })
            }
          >
            Decline
          </ActionButton>
          {run.gate.startNextSession &&
            button(
              'Finish session',
              () =>
                decide({
                  gateId: run.gate!.id,
                  decision: 'finish',
                }),
              busy || !connected,
            )}
          <ActionButton
            ref={setReviewAction}
            type="button"
            emphasis="primary"
            onClick={() => decide({ gateId: run.gate!.id, decision: 'accept' })}
            disabled={
              busy ||
              !connected ||
              !reviewReady ||
              editing?.gate === run.gate.id
            }
          >
            {run.gate.startNextSession ? (
              <ArrowRight size={16} aria-hidden="true" />
            ) : (
              <Check size={16} aria-hidden="true" />
            )}
            {run.gate.startNextSession
              ? run.gate.repeatsSession
                ? 'Start next session with a new approach'
                : 'Approve and start next session'
              : 'Approve and continue'}
          </ActionButton>
        </div>
      ) : (
        <RunQuestionAnswer
          key={run.gate.id}
          gateId={run.gate.id}
          busy={busy || !connected}
          submit={(gateId, answer) =>
            decide({ gateId, decision: 'answer', answer })
          }
        />
      )}
    </div>
  );
  const retention = run?.retention;
  const archiveAction =
    retention && preview && run?.results.includes(preview.name)
      ? retention.kept.includes(preview.name)
        ? retention.expired
          ? 'delete'
          : 'release'
        : 'keep'
      : undefined;
  const canCompareResults =
    run?.summary.status === 'completed' &&
    !retention?.expired &&
    (run.summary.origin || run.results.length > 1);
  const documentTools = preview && (
    <>
      {run &&
        record &&
        comparablePrompt &&
        run.results.includes(preview.name) && (
          <RunPromptComparison
            key={run.summary.id + '/' + preview.name}
            workflowId={record.id}
            runId={run.summary.id}
            runVersion={record.version}
            feedback={
              run.ruleOrigin?.file === preview.name ? run.ruleOrigin : undefined
            }
            sourceKind={promptSource}
            step={comparablePrompt}
            file={preview.name}
            result={preview.text}
          />
        )}
      {inbox && run && (
        <a
          href={
            '#/runs/' +
            run.summary.id +
            '?file=' +
            encodeURIComponent(preview.name)
          }
          aria-label="Open in Runs"
          title="Open in Runs"
        >
          <ArrowUpRight size={18} aria-hidden="true" />
        </a>
      )}
      {canCompareResults && (
        <a
          href={'#/runs/' + run.summary.id + '/compare'}
          aria-label="Compare results"
          title="Compare results"
        >
          <GitCompareArrows size={18} aria-hidden="true" />
        </a>
      )}
      {run && archiveAction && (
        <IconButton
          icon={
            { keep: Archive, release: ArchiveRestore, delete: Trash2 }[
              archiveAction
            ]
          }
          label={
            {
              keep: 'Archive',
              release: 'Unarchive',
              delete: 'Delete archived document',
            }[archiveAction]
          }
          alignTip="end"
          disabled={busy}
          onClick={() => {
            if (
              archiveAction === 'delete' &&
              !window.confirm(
                preview.name +
                  ' 보관 문서를 삭제할까요? 삭제하면 복구할 수 없습니다.',
              )
            )
              return;
            perform(async () => {
              const id = run.summary.id;

              const updated = await localJson(
                runViewSchema,
                '/runs/' +
                  id +
                  '/results/' +
                  encodeURIComponent(preview.name) +
                  '/keep',
                'PUT',
                archiveAction,
              );
              if (routeRun() === id) {
                setMissingRun('');
                setRun(updated);
                if (archiveAction === 'delete') setPreview(null);
              }
            });
          }}
        />
      )}
    </>
  );
  const reuseRunVersion =
    run?.summary.id === runId &&
    run?.summary.status === 'completed' &&
    button(
      'Reuse this version',
      () =>
        perform(async () => {
          const version = await localJson(
            workflowVersionSchema,
            '/workflows/' +
              run.summary.workflowId +
              '/versions/' +
              run.summary.workflowVersion,
          );
          if (routeRun() === run.summary.id) prepareMaterial(version);
        }),
      busy ||
        !connected ||
        rows === null ||
        rows.some((r) => activeStatuses.has(r.status)),
    );
  const runTitle =
    rows?.find((row) => row.id === runId)?.name ??
    record?.definition.name ??
    '실행과 결과';
  const failed = run?.summary.status === 'failed';
  const inProgress =
    run &&
    !taskFocus &&
    !run.gate &&
    ['running', 'queued'].includes(run.summary.status);
  const stageId =
    run?.stepId ?? (endedStep?.runId === runId ? endedStep?.stepId : null);
  const stageTitle =
    executionSteps.find((step) => step.id === stageId)?.title ?? stageId;
  const permissionRecovery = (
    <>
      {' '}
      {run?.workspaceBlocked && run.stepId && (
        <div>
          <p>
            권한을 확인하고 흐름을 저장한 뒤, 저장한 버전으로 개발 작업을
            시작하세요.
          </p>
          {button(
            'Edit node permissions',
            () => openWorkflow(run.summary.workflowId, run.stepId ?? undefined),
            busy || dirty || !connected,
          )}
        </div>
      )}
    </>
  );
  const documentNavigation = (
    <>
      {run && (
        <RunDocuments
          key={run.summary.id}
          run={run}
          steps={executionSteps}
          selected={preview?.name}
          busy={busy}
          open={showFile}
          search={() => setLookup('documents')}
        />
      )}
      {run?.retention && (
        <details
          key={run.summary.id}
          open={run.retention.expired}
          className={styles.fileHint}
        >
          <summary>{run.retention.expired ? '보관 종료' : '보관 기한'}</summary>
          <p>
            {run.retention.expired
              ? '상세 기록 보관 기간이 끝났습니다.'
              : run.retention.expiresAt
                ? '상세 기록 보관 기한 · ' +
                  new Date(run.retention.expiresAt).toLocaleString('ko-KR', {
                    timeZone: 'Asia/Seoul',
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '루프 종료 후 30일간 상세 기록을 보관합니다.'}
          </p>
          {run.retention.summary && <p>{run.retention.summary}</p>}
        </details>
      )}
    </>
  );
  return (
    <>
      {leaveTo && (
        <Dialog.Root
          open
          onOpenChange={(open) => {
            if (!open) setLeaveTo(null);
          }}
        >
          <WorkspaceDialogSurface
            compact
            closeOnOverlayClick
            title="편집을 종료할까요?"
            description={draft.name || '새 Flow'}
            footer={
              <>
                <Dialog.Close asChild>
                  <ActionButton>Keep editing</ActionButton>
                </Dialog.Close>
                <ActionButton
                  disabled={busy}
                  onClick={() => {
                    setLeaveTo(null);
                    reset(baseline, saved);
                    finishEdit(leaveTo);
                  }}
                >
                  Discard &amp; leave
                </ActionButton>
                <ActionButton
                  emphasis="primary"
                  disabled={saveDisabled}
                  onClick={() => {
                    setLeaveTo(null);
                    save(leaveTo);
                  }}
                >
                  Save &amp; leave
                </ActionButton>
              </>
            }
          >
            <p>
              {saved
                ? '저장하지 않고 나가면 변경 사항이 사라지고 저장된 v' +
                  saved.version +
                  '은 유지됩니다.'
                : '저장하지 않고 나가면 작성 중인 초안이 사라집니다.'}
            </p>
          </WorkspaceDialogSurface>
        </Dialog.Root>
      )}
      {surface === 'design' &&
        chatTargets.map((target) => {
          const item = draft.steps.find((s) => s.id === target.stepId);
          const editable =
            item?.kind === 'task' && !item.workflowRef ? item : null;
          return (
            <EditorChat
              key={target.key}
              target={target}
              open={openChat === target.key}
              openFlow={() => setOpenChat('flow')}
              close={() => setOpenChat('')}
              currentPrompt={editable?.instructions ?? null}
              apply={(instructions) => {
                if (editable) replaceStep({ ...editable, instructions });
              }}
            />
          );
        })}
      {surface === 'design' &&
        saved &&
        documentRequest?.workflow === saved.id && (
          <DesignDocument
            key={[saved.id, documentRequest.version, documentRequest.step].join(
              '/',
            )}
            ask={(sessions) =>
              askEditor(
                draft.steps.find((s) => s.id === documentRequest.step),
                documentRequest.step + '.md',
                sessions,
              )
            }
            workflowId={saved.id}
            version={documentRequest.version}
            file={documentRequest.step + '.md'}
            busy={busy}
            run={documentRequest.run}
            compare={!!documentRequest.compare}
            onRun={(run, compare = documentRequest.compare) => {
              const route = { ...documentRequest, run, compare };
              window.history.replaceState(
                window.history.state,
                '',
                documentUrl(route),
              );
              setDocumentRequest(route);
            }}
            close={() => {
              window.history.replaceState(
                window.history.state,
                '',
                designUrl(saved.id) +
                  '?step=' +
                  encodeURIComponent(documentRequest.step),
              );
              setDocumentRequest(null);
              requestAnimationFrame(() => documentTrigger.current?.focus());
            }}
          >
            {step?.id === documentRequest.step && link && (
              <>
                <h3>하위 지침 · v{link.version}</h3>
                {linkedRecord?.id === link.id &&
                  linkedRecord.version === link.version && (
                    <LinkedInstructions
                      key={link.id + '/' + link.version}
                      record={linkedRecord}
                      disabled={!connected || busy}
                      save={(childDefinition) =>
                        perform(async () => {
                          const updated = await localJson(
                            workflowVersionSchema,
                            '/workflows/' +
                              saved.id +
                              '/steps/' +
                              step.id +
                              '/linked-instructions',
                            'PUT',
                            {
                              baseVersion: saved.version,
                              definition: draft,
                              childDefinition,
                            },
                          );
                          setSaved(updated);
                          setDraft(updated.definition);
                          setBaseline(updated.definition);
                          setHistory([]);
                          await updateList();
                        })
                      }
                    />
                  )}
                {error && <p role="alert">{error}</p>}
              </>
            )}
          </DesignDocument>
        )}
      {surface === 'design' && shelf && step && (
        <NodeShelf
          key={editSession}
          mode={shelf}
          definition={draft}
          selected={step.id}
          after={chosenWire?.source ?? step.id}
          close={() => setShelf(null)}
          apply={(definition, id) => {
            change(definition);
            inspect(id);
            reveal.current = id;
            setShelf(null);
          }}
        />
      )}
      <main
        className={styles.workspace}
        data-inbox={inbox || undefined}
        data-compact-nav={compactNav}
        data-inbox-detail={(inbox && surface === 'detail') || undefined}
        onKeyDown={(e) => {
          if (
            surface === 'design' &&
            saveTrigger.current &&
            (e.metaKey || e.ctrlKey) &&
            !e.altKey &&
            !e.shiftKey &&
            e.key.toLowerCase() === 's' &&
            !(e.target as HTMLElement).closest('dialog') &&
            !document.querySelector('dialog[open]')
          ) {
            e.preventDefault();
            if (!e.repeat) {
              saveTrigger.current.focus();
              requestAnimationFrame(() => saveTrigger.current?.click());
            }
          }
        }}
      >
        <header className={styles.workspaceHeader}>
          <div className={styles.brandCell} role="img" aria-label="Workplot">
            <WorkplotMark />
            <span className={styles.brandName} aria-hidden="true">
              Workplot
            </span>
          </div>
          <div
            className={styles.header}
            data-editor={surface === 'design' && !waitingForDesign}
            data-runs={
              surface === 'monitor' ||
              surface === 'detail' ||
              surface === 'compare'
            }
          >
            <IconButton
              label={compactNav ? 'Expand sidebar' : 'Collapse sidebar'}
              icon={PanelLeft}
              className={styles.sidebarToggle}
              aria-expanded={!compactNav}
              aria-controls="workspace-navigation"
              onClick={() => setCompactNav(!compactNav)}
            />
            {surface === 'design' && !waitingForDesign && (
              <IconButton
                icon={ArrowLeft}
                label="Back to Flows"
                disabled={busy}
                onClick={() => {
                  if (dirty) setLeaveTo(flowsUrl);
                  else location.hash = flowsUrl;
                }}
              />
            )}
            {(surface === 'detail' || surface === 'compare') && (
              <a
                className={styles.runBack}
                href={inbox ? '#/inbox' : '#/runs'}
                aria-label={inbox ? 'Back to Inbox' : 'Back to Runs'}
                title={inbox ? 'Back to Inbox' : 'Back to Runs'}
              >
                <ArrowLeft size={18} aria-hidden="true" />
              </a>
            )}
            <div className={styles.identity}>
              {((surface === 'design' && !waitingForDesign) ||
                surface === 'detail') && (
                <span className={styles.contextLabel} aria-hidden="true">
                  {menuName} <span>›</span>
                </span>
              )}
              <h1
                className={
                  surface === 'monitor' || surface === 'library'
                    ? styles.srOnly
                    : undefined
                }
                tabIndex={-1}
                ref={titleRef}
                aria-label={surface === 'detail' ? runTitle : undefined}
              >
                {surface === 'design' ? (
                  waitingForDesign ? (
                    'Editor'
                  ) : (
                    draft.name || '새 작업 흐름'
                  )
                ) : surface === 'chat' ? (
                  'New Flow'
                ) : surface === 'library' ? (
                  'Flows'
                ) : surface === 'settings' ? (
                  'Settings'
                ) : surface === 'inbox' ? (
                  'Inbox'
                ) : surface === 'monitor' ? (
                  'Runs'
                ) : surface === 'compare' ? (
                  '문서 비교'
                ) : surface === 'master' ? (
                  '마스터 실행'
                ) : run ? (
                  <button
                    type="button"
                    className={styles.workflowSwitch}
                    aria-haspopup="dialog"
                    aria-expanded={lookup === 'workflow'}
                    aria-label={'Switch flow · ' + runTitle}
                    title="Switch flow"
                    onClick={() => setLookup('workflow')}
                  >
                    <span>{runTitle}</span>
                    <ChevronDown size={16} aria-hidden="true" />
                  </button>
                ) : (
                  runTitle
                )}
              </h1>
            </div>
            {surface === 'library' && (
              <a
                className={styles.libraryTrash}
                href="#/library?folder=trash"
                aria-label="Open Trash"
                title="Open Trash"
              >
                <Trash2 size={18} aria-hidden="true" />
              </a>
            )}
            {surface === 'design' && !waitingForDesign && (
              <>
                <div className={styles.headerSave}>
                  {(!saved || dirty) && saveStatus}
                  {saveButton}
                  <span
                    className={styles.startControl}
                    tabIndex={startHint ? 0 : undefined}
                    role={startHint ? 'group' : undefined}
                    aria-label={
                      startHint ? 'Why this run is unavailable' : undefined
                    }
                    aria-describedby={startHint ? 'run-start-hint' : undefined}
                  >
                    <ActionButton
                      emphasis={startHint ? 'secondary' : 'primary'}
                      type="button"
                      aria-label={
                        starting
                          ? 'Starting…'
                          : saved
                            ? 'Run saved version'
                            : 'Run task · connecting'
                      }
                      onClick={() => start()}
                      disabled={!!startHint}
                      aria-describedby={
                        startHint ? 'run-start-hint' : undefined
                      }
                    >
                      <Play size={15} aria-hidden="true" />{' '}
                      {starting ? 'Starting…' : 'Run'}
                    </ActionButton>
                    {startHint && (
                      <span
                        role="tooltip"
                        id="run-start-hint"
                        className={styles.startHint}
                      >
                        {startHint}
                      </span>
                    )}
                  </span>
                </div>
                {impactMessage && (
                  <small
                    role="status"
                    className={styles.versionImpact}
                    title={impactMessage}
                  >
                    <span aria-hidden="true">
                      {dirty ? '저장 시 · ' : ''}새 실행 v{impactVersion}
                    </span>
                    <span className={styles.versionImpactDetail}>
                      {impactMessage}
                    </span>
                  </small>
                )}
                <div className={styles.headerActions} data-compact-tools>
                  <div className={styles.recoveryNotice}>
                    {dirty && restored && <span>이 탭의 편집 내용 복원됨</span>}
                    {olderDraft &&
                      olderDraft.id === saved?.id &&
                      olderDraft.version < saved.version && (
                        <button
                          type="button"
                          onClick={() => {
                            const url = URL.createObjectURL(
                              new Blob(
                                [JSON.stringify(olderDraft.draft, null, 2)],
                                { type: 'application/json' },
                              ),
                            );
                            const link = document.createElement('a');
                            link.href = url;
                            link.download =
                              'workplot-v' + olderDraft.version + '-draft.json';
                            link.click();
                            setTimeout(() => URL.revokeObjectURL(url), 1000);
                          }}
                        >
                          Download unsaved v{olderDraft.version} draft
                        </button>
                      )}
                    {storageFailed && (
                      <span role="alert">
                        {' '}
                        · 임시 보관 실패. 떠나기 전에 흐름을 저장하세요.
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className={styles.workflowListTool}
                    aria-label="Flow list"
                    title="Flow list"
                    aria-expanded={library}
                    onClick={() => setLibrary(!library)}
                  >
                    <ListTree size={16} aria-hidden="true" />
                    <span className={styles.editorToolLabel}>Flow list</span>
                  </button>
                  <div className={styles.buttons} data-compact-tools>
                    <div className={styles.runOptions}>
                      <details
                        onKeyDown={(event) => {
                          if (
                            event.key === 'Escape' &&
                            event.currentTarget.open
                          ) {
                            event.stopPropagation();
                            event.currentTarget.open = false;
                            event.currentTarget
                              .querySelector('summary')
                              ?.focus();
                          }
                        }}
                      >
                        <summary>
                          <Settings2 size={16} aria-hidden="true" /> Run
                          settings
                        </summary>
                        <div>
                          {saved && codexCount > 0 && (
                            <button
                              type="button"
                              disabled={!!startDisabledReason(true)}
                              title={startDisabledReason(true) || undefined}
                              onClick={() => prepareGit(saved)}
                            >
                              Worktree run
                            </button>
                          )}
                          {codexCount > 0 ? (
                            <>
                              <p className={styles.guide}>
                                Codex {codexCount}개 중{' '}
                                {codexCount - overrides.length}개 단계에 적용 ·
                                자동은 도구 기본값
                                {overrides.length > 0 && (
                                  <>
                                    <br />
                                    별도 설정 ·{' '}
                                    {overrides.map((s) => s.title).join(', ')}
                                  </>
                                )}
                              </p>
                              <button
                                type="button"
                                aria-expanded={modelOptionsOpen}
                                aria-controls={modelOptionsId}
                                onClick={() => {
                                  setModelOptionsOpen(!modelOptionsOpen);
                                  if (!modelOptionsOpen) {
                                    requestAnimationFrame(() =>
                                      modelOptions.current
                                        ?.querySelector('select')
                                        ?.focus(),
                                    );
                                  }
                                }}
                              >
                                GPT settings
                              </button>
                              <div
                                id={modelOptionsId}
                                ref={modelOptions}
                                className={styles.modelOptions}
                                hidden={!modelOptionsOpen}
                              >
                                {modelFields}
                              </div>
                            </>
                          ) : (
                            <p className={styles.guide}>
                              담당 도구는 각 Step에서 선택합니다. Codex 단계가
                              있을 때만 GPT 설정을 사용합니다.
                            </p>
                          )}
                          {saved && slotInfo}
                        </div>
                      </details>
                    </div>
                    <IconButton
                      icon={Undo2}
                      label="Undo"
                      onClick={undo}
                      disabled={busy || history.length === 0}
                    />
                    <IconButton
                      icon={RotateCcw}
                      label="Discard changes"
                      alignTip="end"
                      onClick={() => {
                        change(baseline);
                        select(
                          baseline.steps.some((s) => s.id === selected)
                            ? selected
                            : (orderedSteps(baseline)[0]?.id ?? ''),
                        );
                        setSelectedWire('');
                      }}
                      disabled={busy || !dirty}
                    />
                  </div>
                </div>
              </>
            )}
            {surface === 'compare' && reuseRunVersion}
            {surface === 'detail' && (
              <>
                <span
                  className={styles.version}
                  data-form-run={Boolean(worksheet || hasForm)}
                >
                  실행 {runId?.slice(0, 8)}
                </span>
                {run && (
                  <div
                    className={styles.runPanels}
                    role="group"
                    aria-label="Run panels"
                  >
                    <IconButton
                      icon={ListFilter}
                      label="Jump to…"
                      aria-haspopup="dialog"
                      alignTip="end"
                      onClick={() => setLookup('jump')}
                    />
                    {run.results.length > 0 &&
                      !showDocumentBrowser &&
                      (separateBrowser || !showRunDetails) && (
                        <IconButton
                          icon={Search}
                          label="Search documents"
                          aria-haspopup="dialog"
                          alignTip="end"
                          onClick={() => setLookup('documents')}
                        />
                      )}
                    {hasDocumentBrowser && (
                      <IconButton
                        icon={PanelLeft}
                        label="Documents"
                        alignTip="end"
                        className={styles.panelToggle}
                        aria-controls="run-document-browser"
                        aria-expanded={showDocumentBrowser}
                        onClick={() => {
                          setHiddenDocumentsRun(
                            showDocumentBrowser ? run.summary.id : '',
                          );
                          if (
                            !showDocumentBrowser &&
                            window.matchMedia('(max-width: 800px)').matches
                          ) {
                            requestAnimationFrame(() =>
                              documentBrowser.current?.scrollIntoView({
                                block: 'start',
                              }),
                            );
                          }
                        }}
                      />
                    )}
                    <IconButton
                      icon={PanelRight}
                      label="Run details"
                      alignTip="end"
                      touchLabel="Details"
                      className={styles.panelToggle}
                      aria-controls="run-inspector"
                      aria-expanded={showRunDetails}
                      onClick={() => {
                        if (compactPanels)
                          setDetailsRun(showRunDetails ? '' : run.summary.id);
                        else
                          setHiddenDetailsRun(
                            showRunDetails ? run.summary.id : '',
                          );
                      }}
                    />
                  </div>
                )}
                {run && lookup === 'workflow' && (
                  <RunWorkflowSwitch
                    current={run.summary.workflowId}
                    rows={rows}
                    close={() => setLookup(undefined)}
                  />
                )}
                {run && lookup === 'jump' && (
                  <RunJump
                    key={run.summary.id}
                    run={run}
                    steps={executionSteps}
                    close={() => setLookup(undefined)}
                  />
                )}
                {run && lookup === 'documents' && (
                  <RunDocumentSearch
                    key={run.summary.id}
                    run={run}
                    close={() => setLookup(undefined)}
                    open={(file, query) => {
                      setLookup(undefined);
                      showFile(file, true, undefined, { query: query ?? '' });
                    }}
                  />
                )}
                <div className={styles.buttons}>
                  {(!taskFocus || !run?.gate) && stopRunButton}
                </div>
              </>
            )}
            <WorkspaceSearch entries={list} editor={designUrl(saved?.id)} />
          </div>
        </header>
        <WorkspaceNavigation
          page={menuName}
          entries={list}
          editor={designUrl(saved?.id)}
          pending={inbox ? undefined : pending?.length}
          compact={compactNav}
          dirty={dirty}
        />
        <div className={styles.workspaceContent}>
          {surface === 'settings' && settings}
          {waitingForDesign && (
            <section aria-label="플로우 열기">
              {routeProblem ? (
                <>
                  <p role="alert">{routeProblem}</p>
                  <button onClick={() => retryRoute((n) => n + 1)}>
                    Retry
                  </button>{' '}
                  <a href="#/library">Flows</a>
                </>
              ) : (
                <p>플로우를 여는 중…</p>
              )}
            </section>
          )}
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          {surface === 'design' && saved && skillRegistrationOpen && (
            <SkillRegistrationDialog
              flow={saved}
              close={() => setSkillRegistrationOpen(false)}
            />
          )}
          {surface === 'design' &&
            !waitingForDesign &&
            (skillSetup || editorSetup.length > 0) && (
              <section className={styles.editorSetup} aria-label="Editor setup">
                <div>
                  {skillSetup && saved && !dirty ? (
                    <ActionButton
                      aria-haspopup="dialog"
                      disabled={!connected || busy}
                      onClick={() => setSkillRegistrationOpen(true)}
                    >
                      Register as Codex skill
                    </ActionButton>
                  ) : (
                    <>
                      <strong>
                        {skillSetup ? 'Flow draft' : 'Editor setup'}
                      </strong>
                      {skillSetup && (
                        <p>
                          이 방식을 저장하면 Codex 스킬로 등록할 수 있습니다.
                        </p>
                      )}
                    </>
                  )}
                  {editorSetup.length > 0 && (
                    <ul>
                      {editorSetup.map((item, index) => (
                        <li key={index}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <IconButton
                  icon={X}
                  label="Dismiss setup"
                  onClick={() => {
                    setEditorSetup([]);
                    if (skillSetup) {
                      window.history.replaceState(
                        window.history.state,
                        '',
                        designUrl(saved?.id),
                      );
                      setSkillSetup(false);
                    }
                  }}
                />
              </section>
            )}
          {surface === 'chat' && (
            <NewFlowChat
              entries={list}
              rows={runListReady ? rows : null}
              reuse={(v, fromFolder) =>
                prepareMaterial(v, undefined, undefined, undefined, fromFolder)
              }
              available={connected && codexAvailable}
              dirty={dirty}
              findFlow={() => setProposalMode('guided')}
              apply={(next, setup) => {
                reset(blank, null);
                setDraft(next);
                setEditorSetup(setup);
                select(orderedSteps(next)[0]!.id);
                location.hash = designUrl() + skillSetupQuery;
              }}
            />
          )}
          {proposalMode && (
            <WorkflowProposal
              reuse={
                proposalMode === 'guided'
                  ? async (match, signal, goal) => {
                      const version = await localJson(
                        workflowVersionSchema,
                        '/workflows/' + match.id + '/versions/' + match.version,
                        'GET',
                        undefined,
                        signal,
                      );
                      if (signal.aborted) return;
                      setError('');
                      setProposalMode(null);
                      prepareMaterial(version, undefined, undefined, goal);
                    }
                  : undefined
              }
              guidedSave={
                proposalMode === 'guided'
                  ? async (definition) => {
                      const record = await localJson(
                        workflowVersionSchema,
                        '/workflows',
                        'POST',
                        definition,
                      );
                      reset(record.definition, record);
                      setProposalMode(null);
                      location.hash = designUrl(record.id);
                      void updateList().catch((e) => setError(message(e)));
                    }
                  : undefined
              }
              close={() => setProposalMode(null)}
              propose={async (request, signal, clarifications, previous) =>
                (
                  await localRequest(
                    '/workflow-proposals',
                    'POST',
                    {
                      request,
                      ...(previous
                        ? { definition: previous }
                        : {
                            mode: 'create',
                            ...(proposalMode === 'guided' && {
                              reviewBeforeRevision: true,
                            }),
                          }),
                      ...(clarifications.length && { clarifications }),
                    },
                    signal,
                  )
                ).json()
              }
              apply={(next) => {
                if (proposalMode === 'create') {
                  reset(blank, null);
                  location.hash = designUrl();
                  setDraft(next);
                  select(orderedSteps(next)[0]!.id);
                  setError('');
                } else change({ ...next, projectFolder: draft.projectFolder });
                setProposalMode(null);
              }}
            />
          )}
          {surface === 'design' && connectingProject && (
            <GitRun
              configuring
              project={draft.projectFolder}
              folder=""
              request=""
              flow={draft.name}
              busy={busy}
              error={error}
              onClose={() => setConnectingProject(false)}
              onStart={(target) =>
                void perform(async () => {
                  change({
                    ...draft,
                    projectFolder: await projectFolder(target),
                  });
                  setConnectingProject(false);
                })
              }
            />
          )}
          {gitPrep && (
            <GitRun
              flow={
                gitPrep.version.definition.name +
                ' · v' +
                gitPrep.version.version
              }
              project={gitPrep.version.definition.projectFolder}
              folder={gitPrep.files?.workspace ?? ''}
              request={gitPrep.request ?? ''}
              error={error}
              busy={busy}
              onClose={() => setGitPrep(null)}
              onStart={(gitTarget, request) => {
                const files = {
                  ...gitPrep.files,
                  references: gitPrep.files?.references ?? [],
                  workspace: gitTarget.path,
                  gitTarget,
                };
                if (
                  (!gitPrep.material &&
                    !gitPrep.version.definition.input?.trim()) ||
                  (files.handoff &&
                    missingInputFields(
                      requiredInputFields(gitPrep.version.definition),
                      gitPrep.material?.source ?? '',
                    ).length > 0)
                ) {
                  prepareMaterial(gitPrep.version, request || undefined, files);
                  setGitPrep(null);
                } else
                  start(
                    gitPrep.version,
                    gitPrep.material,
                    request || undefined,
                    files,
                  );
              }}
            />
          )}
          {materialVersion && !gitPrep && (
            <MaterialDialog
              isolated={folderInput}
              goal={materialGoal}
              taskRequest={materialRequest}
              changeRequest={setMaterialRequest}
              key={materialVersion.id + ':' + materialVersion.version}
              version={materialVersion}
              start={(v, m) => start(v, m, materialRequest, materialFiles)}
              busy={busy}
              close={() => {
                setMaterialVersion(null);
                setError('');
              }}
              error={error}
            />
          )}
          {surface === 'library' && (
            <WorkflowLibrary
              onEntries={setEntries}
              modelControl={modelControl}
              rows={rows}
              blockingRuns={connected && !dashboardError ? activeRows : []}
              starting={starting}
              develop={prepareGit}
              slotInfo={slotInfo}
              developmentBusy={busy || !runListReady || !codexAvailable}
              startSaved={(v, request, files, material) =>
                start(v, material, request, files)
              }
              prepare={(v, request, files) => {
                setError('');
                prepareMaterial(v, request, files);
              }}
              edit={openWorkflow}
              editSettings={(id) => openWorkflow(id, undefined, true)}
              canEdit={!dirty && !busy && connected}
              busy={busy || !connected || rows === null}
            />
          )}
          {surface === 'compare' && runId && (
            <DocumentComparison key={runId} runId={runId} name={runTitle} />
          )}
          {surface === 'master' && masterId && (
            <MasterRun key={masterId} id={masterId} rows={rows} />
          )}
          {surface === 'monitor' && (
            <>
              <section
                className={styles.monitor + ' ' + listStyles.listPage}
                aria-label="실행 현황"
              >
                <div className={listStyles.top}>
                  <h2 className={listStyles.title} aria-hidden="true">
                    Runs
                  </h2>
                  <ProjectFilter
                    names={latestRows?.map((row) => row.projectName) ?? []}
                    value={runProject}
                    select={(name) => {
                      setRunProject(name);
                      setPage(1);
                    }}
                  />
                  <label className={listStyles.search}>
                    <Search size={16} aria-hidden="true" />
                    <input
                      type="search"
                      placeholder="Search runs"
                      aria-label="Search runs"
                      value={runQuery}
                      onChange={(e) => {
                        setRunQuery(e.target.value);
                        setPage(1);
                      }}
                    />
                  </label>
                </div>
                {dirty && (
                  <p>
                    편집 중인 흐름을 저장하거나 변경을 취소하면 새 목표를 시작할
                    수 있습니다.
                  </p>
                )}
                <section
                  id="run-list"
                  className={styles.runList}
                  aria-label="Run list"
                >
                  <div
                    ref={runList}
                    className={styles.runListHeader}
                    tabIndex={-1}
                  >
                    <div className={listStyles.tabs}>
                      {(
                        [
                          ['all', 'All runs'],
                          ['running', 'Running'],
                          ['waiting', 'Awaiting input'],
                          ['failed', 'Failed'],
                          ['stopped', 'Stopped'],
                          ['completed', 'Completed'],
                          ...(groupedRows.other?.length || filter === 'other'
                            ? [['other', 'Other'] as const]
                            : []),
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          title="이전 회차는 최근 실행 아래에 묶어 표시합니다."
                          aria-pressed={filter === id}
                          aria-controls="run-list-results"
                          onClick={() => {
                            setFilter(id);
                            setPage(1);
                          }}
                        >
                          <span>{label}</span>
                          <strong>
                            {connected && !dashboardError
                              ? (groupedRows[id]?.length ?? '—')
                              : '—'}
                          </strong>
                        </button>
                      ))}
                    </div>
                    {connected &&
                      !dashboardError &&
                      (visibleRows?.length ?? 0) > runPageSizes[0] && (
                        <nav
                          className={styles.pagination}
                          aria-label="실행 목록 페이지"
                        >
                          <select
                            aria-label="페이지당 실행 개수"
                            value={pageSize}
                            onChange={(event) => {
                              const size = Number(event.target.value);
                              setPageSize(size);
                              setPage(1);
                              try {
                                localStorage.setItem(
                                  'workplot.runList.pageSize',
                                  String(size),
                                );
                              } catch {}
                            }}
                          >
                            {runPageSizes.map((size) => (
                              <option key={size} value={size}>
                                {size}개씩 보기
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            aria-label="Previous page"
                            disabled={currentPage === 1}
                            onClick={() => setPage(currentPage - 1)}
                          >
                            <ArrowLeft size={15} aria-hidden="true" />
                          </button>
                          <span aria-live="polite">
                            {currentPage} / {pageCount} 페이지
                          </span>
                          <button
                            type="button"
                            aria-label="Next page"
                            disabled={currentPage === pageCount}
                            onClick={() => setPage(currentPage + 1)}
                          >
                            <ArrowRight size={15} aria-hidden="true" />
                          </button>
                        </nav>
                      )}
                  </div>
                  <div id="run-list-results">
                    {!connected || dashboardError || rows === null ? (
                      <p>
                        {dashboardError ||
                          (connected
                            ? '실행 기록을 불러오는 중…'
                            : '로컬 서버 연결을 확인하세요.')}
                      </p>
                    ) : visibleRows?.length ? (
                      <div className={styles.runTable}>
                        <table>
                          <thead>
                            <tr>
                              <th scope="col">Flow</th>
                              <th scope="col" className={styles.runProject}>
                                Project
                              </th>
                              <th scope="col" className={styles.runStatusCell}>
                                Status
                              </th>
                              <th scope="col" className={styles.runProgress}>
                                Progress
                              </th>
                              <th scope="col" className={styles.runStartedAt}>
                                Started
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {pageRows.map((row, i) => {
                              const date = new Date(row.recordedAt);
                              const dayStart =
                                i === 0 ||
                                date.toDateString() !==
                                  new Date(
                                    pageRows[i - 1]!.recordedAt,
                                  ).toDateString();
                              return (
                                <tr key={row.id} data-day-start={dayStart}>
                                  <td>
                                    {dayStart && (
                                      <span className={styles.day}>
                                        {runDay(date)}
                                      </span>
                                    )}
                                    <a
                                      className={styles.runTitleLink}
                                      href={'#/runs/' + row.id}
                                      title={
                                        row.status === 'completed'
                                          ? '결과 열기 · ' + row.name
                                          : row.name
                                      }
                                    >
                                      <FlowIcon
                                        name={row.flowName ?? row.name}
                                      />
                                      <strong>{row.name}</strong>
                                      {row.requestedByAgent && (
                                        <AgentMark
                                          labels={[row.requestedByAgent]}
                                        />
                                      )}
                                      {row.status === 'completed' && (
                                        <FileText
                                          size={14}
                                          aria-hidden="true"
                                        />
                                      )}
                                      <small className={listStyles.version}>
                                        v{row.workflowVersion}
                                      </small>
                                    </a>
                                    {row.status === 'failed' &&
                                      !row.quotaRetryAt && (
                                        <small className={styles.runNote}>
                                          {[
                                            row.failureStep ??
                                              (row.progress &&
                                              row.progress.completed <
                                                row.progress.total
                                                ? row.progress.completed +
                                                  1 +
                                                  '단계'
                                                : null),
                                            row.failureHint ??
                                              '실행 기록에서 원인 확인',
                                          ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                        </small>
                                      )}
                                    {row.previousSessionId &&
                                      row.status === 'completed' &&
                                      row.sessionSummary && (
                                        <small className={styles.runNote}>
                                          {sessionHeadline(row.sessionSummary)}
                                        </small>
                                      )}
                                    {row.previousSessionId && (
                                      <SessionTrail
                                        rows={earlierSessions(row)}
                                        labels={runLabels}
                                      />
                                    )}
                                  </td>
                                  <td className={styles.runProject}>
                                    <ProjectName
                                      name={row.projectName}
                                      branch={row.projectBranch}
                                    />
                                  </td>
                                  <td className={styles.runStatusCell}>
                                    <RunStatus row={row} />
                                  </td>
                                  <td className={styles.runProgress}>
                                    <RunProgress row={row} />
                                  </td>
                                  <td className={styles.runStartedAt}>
                                    <time
                                      dateTime={row.recordedAt}
                                      aria-label={date.toLocaleString('ko-KR')}
                                      title={date.toLocaleString('ko-KR')}
                                    >
                                      {runClock.format(date)}
                                    </time>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p>
                        {runQuery.trim() || runProject ? (
                          '검색 결과가 없습니다.'
                        ) : filter === 'all' ? (
                          <>
                            아직 실행 기록이 없습니다.{' '}
                            <a href="#/new">New Flow</a>
                          </>
                        ) : (
                          '해당 상태의 실행이 없습니다.'
                        )}
                      </p>
                    )}
                    {pageCount > 1 && (
                      <nav
                        aria-label="Run list footer"
                        className={styles.pagination}
                      >
                        <button
                          disabled={currentPage === 1}
                          onClick={() => {
                            setPage(currentPage - 1);
                            runList.current?.focus();
                          }}
                        >
                          Previous
                        </button>
                        <span>
                          {currentPage} / {pageCount}
                        </span>
                        <button
                          disabled={currentPage === pageCount}
                          onClick={() => {
                            setPage(currentPage + 1);
                            runList.current?.focus();
                          }}
                        >
                          Next
                        </button>
                      </nav>
                    )}
                    <MasterLinks rows={pageRows} />
                  </div>
                </section>
                {connected && !codexAvailable && (
                  <div className={`${styles.buttons} ${styles.codexNotice}`}>
                    <p>
                      AI 설계 도우미를 쓰려면 Agent tools에서 Codex 설치 상태를
                      확인하세요.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        (location.hash = '/settings?section=agents')
                      }
                    >
                      Check Codex setup
                    </button>
                  </div>
                )}
              </section>
            </>
          )}
          {surface === 'design' && !waitingForDesign && (
            <>
              {library && (
                <div className={styles.library}>
                  {button(
                    'New flow',
                    () => {
                      reset(blank, null);
                      location.hash = designUrl();
                    },
                    busy || dirty,
                  )}
                  {button(
                    'Create flow from goal',
                    () => setProposalMode('create'),
                    busy || dirty || !connected || !codexAvailable,
                  )}
                  <label>
                    저장한 플로우
                    <select
                      value={choice}
                      onChange={(event) => setChoice(event.target.value)}
                      disabled={busy}
                    >
                      <option value="">선택하세요</option>
                      {list.map((record) => (
                        <option value={record.id} key={record.id}>
                          {record.name} · v{record.version}
                        </option>
                      ))}
                    </select>
                  </label>
                  {button(
                    'Open flow',
                    () => openWorkflow(choice),
                    !choice || dirty || busy,
                  )}
                </div>
              )}
              <section
                className={styles.editor}
                data-panel={properties}
                aria-label="와이어 편집기"
              >
                <div id="workflow-wire-canvas" className={styles.canvas}>
                  <div
                    className={styles.canvasContent}
                    data-grid={editorPreferences.grid}
                  >
                    <div className={styles.canvasTitle}>
                      <div className={styles.addRow}>
                        <button
                          type="button"
                          aria-label="Add"
                          title={insertion + ' · AI 작업'}
                          disabled={busy || !joined || steps.length >= 32}
                          onClick={() => add('task', insertAfter)}
                        >
                          <Plus size={16} aria-hidden="true" />
                          Step
                        </button>
                        <div title={insertion}>
                          <span
                            className={styles.insertHint}
                            aria-hidden="true"
                          >
                            {insertion}
                          </span>
                          <ChevronDown size={15} aria-hidden="true" />
                          <select
                            aria-label="추가할 단계 유형"
                            value=""
                            disabled={busy || !joined || steps.length >= 32}
                            onChange={(e) =>
                              add(
                                e.target.value as Step['kind'] | 'ai-review',
                                insertAfter,
                              )
                            }
                          >
                            <option disabled value="">
                              {insertion}
                            </option>
                            <optgroup label={insertion}>
                              <option value="task">AI 작업 · 결과 작성</option>
                              <option value="ai-review">
                                AI 검토 · 앞선 결과 점검
                              </option>
                              <option value="review">
                                사용자 검토 · 승인까지 대기
                              </option>
                            </optgroup>
                          </select>
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label="My nodes"
                        title="저장한 단계 찾아보기"
                        disabled={busy || !step || !joined}
                        onClick={() => setShelf('browse')}
                      >
                        <FolderOpen size={16} aria-hidden /> My nodes
                      </button>
                      {draft.projectFolder && (
                        <ProjectStructure
                          key={draft.projectFolder.folderKey}
                          folder={draft.projectFolder}
                          navigationBlocked={dirty}
                          openStep={openWorkflow}
                        />
                      )}
                      {chosenWire && (
                        <ActionMenuButton
                          label="Wire menu"
                          expanded={wireMenu?.id === chosenWire.id}
                          change={(position) =>
                            setWireMenu(
                              position ? { id: chosenWire.id, position } : null,
                            )
                          }
                        />
                      )}
                      {wireMenu && edges.some((e) => e.id === wireMenu.id) && (
                        <ActionMenu
                          position={wireMenu.position}
                          close={() => setWireMenu(null)}
                          label="와이어 작업"
                          items={[
                            ...(
                              ['router', 'ai-review', 'task', 'review'] as const
                            ).map((kind) => ({
                              label:
                                'Insert ' +
                                {
                                  router: 'improvement router',
                                  'ai-review': 'AI review',
                                  task: 'task',
                                  review: 'user review',
                                }[kind],
                              disabled: busy || !joined || steps.length >= 32,
                              action: () =>
                                add(
                                  kind,
                                  edges.find((e) => e.id === wireMenu.id)
                                    ?.source,
                                ),
                            })),
                            {
                              label: 'Disconnect',
                              divider: true,
                              disabled: busy,
                              action: () => disconnect(wireMenu.id),
                            },
                          ]}
                        />
                      )}
                      {chosenWire && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => disconnect(chosenWire.id)}
                        >
                          <Scissors size={16} aria-hidden="true" /> Disconnect
                        </button>
                      )}
                      <IconButton
                        className={styles.canvasProperties}
                        icon={PanelRight}
                        alignTip="end"
                        onClick={() => setProperties(!properties)}
                        aria-expanded={properties}
                        label={
                          properties ? 'Hide properties' : 'Show properties'
                        }
                      />
                    </div>
                    {!joined && (
                      <strong>
                        연결되지 않은 흐름 · 모든 단계를 한 줄로 연결하세요.
                      </strong>
                    )}
                    <div
                      className={styles.graph}
                      data-vertical={vertical}
                      ref={graph}
                      aria-label="작업 흐름 노드"
                      onKeyDownCapture={(event) => {
                        const edge = (event.target as Element).closest(
                          '.react-flow__edge',
                        );
                        const id = edge?.getAttribute('data-id');
                        if (
                          id &&
                          ((event.shiftKey && event.key === 'F10') ||
                            event.key === 'ContextMenu')
                        ) {
                          event.preventDefault();
                          setSelectedWire(id);
                          setWireMenu({ id, position: anchorMenu(edge!) });
                          return;
                        }
                        if (
                          id &&
                          (event.key === 'Delete' || event.key === 'Backspace')
                        ) {
                          event.preventDefault();
                          disconnect(id);
                        }
                      }}
                    >
                      <ReactFlow
                        key={canvasSession + ':' + vertical}
                        onInit={(instance) => {
                          flow.current = instance;
                        }}
                        nodes={nodes}
                        edges={edges}
                        onNodesChange={(changes) => {
                          for (const change of changes) {
                            if (
                              change.type !== 'dimensions' ||
                              !change.dimensions
                            )
                              continue;
                            const { id, dimensions } = change;
                            setNodeSizes((sizes) => {
                              const prior = sizes[id];
                              return prior?.width === dimensions.width &&
                                prior.height === dimensions.height
                                ? sizes
                                : { ...sizes, [id]: dimensions };
                            });
                          }
                        }}
                        onEdgeContextMenu={(event, edge) => {
                          event.preventDefault();
                          select(edge.source);
                          setSelectedWire(edge.id);
                          setWireMenu({
                            id: edge.id,
                            position: { x: event.clientX, y: event.clientY },
                          });
                        }}
                        onEdgeClick={(_event, edge) => {
                          select(edge.source);
                          setProperties(true);
                          setFlowSettings(false);
                          setSelectedWire(edge.id);
                        }}
                        autoPanOnConnect={false}
                        reconnectRadius={7}
                        edgesReconnectable={!busy}
                        onReconnect={(edge, connection) =>
                          wire(connection.source, connection.target, edge)
                        }
                        nodesConnectable={!busy}
                        onConnectStart={(_, params) => {
                          if (params.nodeId)
                            setConnecting({
                              id: params.nodeId,
                              source: params.handleType === 'source',
                            });
                        }}
                        onConnectEnd={() => setConnecting(null)}
                        onConnect={({ source, target }) => wire(source, target)}
                        nodesFocusable={false}
                        deleteKeyCode={null}
                        defaultViewport={openingViewport}
                        onMoveEnd={(_event, next) => {
                          if (canvasId) rememberCanvas(canvasId, next);
                        }}
                        fitView={!openingViewport}
                        fitViewOptions={fitCanvas}
                        minZoom={0.2}
                        onNodeClick={(_event, node) => inspect(node.id)}
                        onPaneClick={() => {
                          setSelectedWire('');
                          setProperties(true);
                          setFlowSettings(true);
                        }}
                        onNodeDragStart={(event, node) => {
                          mouseNodeDrag.current = event instanceof MouseEvent;
                          select(node.id);
                          setFlowSettings(false);
                          setSelectedWire('');
                        }}
                        onNodeDrag={(_event, node) =>
                          setDragging({ id: node.id, position: node.position })
                        }
                        onNodeDragStop={(_event, node) => {
                          mouseNodeDrag.current = false;
                          setDragging(null);
                          const item = steps.find(({ id }) => id === node.id);
                          if (!item) return;
                          const origin = canvasPosition(item, vertical);
                          const dx = node.position.x - origin.x;
                          const dy = node.position.y - origin.y;
                          if (dx || dy)
                            replaceStep({
                              ...item,
                              position: vertical
                                ? {
                                    x: item.position.x + dy * wireScale,
                                    y: item.position.y + dx / wireScale,
                                  }
                                : node.position,
                            });
                        }}
                        nodesDraggable={!busy}
                      >
                        {overview && steps.length > 1 && (
                          <MiniMap
                            position="top-right"
                            style={{
                              width: 148,
                              height: 92,
                              top: 64,
                              background: 'var(--surface)',
                            }}
                            pannable
                            zoomable
                            nodeColor={(node) =>
                              node.id === selected
                                ? 'var(--focus)'
                                : 'var(--muted)'
                            }
                            maskColor="rgba(120,120,120,.2)"
                            onNodeClick={(_, node) => {
                              inspect(node.id);
                              reveal.current = node.id;
                            }}
                          />
                        )}
                        {editorPreferences.grid && (
                          <Background color="var(--field-border)" gap={20} />
                        )}
                        <Controls
                          fitViewOptions={fitCanvas}
                          showInteractive={false}
                          orientation="horizontal"
                        >
                          <ZoomPercent />
                          {steps.length > 1 && (
                            <IconButton
                              icon={MapIcon}
                              label="Overview"
                              aria-pressed={overview}
                              onClick={() => setOverview(!overview)}
                            />
                          )}
                          <IconButton
                            className={styles.direction}
                            alignTip="end"
                            label={
                              vertical ? 'Horizontal layout' : 'Vertical layout'
                            }
                            icon={vertical ? MoveHorizontal : MoveVertical}
                            onClick={() => {
                              try {
                                localStorage.setItem(
                                  'workplot.editor.direction',
                                  vertical ? 'horizontal' : 'vertical',
                                );
                              } catch {}
                              setNodeSizes({});
                              setVertical(!vertical);
                              requestAnimationFrame(() =>
                                graph.current
                                  ?.querySelector<HTMLButtonElement>(
                                    '.' + styles.direction,
                                  )
                                  ?.focus({ preventScroll: true }),
                              );
                            }}
                          />
                        </Controls>
                      </ReactFlow>
                    </div>
                    <div className={styles.mobileSteps} aria-label="작업 순서">
                      {paths.map((path) => (
                        <div className={styles.mobilePath} key={path[0]!.id}>
                          {!joined && (
                            <small>
                              {path.length === 1 ? '연결 없음' : '연결된 단계'}
                            </small>
                          )}
                          {path.map((item, i) => (
                            <div
                              key={item.id}
                              className={styles.mobileNode}
                              ref={
                                item.id === selected ? mobileSelection : null
                              }
                            >
                              <button
                                aria-pressed={
                                  !flowSettings && item.id === step?.id
                                }
                                onClick={() => {
                                  inspect(item.id);
                                  stepPanel.current?.scrollTo({ top: 0 });
                                }}
                              >
                                <StepIcon item={item} first={i === 0} />
                                <span>
                                  {i + 1}. {item.title || 'Untitled'}
                                  {item.kind === 'task' && (
                                    <small className={styles.srOnly}>
                                      Role ·{' '}
                                      {instructionPreview(item.instructions)}
                                    </small>
                                  )}
                                  {item.kind === 'review' && (
                                    <small style={{ display: 'block' }}>
                                      {item.startNextSession
                                        ? '↩ 승인 → 1단계 · 종료 → 끝'
                                        : '사용자 승인 대기'}
                                    </small>
                                  )}
                                </span>
                              </button>
                              {item.kind === 'task' && documentButton(item)}
                              {i < path.length - 1 && (
                                <div
                                  className={styles.pathArrow}
                                  aria-label={
                                    item.title + ' → ' + path[i + 1]!.title
                                  }
                                >
                                  <span>↓</span>{' '}
                                  {item.kind === 'review' && '승인 후'}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>{' '}
                  </div>
                  <div className={styles.canvasActions}>
                    <Dialog.Root>
                      <Dialog.Trigger asChild>
                        <ActionButton>
                          <AlignLeft size={16} aria-hidden="true" /> Brief
                        </ActionButton>
                      </Dialog.Trigger>
                      <WorkspaceDialogSurface
                        title="Flow brief"
                        compact
                        description="플로우 전체의 목표와 완료 기준입니다. 단계별 작업은 Prompt에서 작성합니다."
                      >
                        <div className={styles.planBody}>
                          <label>
                            업무 목표
                            <textarea
                              placeholder="예시  매주 회의록을 실행 계획으로 바꾼다."
                              value={draft.goal ?? ''}
                              rows={2}
                              maxLength={1000}
                              disabled={busy}
                              onChange={(event) =>
                                change({ ...draft, goal: event.target.value })
                              }
                            />
                          </label>
                          <label>
                            완료 기준
                            <textarea
                              placeholder="예시  모든 할 일에 담당자와 기한이 있거나 미정으로 표시된다."
                              value={draft.doneWhen ?? ''}
                              rows={2}
                              maxLength={2000}
                              disabled={busy}
                              onChange={(event) =>
                                change({
                                  ...draft,
                                  doneWhen: event.target.value,
                                })
                              }
                            />
                          </label>
                          {!joined ? (
                            <p>
                              단계를 모두 연결하면 실행 순서와 문서 전달 경로가
                              표시됩니다.
                            </p>
                          ) : (
                            <ol aria-label="단계별 결과 전달">
                              {plan.steps.map((item) => (
                                <li key={item.id}>
                                  <strong>{item.title || 'Untitled'}</strong>
                                  <p>
                                    {item.kind === 'task'
                                      ? '입력: 원본 자료'
                                      : '검토: 사용자 승인'}
                                    {item.inputs.length > 0 &&
                                      ' · ' +
                                        item.inputs.map(titleFor).join(', ')}
                                    {item.output && ' → ' + item.output}
                                  </p>
                                </li>
                              ))}
                            </ol>
                          )}
                        </div>
                      </WorkspaceDialogSurface>
                    </Dialog.Root>
                    <FlowChangeChat
                      key={editSession}
                      open={openChat === 'flow'}
                      setOpen={(open) => setOpenChat(open ? 'flow' : '')}
                      base={draft}
                      chatDisabled={busy || !connected || !codexAvailable}
                      selectedStep={
                        !flowSettings &&
                        !chosenWire &&
                        step?.kind === 'task' &&
                        !step.workflowRef
                          ? {
                              title: step.title,
                              openChat: () => askEditor(step),
                            }
                          : undefined
                      }
                      disabled={
                        busy ||
                        !connected ||
                        !codexAvailable ||
                        !workflowDefinitionSchema.safeParse(draft).success
                      }
                      apply={change}
                    />
                  </div>
                </div>
                {properties && (
                  <RunDivider panel="editor" key={panelWidthRevision} />
                )}
                {properties && (
                  <aside
                    ref={stepPanel}
                    className={`${styles.inspector} ${styles.editorInspector}`}
                    aria-label="Editor properties"
                    data-prompt-size={editorPreferences.prompt}
                  >
                    <div className={styles.switches}>
                      <button
                        aria-label="Step properties"
                        aria-pressed={!flowSettings}
                        onClick={() => setFlowSettings(false)}
                      >
                        Step
                      </button>
                      <button
                        aria-label="Flow settings"
                        aria-pressed={flowSettings}
                        onClick={() => setFlowSettings(true)}
                      >
                        Flow
                      </button>
                    </div>{' '}
                    <fieldset className={styles.settings} disabled={busy}>
                      <legend
                        className={
                          flowSettings ? styles.scopeHeading : styles.srOnly
                        }
                      >
                        {flowSettings ? '플로우 정보' : 'Step properties'}
                      </legend>
                      {flowSettings && (
                        <>
                          <label>
                            플로우 이름
                            <input
                              value={draft.name}
                              maxLength={100}
                              onChange={(event) =>
                                change({ ...draft, name: event.target.value })
                              }
                            />
                          </label>
                          <section className={styles.flowGroup}>
                            <strong>실행 자료</strong>
                            <label>
                              새 실행 필수 항목 (쉼표로 구분)
                              <input
                                key={JSON.stringify(requiredInputFields(draft))}
                                defaultValue={requiredInputFields(draft).join(
                                  ', ',
                                )}
                                placeholder="예시  대상, 기한  ·  비우면 필수 항목 없음"
                                onBlur={(e) => {
                                  const fields = [
                                    ...new Set(
                                      e.target.value
                                        .split(',')
                                        .map((f) => f.trim())
                                        .filter(Boolean),
                                    ),
                                  ];
                                  if (
                                    JSON.stringify(fields) !==
                                    JSON.stringify(requiredInputFields(draft))
                                  )
                                    change({ ...draft, inputFields: fields });
                                }}
                              />
                            </label>
                            <label>
                              입력 자료
                              <textarea
                                placeholder="매번 사용할 기본 자료를 적거나 실행할 때 입력하세요."
                                value={draft.input ?? ''}
                                maxLength={8000}
                                rows={3}
                                onChange={(event) =>
                                  change({
                                    ...draft,
                                    input: event.target.value,
                                  })
                                }
                              />
                            </label>
                          </section>
                          <section
                            className={styles.flowGroup}
                            aria-label="프로젝트 폴더"
                          >
                            <strong>프로젝트 폴더</strong>
                            <p>
                              {draft.projectFolder
                                ? draft.projectFolder.service +
                                  ' · ' +
                                  draft.projectFolder.folder +
                                  ' · 연결 당시 ' +
                                  draft.projectFolder.branch
                                : '파일 작업에 사용할 Git 폴더입니다. 문서만 만들 때는 비워 두세요.'}
                            </p>
                            <button
                              type="button"
                              onClick={() => setConnectingProject(true)}
                            >
                              {draft.projectFolder
                                ? 'Change folder'
                                : 'Connect folder'}
                            </button>
                            {draft.projectFolder && (
                              <button
                                type="button"
                                onClick={() =>
                                  change({ ...draft, projectFolder: undefined })
                                }
                              >
                                Disconnect
                              </button>
                            )}
                          </section>
                          <section
                            className={styles.flowGroup}
                            aria-label="세션 반복"
                          >
                            <strong>세션 반복</strong>
                            <p>
                              {sessionGate
                                ? '마지막 인계 문서를 승인하면 같은 버전의 첫 단계부터 다음 회차가 시작됩니다.'
                                : '현재는 마지막 단계에서 실행이 끝납니다.'}
                            </p>
                            {sessionGate ? (
                              <button
                                type="button"
                                onClick={() => {
                                  reveal.current = sessionGate.id;
                                  inspect(sessionGate.id);
                                }}
                              >
                                View loop step
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={!joined || steps.length > 30}
                                onClick={addSessionLoop}
                              >
                                Add handoff and loop approval
                              </button>
                            )}
                            {!sessionGate && (!joined || steps.length > 30) && (
                              <p>
                                {!joined
                                  ? '먼저 모든 단계를 하나의 흐름으로 연결하세요.'
                                  : '인계와 승인을 추가하려면 두 단계의 여유가 필요합니다.'}
                              </p>
                            )}
                          </section>
                          <section className={styles.flowGroup}>
                            <strong>목록 분류</strong>
                            <p className={styles.guide}>
                              Project와 Tags는 목록을 정리하는 분류입니다. 파일
                              접근 권한에 영향을 주지 않습니다.
                            </p>
                            <WorkflowClassification
                              key={saved?.id ?? canvasSession}
                              project={draft.project}
                              tags={draft.tags}
                              update={(fields) =>
                                change({ ...draft, ...fields })
                              }
                            />
                          </section>
                          {saved && !skillSetup && (
                            <ActionButton
                              aria-haspopup="dialog"
                              disabled={!connected || dirty || busy}
                              onClick={() => setSkillRegistrationOpen(true)}
                            >
                              Codex skill
                            </ActionButton>
                          )}
                        </>
                      )}
                      {step && !flowSettings && (
                        <StepPicker
                          key={'picker:' + step.id}
                          value={step.id}
                          title={step.title}
                          icon={<StepIcon item={step} first={index === 0} />}
                          kind={stepType(step)}
                          select={(id) => {
                            reveal.current = id;
                            inspect(id);
                          }}
                          rename={(title) => replaceStep({ ...step, title })}
                          save={() => setShelf('save')}
                          canSave={joined}
                          disabled={busy}
                          options={steps.map((item, i) => (
                            <option value={item.id} key={item.id}>
                              {joined ? i + 1 + '. ' : ''}
                              {item.title || 'Untitled'}
                            </option>
                          ))}
                        />
                      )}
                      {step && !flowSettings && (
                        <StepProperties
                          key={step.id + ':' + promptTarget}
                          hasPrompt={step.kind === 'task' && !step.workflowRef}
                          roleContent={
                            <>
                              {step.kind === 'task' && !step.workflowRef && (
                                <>
                                  {!saved && steps.length === 1 && (
                                    <p className={styles.guide} role="status">
                                      {step.instructions.trim()
                                        ? '단계를 확인한 뒤 Save → Run'
                                        : '원하는 결과 작성 → 단계 확인 → Save → Run'}
                                      {step.instructions === '' && (
                                        <button
                                          type="button"
                                          className={styles.exampleAction}
                                          title="Tips · 회의 메모 정리 지침 불러오기"
                                          onClick={() => {
                                            replaceStep({
                                              ...step,
                                              instructions: meetingPrompt,
                                            });
                                            setPromptTarget((n) => n + 1);
                                          }}
                                        >
                                          Try example
                                        </button>
                                      )}
                                    </p>
                                  )}
                                  <NodeInstructions
                                    draftKey={
                                      (saved?.id ?? 'new') + ':' + step.id
                                    }
                                    key={canvasSession + ':' + step.id}
                                    title={step.title}
                                    context={JSON.stringify({
                                      workflow: draft.name,
                                      goal: draft.goal,
                                      doneWhen: draft.doneWhen,
                                      inputs: step.inputFrom?.map(titleFor),
                                      connections: draft.links
                                        .filter(
                                          ({ from, to }) =>
                                            from === step.id || to === step.id,
                                        )
                                        .map(({ from, to }) => [
                                          titleFor(from),
                                          titleFor(to),
                                        ]),
                                      nextRole: steps.find(
                                        (item) =>
                                          item.id ===
                                          draft.links.find(
                                            (link) => link.from === step.id,
                                          )?.to,
                                      )?.kind,
                                    })}
                                    value={step.instructions}
                                    change={(instructions) =>
                                      replaceStep({ ...step, instructions })
                                    }
                                    available={connected && codexAvailable}
                                  />
                                </>
                              )}
                              {step.kind === 'task' &&
                                step.improvementRoutes && (
                                  <fieldset>
                                    <legend>개선 경로 선택 조건과 역할</legend>
                                    {(['screen', 'feature'] as const).map(
                                      (route) => (
                                        <label key={route}>
                                          {route === 'screen'
                                            ? '화면 개선'
                                            : '기능 개선'}
                                          <textarea
                                            value={
                                              step.improvementRoutes![route]
                                            }
                                            maxLength={2000}
                                            onChange={(e) =>
                                              replaceStep({
                                                ...step,
                                                improvementRoutes: {
                                                  ...step.improvementRoutes!,
                                                  [route]: e.target.value,
                                                },
                                              })
                                            }
                                          />
                                        </label>
                                      ),
                                    )}
                                  </fieldset>
                                )}
                              {step.kind === 'task' && (
                                <section
                                  className={styles.nodeIO}
                                  aria-label="실행 결과"
                                >
                                  {!step.workflowRef && (
                                    <div className={styles.formEntry}>
                                      <small>실행 중 질문</small>
                                      <QuestionSetEditor
                                        fields={step.questionSet ?? []}
                                        save={(questionSet) =>
                                          replaceStep({
                                            ...step,
                                            questionSet: questionSet.length
                                              ? questionSet
                                              : undefined,
                                          })
                                        }
                                      />
                                    </div>
                                  )}
                                  <span>Input</span>
                                  <div>
                                    {connectedInputs.length
                                      ? connectedInputs.map((id) => (
                                          <button
                                            type="button"
                                            key={id}
                                            onClick={() => {
                                              reveal.current = id;
                                              inspect(id);
                                            }}
                                            title={
                                              titleFor(id) + ' · ' + id + '.md'
                                            }
                                          >
                                            <FileText
                                              size={14}
                                              aria-hidden="true"
                                            />
                                            <span>
                                              {titleFor(id)} →{' '}
                                              {id.startsWith('step-')
                                                ? '결과 문서'
                                                : id + '.md'}
                                            </span>
                                          </button>
                                        ))
                                      : '원본 자료'}
                                  </div>
                                  <span>Output</span>
                                  {documentButton(step)}
                                </section>
                              )}
                              {step.kind === 'review' && (
                                <p>
                                  {step.startNextSession
                                    ? '↩ 승인하면 같은 버전의 첫 단계 ‘' +
                                      titleFor(steps[0]!.id) +
                                      '’부터 반복합니다. Finish session으로 마칩니다.'
                                    : '문서를 확인할 때까지 멈춥니다. 승인하면 ' +
                                      (nextStep
                                        ? '‘' +
                                          titleFor(nextStep.id) +
                                          '’ 단계로 넘어갑니다.'
                                        : '실행을 마칩니다.')}
                                </p>
                              )}
                              {step.kind === 'task' && step.workflowRef && (
                                <p>
                                  연결된 플로우는 Connections에서 확인합니다.
                                </p>
                              )}
                            </>
                          }
                          connections={
                            <>
                              <small className={styles.guide}>
                                연결점을 끌거나 아래에서 다음 단계를 선택하세요.
                              </small>
                              <label>
                                다음 단계 연결
                                <select
                                  value={
                                    draft.links.find(
                                      (link) => link.from === step.id,
                                    )?.to ?? ''
                                  }
                                  onChange={(event) =>
                                    wire(step.id, event.target.value)
                                  }
                                >
                                  <option value="">연결 없음</option>
                                  {steps
                                    .filter((item) => item.id !== step.id)
                                    .map((item) => (
                                      <option key={item.id} value={item.id}>
                                        {item.title || 'Untitled'}
                                      </option>
                                    ))}
                                </select>
                              </label>
                              {step.kind === 'review' &&
                                !draft.links.some(
                                  (link) => link.from === step.id,
                                ) && (
                                  <label>
                                    <input
                                      type="checkbox"
                                      checked={!!step.startNextSession}
                                      onChange={(event) =>
                                        replaceStep({
                                          ...step,
                                          startNextSession: event.target.checked
                                            ? true
                                            : undefined,
                                        })
                                      }
                                    />
                                    승인한 인계 문서로 다음 세션 시작
                                  </label>
                                )}
                              {step.kind === 'task' && (
                                <>
                                  <p role="status" aria-label="선행 문서 연결">
                                    <strong>
                                      {selectedInputs === undefined
                                        ? '자동 연결'
                                        : '직접 선택'}
                                    </strong>
                                    {' · '}
                                    {connectedInputs.length
                                      ? connectedInputs
                                          .map(titleFor)
                                          .join(' → ')
                                      : '연결된 선행 문서 없음'}
                                  </p>
                                  <details className={styles.inputs}>
                                    <summary>Input documents</summary>
                                    <label>
                                      <input
                                        type="checkbox"
                                        checked={selectedInputs === undefined}
                                        onChange={(event) =>
                                          replaceStep({
                                            ...step,
                                            inputFrom: event.target.checked
                                              ? undefined
                                              : plannedInputs,
                                          })
                                        }
                                      />
                                      직전 작업 문서 자동 연결
                                    </label>
                                    {selectedInputs !== undefined &&
                                      [
                                        ...precedingTasks.map(
                                          (item) => item.id,
                                        ),
                                        ...invalidInputs,
                                      ].map((id) => (
                                        <label key={id}>
                                          <input
                                            type="checkbox"
                                            checked={selectedInputs.includes(
                                              id,
                                            )}
                                            disabled={
                                              !selectedInputs.includes(id) &&
                                              selectedInputs.length >= 4
                                            }
                                            onChange={(event) =>
                                              replaceStep({
                                                ...step,
                                                inputFrom: event.target.checked
                                                  ? [...selectedInputs, id]
                                                  : selectedInputs.filter(
                                                      (source) => source !== id,
                                                    ),
                                              })
                                            }
                                          />
                                          {titleFor(id)}
                                          {invalidInputs.includes(id)
                                            ? ' · 연결할 수 없음'
                                            : ''}
                                        </label>
                                      ))}
                                  </details>
                                  {invalidInputs.length > 0 && (
                                    <p className={styles.error}>
                                      전달받을 문서에 앞서 실행되지 않는 단계가
                                      있습니다.
                                    </p>
                                  )}
                                  <WorkflowLinkPicker
                                    parent={saved?.id ?? null}
                                    draft={draft}
                                    step={step}
                                    pinnedName={
                                      linkedRecord?.id === link?.id
                                        ? linkedRecord?.definition.name
                                        : undefined
                                    }
                                    change={replaceStep}
                                  />
                                  {link &&
                                    linkedRecord?.id === link.id &&
                                    linkedRecord.version === link.version && (
                                      <details
                                        key={link.id + link.version}
                                        open
                                      >
                                        <summary>
                                          {linkedRecord.definition.name} · v
                                          {link.version}
                                        </summary>
                                        <ol>
                                          {orderedSteps(
                                            linkedRecord.definition,
                                          ).map((s) => (
                                            <li key={s.id}>{s.title}</li>
                                          ))}
                                        </ol>
                                        {saved && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              openDocument({
                                                workflow: saved.id,
                                                step: step.id,
                                                version: saved.version,
                                              })
                                            }
                                          >
                                            Open document and child instructions
                                          </button>
                                        )}
                                      </details>
                                    )}
                                </>
                              )}
                              <div className={styles.buttons}>
                                {button(
                                  'Move earlier',
                                  () => move(-1),
                                  !joined || index < 1,
                                )}
                                {button(
                                  'Move later',
                                  () => move(1),
                                  !joined || index >= steps.length - 1,
                                )}
                                {button(
                                  'Delete step',
                                  () => setDeleting(step.id),
                                  !canDeleteStep,
                                )}
                              </div>
                              {canDeleteStep && !busy && (
                                <Dialog.Root
                                  open={deleting === step.id}
                                  onOpenChange={(open) => {
                                    if (!open) setDeleting(null);
                                  }}
                                >
                                  <WorkspaceDialogSurface
                                    compact
                                    closeOnOverlayClick
                                    title="단계를 삭제할까요?"
                                    description={titleFor(step.id)}
                                    footer={
                                      <>
                                        <Dialog.Close asChild>
                                          <ActionButton>Cancel</ActionButton>
                                        </Dialog.Close>
                                        <ActionButton
                                          onClick={() => {
                                            setDeleting(null);
                                            const next = removeWorkflowStep(
                                              steps,
                                              index,
                                            );
                                            const neighbor =
                                              next[
                                                Math.min(index, next.length - 1)
                                              ]!;
                                            changeOrder(next);
                                            inspect(neighbor.id);
                                            reveal.current = neighbor.id;
                                          }}
                                        >
                                          Delete
                                        </ActionButton>
                                      </>
                                    }
                                  >
                                    {previousStep && nextStep && (
                                      <p>
                                        앞 단계 ‘{titleFor(previousStep.id)}’와
                                        뒤 단계 ‘{titleFor(nextStep.id)}’가 서로
                                        재연결됩니다.
                                      </p>
                                    )}
                                    {!previousStep && nextStep && (
                                      <p>
                                        ‘{titleFor(nextStep.id)}’가 새 시작
                                        단계가 됩니다.
                                      </p>
                                    )}
                                    {previousStep && !nextStep && (
                                      <p>
                                        ‘{titleFor(previousStep.id)}’가 새 끝
                                        단계가 됩니다.
                                      </p>
                                    )}
                                    {step.kind === 'review' && (
                                      <p>
                                        이 단계의 사용자 승인 대기가 사라집니다.
                                      </p>
                                    )}
                                    {affectedTasks.length > 0 && (
                                      <>
                                        <p>
                                          아래 작업의 ‘전달받을 문서’에서 이
                                          단계의 결과가 빠집니다.
                                        </p>
                                        <ul>
                                          {affectedTasks.map((item) => (
                                            <li key={item.id}>
                                              {titleFor(item.id)}
                                            </li>
                                          ))}
                                        </ul>
                                      </>
                                    )}
                                  </WorkspaceDialogSurface>
                                </Dialog.Root>
                              )}
                            </>
                          }
                          toolName={
                            step.kind === 'task'
                              ? step.agent === 'claude'
                                ? 'Claude Code'
                                : step.agent === 'unassigned'
                                  ? '미지정'
                                  : 'Codex'
                              : undefined
                          }
                          execution={
                            step.kind === 'task' && !link ? (
                              <>
                                <label className={styles.agentChoice}>
                                  담당 도구
                                  <select
                                    value={step.agent ?? 'codex'}
                                    onChange={(e) =>
                                      replaceStep({
                                        ...step,
                                        agent:
                                          e.target.value === 'claude'
                                            ? 'claude'
                                            : e.target.value === 'codex'
                                              ? 'codex'
                                              : 'unassigned',
                                      })
                                    }
                                  >
                                    <option value="codex">
                                      Codex
                                      {codexAvailable ? '' : ' · 설치 미확인'}
                                    </option>
                                    <option
                                      value="claude"
                                      disabled={
                                        !!(
                                          step.tool ||
                                          step.codexSkill ||
                                          step.modelSettings ||
                                          step.workspaceAccess ||
                                          step.improvementRoutes
                                        )
                                      }
                                    >
                                      Claude Code
                                      {step.tool ||
                                      step.codexSkill ||
                                      step.modelSettings ||
                                      step.workspaceAccess ||
                                      step.improvementRoutes
                                        ? ' · 전용 설정 해제 필요'
                                        : ''}
                                    </option>
                                    <option value="unassigned">미지정</option>
                                  </select>
                                </label>
                                {step.agent === 'claude' && (
                                  <small>
                                    입력 자료와 연결한 문서를 Claude Code에
                                    전달합니다. 폴더·이미지·도구는 사용할 수
                                    없습니다.
                                  </small>
                                )}
                                {step.kind === 'task' &&
                                  !step.workflowRef &&
                                  step.agent !== 'claude' &&
                                  step.tool !== 'verified-commit' &&
                                  (availableAstra || step.modelSettings) && (
                                    <details key={step.id}>
                                      <summary>
                                        AI settings ·{' '}
                                        {step.modelSettings?.execution
                                          ? 'Persistent'
                                          : (step.modelSettings?.model ??
                                            '실행 설정 사용 · ' +
                                              ((modelChoice === 'custom'
                                                ? customModel
                                                : modelChoice) || '자동'))}
                                      </summary>
                                      <AstraSettings
                                        step
                                        available={availableAstra}
                                        value={step.modelSettings}
                                        change={(modelSettings) =>
                                          replaceStep({
                                            ...step,
                                            modelSettings,
                                          })
                                        }
                                      />
                                    </details>
                                  )}
                                {step.agent !== 'claude' && (
                                  <>
                                    {step.kind === 'task' &&
                                      !link &&
                                      !step.improvementRoutes &&
                                      step.tool !== 'verified-commit' &&
                                      step.tool !== 'market-calendar' && (
                                        <section aria-label="개발 실행 권한">
                                          <label>
                                            Git 작업 폴더 권한
                                            <select
                                              value={step.workspaceAccess ?? ''}
                                              onChange={(e) =>
                                                replaceStep({
                                                  ...step,
                                                  workspaceAccess:
                                                    e.target.value ===
                                                    'read-only'
                                                      ? 'read-only'
                                                      : e.target.value ===
                                                          'write'
                                                        ? 'write'
                                                        : undefined,
                                                })
                                              }
                                            >
                                              <option value="">자동</option>
                                              <option value="read-only">
                                                읽기 전용
                                              </option>
                                              <option value="write">
                                                파일 수정 허용
                                              </option>
                                            </select>
                                          </label>
                                          <p>
                                            {!step.workspaceAccess && '자동 · '}
                                            Git 개발 실행 시 ·{' '}
                                            {writableStep(step, steps)
                                              ? '파일 수정 허용'
                                              : '읽기 전용'}
                                          </p>
                                          <details>
                                            <summary>권한 결정 기준</summary>
                                            <p>
                                              {draft.projectFolder?.folder ||
                                                '실행 전 지정할 Git 작업 폴더'}{' '}
                                              · 자동은 일반 작업이 하나이거나
                                              화면 구현 도구를 쓸 때 수정을
                                              허용합니다. 분기와 전용 조회·커밋
                                              단계에는 별도 제한이 적용됩니다.
                                              읽기 전용은 파일을 바꿀 수
                                              없습니다.
                                            </p>
                                          </details>
                                          {step.workspaceAccess === 'write' && (
                                            <p>
                                              변경할 파일과 검증 방법을 지침에
                                              적으세요. Git 반영이 필요하면
                                              커밋할 브랜치와 푸시 여부도
                                              명시하세요.
                                            </p>
                                          )}
                                          {!writableStep(step, steps) &&
                                            /개발|구현|코드 수정|커밋|git 반영/i.test(
                                              step.title +
                                                ' ' +
                                                step.instructions,
                                            ) && (
                                              <>
                                                <p>
                                                  이 단계에서 실제 파일을
                                                  수정해야 한다면 쓰기를
                                                  허용하세요.
                                                </p>
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    replaceStep({
                                                      ...step,
                                                      workspaceAccess: 'write',
                                                    })
                                                  }
                                                >
                                                  Allow file edits
                                                </button>
                                              </>
                                            )}
                                        </section>
                                      )}
                                    {!link && (
                                      <>
                                        {draft.projectFolder && (
                                          <ProjectSkills
                                            key={draft.projectFolder.folderKey}
                                            folder={draft.projectFolder}
                                            steps={[step]}
                                            selected={step.id}
                                            attach={(_id, skill) =>
                                              replaceStep({
                                                ...step,
                                                agent: 'codex',
                                                codexSkill: skill,
                                              })
                                            }
                                          />
                                        )}
                                        {step.codexSkill && (
                                          <div>
                                            실행 스킬 · ${step.codexSkill.title}
                                            {draft.projectFolder &&
                                            (!step.codexSkill.folderKey ||
                                              step.codexSkill.folderKey ===
                                                draft.projectFolder
                                                  .folderKey) ? (
                                              <ProjectStructure
                                                key={
                                                  step.id +
                                                  ':' +
                                                  step.codexSkill.id +
                                                  ':' +
                                                  (step.codexSkill.reference
                                                    ?.file ?? '')
                                                }
                                                folder={draft.projectFolder}
                                                binding={step.codexSkill}
                                                navigationBlocked={dirty}
                                                openStep={openWorkflow}
                                              />
                                            ) : (
                                              step.codexSkill.reference &&
                                              ' · ' +
                                                step.codexSkill.reference.file
                                            )}{' '}
                                            <button
                                              type="button"
                                              onClick={() =>
                                                replaceStep({
                                                  ...step,
                                                  codexSkill: undefined,
                                                })
                                              }
                                            >
                                              Disconnect
                                            </button>
                                          </div>
                                        )}
                                        <label>
                                          작업 스킬
                                          <select
                                            value={step.skill ?? 'none'}
                                            onChange={(event) =>
                                              replaceStep({
                                                ...step,
                                                skill:
                                                  event.target.value ===
                                                  'source-check'
                                                    ? 'source-check'
                                                    : 'none',
                                              })
                                            }
                                          >
                                            <option value="none">없음</option>
                                            <option value="source-check">
                                              자료 사실 확인
                                            </option>
                                          </select>
                                        </label>

                                        <label>
                                          사용 도구
                                          <select
                                            value={step.tool ?? ''}
                                            onChange={(event) =>
                                              replaceStep({
                                                ...step,
                                                tool:
                                                  event.target.value ===
                                                  'market-calendar'
                                                    ? 'market-calendar'
                                                    : event.target.value ===
                                                        'workplot-ui'
                                                      ? 'workplot-ui'
                                                      : event.target.value ===
                                                          'verified-commit'
                                                        ? 'verified-commit'
                                                        : undefined,
                                              })
                                            }
                                          >
                                            <option value="">없음</option>
                                            <option value="workplot-ui">
                                              Workplot 화면 구현·검증
                                            </option>
                                            <option value="verified-commit">
                                              검증 후 Git 커밋
                                            </option>
                                            <option value="market-calendar">
                                              공식 웹 조회 · 츠키지 달력
                                            </option>
                                          </select>
                                        </label>
                                      </>
                                    )}
                                  </>
                                )}
                              </>
                            ) : undefined
                          }
                        />
                      )}
                    </fieldset>
                  </aside>
                )}
              </section>
            </>
          )}
          {inbox && (
            <nav className={styles.inboxQueue} aria-label="Pending items">
              <h2>Pending {pending && <small>{pending.length}</small>}</h2>
              {pending?.length ? (
                <ul role="list">
                  {pending.map((row) => {
                    const GateIcon = row.gateStartsNextSession
                      ? RefreshCw
                      : row.gateKind === 'review'
                        ? ClipboardCheck
                        : MessageSquare;
                    return (
                      <li key={row.id}>
                        <a
                          href={'#/inbox/' + row.id + '/review'}
                          aria-current={
                            surface === 'detail' && runId === row.id
                              ? 'page'
                              : undefined
                          }
                        >
                          <FlowIcon name={row.flowName ?? row.name} />
                          <strong>{row.name}</strong>
                          <time
                            dateTime={row.recordedAt}
                            title={new Date(row.recordedAt).toLocaleString(
                              'ko-KR',
                            )}
                          >
                            {new Date(row.recordedAt).toLocaleTimeString(
                              'ko-KR',
                              {
                                hour: '2-digit',
                                minute: '2-digit',
                                hourCycle: 'h23',
                              },
                            )}
                          </time>
                          <small>
                            <GateIcon size={14} aria-hidden="true" />
                            {pendingStatus(row)} · v{row.workflowVersion}
                            {row.gateKind === 'review'
                              ? row.gateStartsNextSession
                                ? ' · 계속 또는 종료'
                                : ' · 문서 확인'
                              : row.gateKind === 'question'
                                ? ' · 답변 작성'
                                : ''}
                          </small>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p role="status">
                  {!connected ? (
                    '서버에 연결되면 대기 건을 확인할 수 있습니다.'
                  ) : dashboardError ? (
                    '대기 건을 확인할 수 없습니다.'
                  ) : pending ? (
                    <>
                      답변하거나 검토할 항목이 없습니다.{' '}
                      <a href="#/runs">View runs</a>
                    </>
                  ) : (
                    '대기 건 확인 중…'
                  )}
                </p>
              )}
            </nav>
          )}
          {surface === 'inbox' && !!pending?.length && (
            <p className={styles.inboxPlaceholder}>확인할 항목을 선택하세요.</p>
          )}
          {surface === 'detail' && missingRun === runId && (
            <section>
              <h2>Run not found</h2>
            </section>
          )}
          {surface === 'detail' && missingRun !== runId && (
            <section
              className={styles.execution}
              aria-label="실행 상세"
              data-task-focus={taskFocus}
              data-review-document={documentReview}
              data-form-active={Boolean(worksheet || hasForm)}
              data-details-open={showRunDetails}
            >
              <div className={styles.paper} id="run-documents">
                {failed && run && (
                  <section
                    className={styles.recoveryPanel}
                    aria-label="Run recovery"
                  >
                    <small>실행 실패 · v{run.summary.workflowVersion}</small>
                    <h2>
                      {stageTitle
                        ? '실패 단계 ' + stageTitle
                        : '실행이 중단됐습니다'}
                    </h2>
                    {run.note && <p>{run.note}</p>}
                    <p className={styles.recoveryScope}>
                      {run.results.length
                        ? '보존된 결과 문서 ' + run.results.length + '개'
                        : '생성된 결과 문서 없음'}
                      {run.failureId && ' · 중단된 단계부터 재시도'}
                    </p>
                    <div className={styles.recoveryActions}>
                      {' '}
                      {run?.summary.status === 'failed' &&
                        run.failureId &&
                        button(
                          failedCommit
                            ? 'Retry commit step'
                            : 'Retry failed step',
                          () =>
                            perform(async () => {
                              const response = await localRequest(
                                '/runs/' + run.summary.id + '/retry',
                                'POST',
                                { failureId: run.failureId },
                              );
                              setRun(
                                runViewSchema.parse(await response.json()),
                              );
                              setPreview(null);

                              setPreviewedGate('');
                            }),
                          busy || !connected,
                        )}
                      {!run.retention?.expired && (
                        <a href={'#/runs/' + run.summary.id + '/log'}>
                          View log
                        </a>
                      )}
                    </div>
                    {permissionRecovery}
                    {failedCommit && run && (
                      <CommitRecovery
                        key={run.summary.id + run.failureId}
                        run={run}
                      />
                    )}
                  </section>
                )}
                {inProgress && (
                  <section
                    className={styles.progressPanel}
                    aria-label="Run progress"
                  >
                    <small>
                      {run.quotaRetryAt
                        ? '한도 대기'
                        : runLabels[run.summary.status]}{' '}
                      · v{run.summary.workflowVersion}
                    </small>
                    <h2>{stageTitle ?? '실행 준비 중'}</h2>
                    {run.quotaRetryAt && (
                      <p>
                        재시도 가능 시각{' '}
                        {new Date(run.quotaRetryAt).toLocaleString('ko-KR')}
                      </p>
                    )}
                    {run.note && <p>{run.note}</p>}
                  </section>
                )}
                {!worksheet && !hasForm && taskFocus && run && !run.gate && (
                  <p className={styles.taskContext} role="status">
                    {executionSteps.find((s) => s.id === run.stepId)?.title ??
                      runLabels[run.summary.status]}{' '}
                    진행 중
                  </p>
                )}
                {taskFocus &&
                  run?.gate?.kind === 'question' &&
                  !run.gate.form &&
                  gateControls}
                {hasForm && run && (
                  <RunQuestionForm
                    key={run.summary.id + run.stepId}
                    title={formStep ? formStep.title : '인터뷰'}
                    run={run}
                    busy={busy || !connected}
                    submit={(gateId, answer) =>
                      decide({ gateId, decision: 'answer', answer })
                    }
                  />
                )}
                <div
                  className={styles.documentWorkspace}
                  data-documents={showDocumentBrowser}
                >
                  {separateBrowser && !interviewOnly && run && (
                    <div
                      className={styles.documentSidebar}
                      id="run-document-browser"
                      ref={documentBrowser}
                      hidden={hasDocumentBrowser && !showDocumentBrowser}
                    >
                      {documentNavigation}
                    </div>
                  )}
                  {showDocumentBrowser && <RunDivider panel="documents" />}
                  <div className={styles.documentReader}>
                    {!worksheet &&
                      !interviewOnly &&
                      !preview &&
                      !failed &&
                      !inProgress &&
                      !(taskFocus && run?.gate?.kind === 'question') && (
                        <div className={styles.docTitle}>
                          <div>
                            {!taskFocus && <small>실행 결과</small>}
                            <h2 ref={documentHeading} tabIndex={-1}>
                              {run?.gate?.kind === 'review'
                                ? '문서 검토'
                                : '결과 문서'}
                            </h2>
                          </div>
                          {canCompareResults && (
                            <a
                              className={styles.compareLink}
                              href={'#/runs/' + run.summary.id + '/compare'}
                            >
                              <GitCompareArrows size={16} aria-hidden="true" />{' '}
                              Compare results
                            </a>
                          )}
                        </div>
                      )}
                    {worksheet && preview && run?.gate && (
                      <DocumentWorksheet
                        key={run.gate.id}
                        sheet={worksheet}
                        text={preview.text}
                        instructions={run.gate.text}
                        gateId={run.gate.id}
                        busy={busy || !connected}
                        submit={(text, done) =>
                          decide(
                            { gateId: run.gate!.id, decision: 'accept' },
                            {
                              file: preview.name,
                              text,
                              original: preview.text,
                            },
                            done,
                          )
                        }
                        edit={() =>
                          setEditing({
                            gate: run.gate!.id,
                            text: preview.text,
                            original: preview.text,
                          })
                        }
                        decline={() =>
                          decide({ gateId: run.gate!.id, decision: 'decline' })
                        }
                      />
                    )}
                    {!worksheet && preview && (
                      <RunDocumentReader
                        key={(run?.summary.id ?? '') + '/' + preview.name}
                        runId={run?.summary.id}
                        file={preview.name}
                        text={preview.text}
                        heading={documentHeading}
                        searchMatch={preview.searchMatch}
                        tools={documentTools}
                        onReview={
                          run?.gate?.kind === 'review' &&
                          ((preview.searchMatch &&
                            preview.name === reviewFile &&
                            readWorksheet(preview.text)) ||
                            !reviewAction ||
                            visibleReviewAction !== reviewAction)
                            ? goToReview
                            : undefined
                        }
                      >
                        {run && (
                          <div className={styles.documentOrigin}>
                            <FlowIcon name={runTitle} bare />
                            {runTitle} · v{run.summary.workflowVersion}
                          </div>
                        )}
                        {preview.evidenceQuote && (
                          <blockquote aria-label="선택한 검사 근거">
                            {preview.evidenceQuote}
                          </blockquote>
                        )}
                        {run && !run.retention?.expired && (
                          <EvidenceCaptures
                            key={run.summary.id + preview.name}
                            runId={run.summary.id}
                            file={preview.name}
                            text={preview.text}
                          />
                        )}
                        {run?.editedFiles?.includes(preview.name) && (
                          <ApprovalChanges
                            key={run.summary.id + preview.name}
                            run={run.summary.id}
                            file={preview.name}
                          />
                        )}
                      </RunDocumentReader>
                    )}

                    {documentReview && gateControls}
                    {readingResult &&
                      chosenFile &&
                      !availableFile(chosenFile) && (
                        <p className={styles.fileHint}>
                          지정한 파일이 현재 실행에 없습니다.
                        </p>
                      )}
                    {!preview &&
                      !failed &&
                      !inProgress &&
                      !interviewOnly &&
                      !(taskFocus && run?.gate) && (
                        <p className={styles.fileHint}>
                          {run?.results.length ? (
                            readingResult ? (
                              '결과 문서를 여는 중…'
                            ) : (
                              '문서를 선택하면 이곳에서 내용을 읽을 수 있습니다.'
                            )
                          ) : run &&
                            ['stopped', 'failed'].includes(
                              run.summary.status,
                            ) ? (
                            <>
                              문서를 생성하기 전에 실행이 종료됐습니다.{' '}
                              {
                                executionSteps.find(
                                  (item) =>
                                    item.id ===
                                    (run.stepId ??
                                      (endedStep?.runId === run.summary.id
                                        ? endedStep.stepId
                                        : null)),
                                )?.title
                              }{' '}
                              <a href={'#/runs/' + run.summary.id + '/log'}>
                                Open run log
                              </a>
                            </>
                          ) : run?.retention?.expired ? (
                            '보관한 문서가 없습니다.'
                          ) : (
                            '생성된 문서가 여기에 표시됩니다.'
                          )}
                        </p>
                      )}
                  </div>
                </div>
              </div>
              {showRunDetails && <RunDivider />}
              <aside
                id="run-inspector"
                hidden={!showRunDetails}
                className={`${styles.inspector} ${styles.runInspector}`}
                aria-label="실행 상세 패널"
              >
                <div className={styles.runInspectorTop}>
                  <h2>실행 상세</h2>
                  {run && (
                    <WorkflowSettingsDialog
                      key={'settings-' + run.summary.id}
                      run={run}
                      record={record}
                      steps={executionSteps}
                    />
                  )}
                </div>
                {!failed && !inProgress && (
                  <header className={styles.runInspectorHeader}>
                    <div
                      className={styles.runInspectorStatus}
                      data-state={
                        run?.quotaRetryAt ? 'waiting' : run?.summary.status
                      }
                    >
                      <p aria-live="polite">
                        {run
                          ? `버전 ${run.summary.workflowVersion} · ${run.quotaRetryAt ? '한도 대기' : run.gate?.startNextSession ? '다음 회차 승인 대기' : run.gate ? waitingRunLabels[run.gate.kind].status : runLabels[run.summary.status]}`
                          : checkingRun
                            ? '실행 기록을 불러오는 중…'
                            : '선택한 실행이 없습니다.'}
                      </p>
                      {run && (
                        <small>
                          {new Date(run.summary.recordedAt).toLocaleString(
                            'ko-KR',
                          )}{' '}
                          ·{' '}
                          {run.summary.provider === 'mixed'
                            ? 'Codex + Claude Code'
                            : run.summary.provider === 'claude'
                              ? 'Claude Code'
                              : 'Codex'}
                        </small>
                      )}
                    </div>
                    {run?.uiOutcomes?.map(({ file, status }) => (
                      <div
                        className={styles.outcome}
                        key={file}
                        data-outcome={status}
                      >
                        <strong>
                          {
                            {
                              verified: '격리 검증 통과',
                              held: '변경 보류',
                              unchanged: '변경 없음',
                              unavailable: '검증 기록 확인 필요',
                            }[status]
                          }
                        </strong>
                        <p>
                          {
                            {
                              verified:
                                '검증한 작업본을 다음 기준으로 저장했습니다. 프로젝트 반영은 별도입니다.',
                              held: '수정 후보를 보존하고 기존 기준을 유지했습니다.',
                              unchanged: '기존 기준 작업본을 유지했습니다.',
                              unavailable:
                                '원본 문서에서 검증 근거를 확인하세요.',
                            }[status]
                          }
                        </p>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => showFile(file)}
                        >
                          <FileText size={14} aria-hidden="true" />
                          {file}
                        </button>
                      </div>
                    ))}
                    {run &&
                      ['running', 'waiting', 'failed'].includes(
                        run.summary.status,
                      ) && (
                        <p className={styles.runInspectorStep}>
                          {run.stepId && (
                            <>
                              <small>
                                {run.summary.status === 'failed'
                                  ? '실패 단계'
                                  : '현재 단계'}{' '}
                              </small>
                              <strong>
                                {executionSteps.find(
                                  (item) => item.id === run.stepId,
                                )?.title ?? run.stepId}
                              </strong>
                            </>
                          )}
                          {run.quotaRetryAt && (
                            <span>
                              재시도 가능 시각{' '}
                              {new Date(run.quotaRetryAt).toLocaleString(
                                'ko-KR',
                              )}{' '}
                              · 위임이 유효하면 자동 재개
                            </span>
                          )}
                        </p>
                      )}
                    {run?.note && (
                      <p
                        className={styles.runInspectorNote}
                        data-failed={run.summary.status === 'failed'}
                      >
                        {run.note}
                      </p>
                    )}
                  </header>
                )}
                {!failed && permissionRecovery}
                {run?.summary.master && (
                  <a
                    className={styles.runInspectorRelation}
                    href={'#/masters/' + run.summary.master.runId}
                  >
                    ← 마스터 실행으로
                  </a>
                )}
                {(run?.summary.previousSessionId ||
                  run?.summary.nextSessionId) && (
                  <nav className={styles.sessionLinks} aria-label="세션 이동">
                    {run.summary.previousSessionId && (
                      <a href={'#/runs/' + run.summary.previousSessionId}>
                        <ArrowLeft size={15} aria-hidden="true" /> Previous
                        session
                      </a>
                    )}
                    {run.summary.nextSessionId && (
                      <a href={'#/runs/' + run.summary.nextSessionId}>
                        Next session <ArrowRight size={15} aria-hidden="true" />
                      </a>
                    )}
                  </nav>
                )}
                {run?.recovery && (
                  <p className={styles.runInspectorRelation}>
                    실패 복구 · {run.recovery.state}{' '}
                    {run.recovery.repair === run.summary.id ? (
                      <a href={'#/runs/' + run.recovery.source}>
                        Open original run
                      </a>
                    ) : (
                      run.recovery.state !== '접수' && (
                        <a href={'#/runs/' + run.recovery.repair}>
                          Astra 복구 보고서
                        </a>
                      )
                    )}
                  </p>
                )}
                {run?.summary.requestFiles?.handoff && (
                  <a
                    className={styles.runInspectorRelation}
                    href={'#/runs/' + run.summary.requestFiles.handoff.runId}
                  >
                    원본 인계 · {run.summary.requestFiles.handoff.file}
                  </a>
                )}
                {rows
                  ?.filter((r) => r.handoffRunId === runId && runId)
                  .map((r) => (
                    <a
                      className={styles.runInspectorRelation}
                      key={r.id}
                      href={'#/runs/' + r.id}
                    >
                      인계한 개발 실행 · {r.name}
                    </a>
                  ))}
                {run && (run.timedOut || run.hasTimeoutHistory) && (
                  <TimeoutHistory
                    key={'timeout-' + run.summary.id}
                    id={run.summary.id}
                    status={run.summary.status}
                    steps={executionSteps}
                  />
                )}
                {run?.portCheck && (
                  <section aria-label="QA 포트 검사">
                    <strong>QA 포트 검사</strong>
                    <p role="status">{run.portCheck.reason}</p>
                    {run.portCheck.status !== 'passed' &&
                      button(
                        'Retry port check',
                        () =>
                          perform(async () => {
                            const id = run.summary.id;

                            const checked = await localJson(
                              portCheckSchema,
                              '/runs/' + id + '/qa-port/retry',
                              'POST',
                              { token: run.portCheck!.token },
                            );
                            setRun((current) =>
                              current?.summary.id === id
                                ? { ...current, portCheck: checked }
                                : current,
                            );
                          }),
                        busy ||
                          !connected ||
                          run.portCheck.status === 'checking',
                      )}
                  </section>
                )}
                {run?.summary.lastReview && (
                  <p role="status" aria-label="최근 검토 결과">
                    {executionSteps.find(
                      (s) => s.id === run.summary.lastReview!.stepId,
                    )?.title ?? run.summary.lastReview.stepId}
                    {' · '}
                    {
                      {
                        accept: '승인 완료',
                        decline: '거절됨',
                        finish: '세션 마침',
                      }[run.summary.lastReview.decision]
                    }
                    {run.summary.lastReview.savedWorkflowVersion &&
                      ' · 흐름 v' +
                        run.summary.lastReview.savedWorkflowVersion +
                        '에 규칙 저장'}
                    {run.summary.lastReview.savedWorkflowVersion &&
                      run.summary.status === 'completed' && (
                        <>
                          {' '}
                          ·{' '}
                          <a href={'#/library/' + run.summary.workflowId}>
                            Open in Flows
                          </a>
                        </>
                      )}
                  </p>
                )}
                {taskFocus && (
                  <>
                    {run?.gate && stopRunButton}
                    {!separateBrowser && documentNavigation}
                  </>
                )}
                {!taskFocus && !documentReview && gateControls}
                <RunHistory
                  onLastStep={setEndedStep}
                  openEvidence={(file, quote) => showFile(file, true, quote)}
                  record={record}
                  executionSteps={executionSteps}
                  key={logRoute ? location.hash : runId}
                  openLog={logRoute}
                  onCloseLog={() => setLogRoute(false)}
                  run={run}
                  disabled={busy || !connected}
                  editDisabled={busy || dirty || !connected}
                  editStep={(stepId) => {
                    if (run && routeRun() === run.summary.id)
                      openWorkflow(run.summary.workflowId, stepId);
                  }}
                  onInstructionsSaved={() => {
                    void updateList().catch((error: unknown) =>
                      setError(message(error)),
                    );
                  }}
                  rerun={(stepId, instructions) => {
                    if (!run) return;
                    perform(async () => {
                      const next = await localJson(
                        runViewSchema,
                        '/runs/' + run.summary.id + '/rerun',
                        'POST',
                        { stepId, instructions },
                      );
                      openRun(next.summary.id);
                      await updateList();
                    });
                  }}
                />
                {!worksheet &&
                  preview &&
                  run?.summary.status === 'completed' &&
                  !run.retention?.expired &&
                  (run.worktree ||
                    run.summary.developmentTaskId ||
                    run.summary.requestFiles?.gitTarget) &&
                  /인계|handoff/i.test(
                    preview.name + ' ' + preview.text.split('\n', 1)[0],
                  ) && (
                    <details
                      className={styles.nextWork}
                      key={run.summary.id + preview.name}
                    >
                      <summary>Worktree run</summary>
                      <p>
                        {preview.name} 문서를 별도 작업 폴더에서 수행할 개발
                        과제로 전달합니다.
                      </p>
                      <label>
                        개발 Flow{' '}
                        <select
                          value={handoffFlow}
                          onChange={(e) => setHandoffFlow(e.target.value)}
                        >
                          <option value="">흐름 선택</option>
                          {list.map((flow) => (
                            <option key={flow.id} value={flow.id}>
                              {flow.name} · v{flow.version}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        disabled={busy || !handoffFlow}
                        onClick={() =>
                          perform(async () => {
                            const version = await localJson(
                              workflowVersionSchema,
                              '/workflows/' + handoffFlow,
                            );
                            prepareGit(
                              version,
                              '인계 문서의 과제와 합격 기준에 따라 개발하고 검증한다.',
                              {
                                references: [],
                                workspace: run.summary.requestFiles?.workspace,
                                handoff: {
                                  runId: run.summary.id,
                                  file: preview.name,
                                },
                              },
                              {
                                name: preview.name,
                                source: (
                                  '개발 과제: ' +
                                  preview.name +
                                  ' 문서의 과제 및 합격 기준\n\n' +
                                  preview.text
                                ).slice(0, 8000),
                              },
                            );
                          })
                        }
                      >
                        Start worktree run
                      </button>
                    </details>
                  )}
                {run && (
                  <div className={styles.buttons}>
                    {button(
                      'Edit saved flow',
                      () => {
                        const previous = run.summary.modelSettings;
                        const id = previous?.model ?? '';
                        const custom =
                          !!id &&
                          ![
                            persistentModel,
                            'gpt-6.2-sol',
                            'gpt-6.2-astra',
                            'gpt-6.1-terra',
                          ].includes(id);
                        setModelChoice(custom ? 'custom' : id);
                        setCustomModel(custom ? id : '');
                        setEffort(previous?.effort);
                        setExecution(previous?.execution);
                        openWorkflow(run.summary.workflowId, undefined, true);
                      },
                      busy || dirty || !connected,
                    )}
                    {reuseRunVersion}
                    {reuseRunVersion && (
                      <small>
                        편집은 최신 저장본을 엽니다. 재사용은 실행 당시 v
                        {run.summary.workflowVersion}에 새 자료를 넣습니다.
                      </small>
                    )}
                    {dirty && (
                      <p>
                        단계 편집을 열려면 편집 중인 흐름을 저장하거나 변경을
                        취소하세요.
                      </p>
                    )}
                  </div>
                )}
                {checkingRun && error && (
                  <a
                    href="#/runs"
                    onClick={() => {
                      sessionStorage.removeItem('studio-run');
                      setRunId(null);
                      setRun(null);
                    }}
                  >
                    실행 현황으로 돌아가기
                  </a>
                )}
              </aside>
            </section>
          )}
        </div>
      </main>
    </>
  );
}

function TimeoutHistory({
  id,
  status,
  steps,
}: {
  id: string;
  status: string;
  steps: Step[];
}) {
  const [report, setReport] = useState<
    ReturnType<typeof timeoutReportSchema.parse>
  >([]);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void localRequest(
      '/runs/' + id + '/timeouts',
      'GET',
      undefined,
      controller.signal,
    )
      .then((r) => r.json())
      .then((data) => {
        if (!controller.signal.aborted) {
          setReport(timeoutReportSchema.parse(data));
          setError('');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError('시간 초과 기록을 읽을 수 없습니다.');
      });
    return () => controller.abort();
  }, [id, status]);
  if (error) return <p role="status">{error}</p>;
  if (!report.length) return null;
  const seconds = (ms: number) => Math.round(ms / 1000) + '초';
  return (
    <section aria-label="시간 초과와 복구">
      {report.map((r) => (
        <details key={r.step} open={status === 'failed' || undefined}>
          <summary>
            {steps.find((s) => s.id === r.step)?.title ?? r.step} · Timeouts{' '}
            {r.attempts.length}
          </summary>
          <p>
            다시 시작할 단계 ·{' '}
            {steps.find((s) => s.id === r.step)?.title ?? r.step}
          </p>
          {r.attempts.map((a) => (
            <p key={a.begin}>
              {new Date(a.begin).toLocaleTimeString('ko-KR')} 시작 ·{' '}
              {seconds(a.elapsedMs)} 경과
              {a.parallel !== null &&
                ' · 시작 당시 실행 중 ' + a.parallel + '개'}
              <br />
              마지막 검사 · {a.lastCheck ?? '기록 없음'}
              {a.retryMs !== null && (
                <>
                  <br />
                  다음 시도 {seconds(a.retryMs)} · 다시 실행한 통과 검사{' '}
                  {a.repeatedChecks === null
                    ? '기록 없음'
                    : a.repeatedChecks + '개'}
                </>
              )}
              {a.recoveredMs !== null && (
                <>
                  <br />
                  실패부터 단계 완료까지 {seconds(a.recoveredMs)}
                </>
              )}
            </p>
          ))}
          {r.peers.length > 0 && (
            <>
              <strong>같은 단계에서 시간 초과한 실행</strong>
              <ul>
                {r.peers.map((p) => (
                  <li key={p.run}>
                    <a href={'#/runs/' + p.run}>{p.run.slice(0, 8)}</a>
                    {p.overlap && ' · 실행 시간 겹침'}
                  </li>
                ))}
              </ul>
            </>
          )}
        </details>
      ))}
    </section>
  );
}

function CommitRecovery({ run }: { run: RunView }) {
  const [diff, setDiff] = useState('');
  const [error, setError] = useState('');
  return (
    <section aria-label="커밋 단계 복구">
      <p>재시도하면 이 회차의 변경을 검증하고 작업 브랜치에 커밋합니다.</p>
      {run.worktree && (
        <details
          onToggle={async (e) => {
            if (!e.currentTarget.open || diff) return;
            try {
              const result = await localRequest(
                '/runs/' + run.summary.id + '/staged-changes',
              );
              setDiff((await result.text()) || '스테이징된 변경이 없습니다.');
              setError('');
            } catch (e) {
              setError(message(e));
            }
          }}
        >
          <summary>View changes</summary>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {error || diff || '변경을 읽는 중…'}
          </pre>
        </details>
      )}
    </section>
  );
}
function useRunDefinition(run: RunView | null) {
  const id = run?.summary.workflowId;
  const version = run?.summary.workflowVersion;
  const [loaded, setLoaded] = useState<{
    record: WorkflowVersion;
    executionSteps: Step[];
  } | null>(null);
  useEffect(() => {
    if (!id || !version) return;
    let disposed = false;
    const path = '/workflows/' + id + '/versions/' + version;
    async function load() {
      const record = await localJson(workflowVersionSchema, path);
      if (disposed) return;
      const linked = record.definition.steps.some(
        (s) => s.kind === 'task' && s.workflowRef,
      );
      setLoaded({
        record,
        executionSteps: linked ? [] : orderedSteps(record.definition),
      });
      if (linked) {
        const expanded = await localJson(
          workflowVersionSchema,
          path + '?expanded=1',
        );
        if (!disposed)
          setLoaded({
            record,
            executionSteps: orderedSteps(expanded.definition),
          });
      }
    }
    void load().catch(() => {});
    return () => {
      disposed = true;
    };
  }, [id, version]);
  return loaded && loaded.record.id === id && loaded.record.version === version
    ? loaded
    : { record: null, executionSteps: [] };
}

function stageStatus(
  run: RunView,
  item: Step,
  index: number,
  currentIndex: number,
) {
  const status = run.summary.status;
  const decision = run.summary.lastReview;
  if (index === currentIndex && run.quotaRetryAt) return 'Awaiting quota';
  if (index === currentIndex && activeStatuses.has(status)) {
    if (run.gate)
      return run.gate.kind === 'review'
        ? 'Awaiting approval'
        : 'Awaiting answer';
    return status === 'queued'
      ? 'Queued'
      : status === 'waiting'
        ? 'Waiting'
        : 'Running';
  }
  if (decision?.stepId === item.id && item.kind === 'review')
    return { accept: 'Approved', decline: 'Declined', finish: 'Finished' }[
      decision.decision
    ];
  if (index === currentIndex && (status === 'failed' || status === 'stopped'))
    return status === 'failed' ? 'Failed' : 'Stopped';
  if (run.results.includes(item.id + '.md') || status === 'completed')
    return 'Completed';
  if (status === 'unknown') return 'Needs attention';
  if (currentIndex < 0)
    return status === 'queued' ? 'Not started' : 'Needs attention';
  return index < currentIndex ? 'Completed' : 'Not started';
}

function RunHistory({
  onLastStep,
  openEvidence,
  record,
  executionSteps,
  openLog,
  onCloseLog,
  run,
  disabled,
  editDisabled,
  editStep,
  onInstructionsSaved,
  rerun,
}: {
  onLastStep: (value: { runId: string; stepId: string }) => void;
  openEvidence: (file: string, quote: string) => void;
  record: WorkflowVersion | null;
  executionSteps: Step[];
  run: RunView | null;
  openLog: boolean;
  onCloseLog: () => void;
  disabled: boolean;
  editDisabled: boolean;
  editStep: (stepId: string) => void;
  onInstructionsSaved: () => void;
  rerun: (stepId: string, instructions: string) => void;
}) {
  const rerunDescriptionId = useId();
  const saveDescriptionId = useId();
  const savingRef = useRef(false);
  const [savingInstructions, setSavingInstructions] = useState(false);
  const [instructionSaveError, setInstructionSaveError] = useState('');
  const [instructionSaveResult, setInstructionSaveResult] = useState<{
    title: string;
    version: number;
  } | null>(null);
  const [targetId, setTargetId] = useState('');
  const [instructions, setInstructions] = useState('');
  const [expanded, setExpanded] = useState(openLog);
  const [editInstructions, setEditInstructions] = useState(false);
  const sequenceTitle = useId();
  const [selectedStage, setSelectedStage] = useState<string>();
  const logButton = useRef<HTMLButtonElement>(null);
  const [events, setEvents] = useState<
    ReturnType<typeof runEventsSchema.parse>
  >([]);
  const [logError, setLogError] = useState('');
  const id = run?.summary.id,
    status = run?.summary.status,
    step = run?.stepId;
  useEffect(() => {
    if (!id || (!expanded && status !== 'stopped' && status !== 'failed'))
      return;
    let disposed = false;
    void localJson(runEventsSchema, '/runs/' + id + '/events')
      .then((data) => {
        if (!disposed) {
          setEvents(data);
          const ended = step ?? data.findLast((event) => event.stepId)?.stepId;
          if (ended && (status === 'failed' || status === 'stopped'))
            onLastStep({ runId: id, stepId: ended });
          setLogError('');
        }
      })
      .catch(() => {
        if (!disposed) setLogError('실행 로그를 읽을 수 없습니다.');
      });
    return () => {
      disposed = true;
    };
  }, [id, expanded, status, step, onLastStep]);
  const logEntry = useRef<HTMLLIElement>(null);
  const eventIndex = new URLSearchParams(location.hash.split('?')[1]).get(
    'event',
  );
  useEffect(() => {
    if (!openLog || !events.length || eventIndex === null) return;
    const frame = requestAnimationFrame(() => {
      logEntry.current?.scrollIntoView({ block: 'nearest' });
      logEntry.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [openLog, events, eventIndex]);
  const { saved, refresh } = useSavedVersion(run?.summary.workflowId);
  if (!run) return null;
  const outdated =
    !!instructionSaveResult ||
    (!!saved && saved.version !== run.summary.workflowVersion);
  const steps = record ? orderedSteps(record.definition) : [];
  const targetTask = steps.find(
    (item) => item.id === targetId && item.kind === 'task' && !item.workflowRef,
  );
  const editedInstructions = instructions.trim();
  const changed =
    targetTask?.kind === 'task' &&
    !!editedInstructions &&
    targetTask.instructions !== editedInstructions;

  async function saveInstructions() {
    if (!record || !targetTask || savingRef.current) return;
    savingRef.current = true;
    setSavingInstructions(true);
    setInstructionSaveError('');
    try {
      const updated = await localJson(
        workflowVersionSchema,
        '/workflows/' + record.id,
        'PUT',
        {
          baseVersion: record.version,
          definition: {
            ...record.definition,
            steps: record.definition.steps.map((item) =>
              item.id === targetTask.id
                ? { ...item, instructions: editedInstructions }
                : item,
            ),
          },
        },
      );
      setInstructionSaveResult({
        title: targetTask.title,
        version: updated.version,
      });
      onInstructionsSaved();
    } catch (error) {
      setInstructionSaveError(message(error));
    } finally {
      refresh();
      savingRef.current = false;
      setSavingInstructions(false);
    }
  }
  const lastStep = step ?? events.findLast((event) => event.stepId)?.stepId;
  const currentIndex = executionSteps.findIndex((item) => item.id === lastStep);
  const statuses = executionSteps.map((item, index) =>
    stageStatus(run, item, index, currentIndex),
  );
  const completedSteps = statuses.filter((status) =>
    ['Completed', 'Approved', 'Finished'].includes(status),
  ).length;
  const canEditInstructions =
    status === 'completed' && !!record && !run.retention?.expired;
  const targetIndex = targetId
    ? executionSteps.findIndex((item) => item.id === targetId)
    : -1;
  let rerunStart = targetIndex;
  while (rerunStart > 0 && executionSteps[rerunStart - 1]?.kind === 'review') {
    rerunStart -= 1;
  }
  const executionPlan =
    record && executionSteps.length
      ? workflowPlan({
          ...record.definition,
          steps: executionSteps,
          links: chain(executionSteps),
        }).steps
      : [];
  const inputDocumentIds = executionPlan[targetIndex]?.inputs ?? [];
  const reusedResults =
    rerunStart >= 0
      ? executionSteps.slice(0, rerunStart).flatMap((item) => {
          const file = item.id + '.md';
          return item.kind === 'task' && run.results.includes(file)
            ? [file]
            : [];
        })
      : [];
  const sessionControls = executionSteps.some(
    (s) => s.kind === 'review' && s.startNextSession,
  ) && (
    <AutoSession
      handoffOnly={
        !executionSteps.some(
          (s) => s.kind === 'task' && s.tool === 'workplot-ui',
        )
      }
      canRestart={
        run.summary.status === 'completed' &&
        !run.summary.nextSessionId &&
        !run.summary.master &&
        run.summary.lastReview?.decision === 'finish' &&
        run.results.length > 0
      }
      openEvidence={openEvidence}
      canRetry={!!run?.failureId}
      id={run.summary.id}
      canConfigure={['queued', 'running', 'waiting'].includes(
        run.summary.status,
      )}
    />
  );
  return (
    <>
      {status === 'completed' && sessionControls}
      {executionSteps.length > 0 && (
        <section className={styles.runSequence} aria-labelledby={sequenceTitle}>
          <div className={styles.runSequenceTitle}>
            <h3 id={sequenceTitle}>실행 순서</h3>
            <small>
              완료 {completedSteps}/{executionSteps.length}
            </small>
          </div>
          <ol className={styles.runTimeline} role="list">
            {executionSteps.map((item, index) => {
              const planned = executionPlan[index];
              const previous = executionSteps[index - 1];
              const next = executionSteps[index + 1];
              const consumers = executionPlan.filter((stage) =>
                stage.inputs.includes(item.id),
              );
              return (
                <li
                  key={item.id}
                  data-stage-status={statuses[index]}
                  aria-current={
                    index === currentIndex &&
                    (activeStatuses.has(run.summary.status) || run.quotaRetryAt)
                      ? 'step'
                      : undefined
                  }
                >
                  <button
                    type="button"
                    className={styles.stepTrigger}
                    aria-haspopup="dialog"
                    onClick={() => setSelectedStage(item.id)}
                  >
                    <span className={styles.stageMarker} aria-hidden="true" />
                    <strong>{item.title || item.id}</strong>
                    <small>{statuses[index]}</small>
                  </button>
                  {selectedStage === item.id && (
                    <RunDetailDialog
                      title={item.title || item.id}
                      close={() => setSelectedStage(undefined)}
                    >
                      <dl>
                        {item.kind === 'task' && (
                          <>
                            <dt>담당 도구</dt>
                            <dd>{stepType(item)}</dd>
                          </>
                        )}
                        <dt>실행 당시 지침</dt>
                        <dd style={{ whiteSpace: 'pre-wrap' }}>
                          {item.kind === 'task'
                            ? item.instructions
                            : '사용자가 문서를 검토하고 승인합니다.'}
                        </dd>
                        <dt>실행 순서 연결</dt>
                        <dd>
                          {previous?.title || previous?.id || '시작'} →{' '}
                          {item.title || item.id} →{' '}
                          {next?.title || next?.id || '끝'}
                        </dd>
                        <dt>예정된 입력 문서</dt>
                        <dd>
                          {planned?.inputs.map((id) => id + '.md').join(', ') ||
                            '연결된 입력 문서 없음'}
                        </dd>
                        <dt>예정된 출력 문서</dt>
                        <dd>{planned?.output ?? '없음'}</dd>
                        <dt>출력을 전달받는 단계</dt>
                        <dd>
                          {consumers
                            .map((stage) => stage.title || stage.id)
                            .join(', ') || '없음'}
                        </dd>
                      </dl>
                      {saved?.definition.steps.some(
                        (stage) => stage.id === item.id,
                      ) ? (
                        <button
                          type="button"
                          disabled={editDisabled}
                          onClick={() => editStep(item.id)}
                        >
                          Edit step in latest version
                        </button>
                      ) : (
                        <p>
                          {steps.some((stage) => stage.id === item.id)
                            ? saved
                              ? '실행 v' +
                                run.summary.workflowVersion +
                                '의 이 단계는 저장 v' +
                                saved.version +
                                '에 없습니다.'
                              : '최신 버전을 확인하는 중입니다.'
                            : '연결된 플로우에 속한 단계입니다.'}
                        </p>
                      )}
                      <div className={styles.stepNavigation}>
                        <button
                          disabled={!previous}
                          onClick={() => setSelectedStage(previous?.id)}
                        >
                          Previous step
                        </button>
                        <button
                          disabled={!next}
                          onClick={() => setSelectedStage(next?.id)}
                        >
                          Next step
                        </button>
                      </div>
                    </RunDetailDialog>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {(!run.retention?.expired || record) && (
        <div className={styles.runTools} role="group" aria-label="Run tools">
          {!run.retention?.expired && (
            <IconButton
              label="Run log"
              icon={FileClock}
              ref={logButton}
              aria-haspopup="dialog"
              onClick={() => setExpanded(true)}
            />
          )}
          {record && (
            <RunWireComparison
              record={record}
              saved={saved}
              refresh={refresh}
            />
          )}
          {canEditInstructions && (
            <IconButton
              icon={NotebookPen}
              label="Save instructions or rerun"
              aria-haspopup="dialog"
              onClick={() => setEditInstructions(true)}
            />
          )}
        </div>
      )}
      {run.summary.status === 'completed' &&
        steps.some((s) => s.kind === 'review' && s.startNextSession) && (
          <p role="status">
            {run.summary.nextSessionId
              ? '이번 세션을 마치고 다음 세션을 시작했습니다.'
              : '이번 세션에서 개선 루프를 마쳤습니다.'}
          </p>
        )}
      {status !== 'completed' && sessionControls}
      {!run.summary.master &&
        executionSteps.some((s) => s.kind === 'review' && s.startNextSession) &&
        (run.gate?.form ? (
          <details className={styles.deferredRequests}>
            <summary>Next session request</summary>
            <SessionRequests key={run.summary.id} summary={run.summary} />
          </details>
        ) : (
          <SessionRequests key={run.summary.id} summary={run.summary} />
        ))}
      {run.summary.origin && (
        <p>
          <a href={'#/runs/' + run.summary.origin.runId}>이전 실행 보기</a> ·
          변경 단계{' '}
          {steps.find((item) => item.id === run.summary.origin?.stepId)
            ?.title ?? run.summary.origin.stepId}
        </p>
      )}
      {canEditInstructions && editInstructions && (
        <RunDetailDialog
          title="Save instructions or rerun"
          close={() => setEditInstructions(false)}
        >
          {saved && outdated && !instructionSaveResult && (
            <p role="status">
              최신 저장본은 v{saved.version}입니다. 지침을 변경하려면 최신 저장
              흐름을 여세요.
            </p>
          )}
          <fieldset className={styles.rerunFields}>
            <label>
              변경할 단계
              <select
                value={targetId}
                disabled={savingInstructions}
                onChange={(e) => {
                  const task = steps.find((s) => s.id === e.target.value);
                  setInstructionSaveError('');
                  setTargetId(task?.id ?? '');
                  setInstructions(
                    task?.kind === 'task' ? task.instructions : '',
                  );
                }}
              >
                <option value="">단계 선택</option>
                {steps
                  .filter((s) => s.kind === 'task' && !s.workflowRef)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
              </select>
            </label>
            {targetId && (
              <>
                <label>
                  새 작업 지침
                  <textarea
                    value={instructions}
                    disabled={savingInstructions}
                    maxLength={8000}
                    onChange={(e) => setInstructions(e.target.value)}
                  />
                </label>
                <p id={saveDescriptionId}>
                  대상 단계 · {targetTask?.title}. 새 흐름 버전으로 저장됩니다.
                  이후 최신 저장본으로 시작하는 실행에 적용됩니다. 지금은 새
                  실행이 시작되지 않습니다.
                </p>
                <button
                  type="button"
                  aria-describedby={saveDescriptionId}
                  disabled={
                    editDisabled ||
                    !saved ||
                    outdated ||
                    savingInstructions ||
                    !changed
                  }
                  onClick={saveInstructions}
                >
                  {savingInstructions ? 'Saving…' : 'Save instructions only'}
                </button>
                {instructionSaveError && (
                  <p role="alert">{instructionSaveError}</p>
                )}
                <p role="status">
                  {instructionSaveResult &&
                    `작성 지침 저장됨 · v${instructionSaveResult.version} · ${instructionSaveResult.title}`}
                </p>
                {targetIndex >= 0 ? (
                  <dl>
                    <dt>선택한 작업의 입력 문서</dt>
                    <dd>
                      {inputDocumentIds.length
                        ? inputDocumentIds.map((id) => id + '.md').join(', ')
                        : '앞 단계에서 전달받는 문서 없음'}
                    </dd>
                    <dt>재사용할 앞 단계 결과</dt>
                    <dd>{reusedResults.join(', ') || '없음'}</dd>
                    <dt>다시 수행할 단계</dt>
                    <dd>
                      <ol start={rerunStart + 1}>
                        {executionSteps.slice(rerunStart).map((item) => (
                          <li key={item.id}>{item.title || item.id}</li>
                        ))}
                      </ol>
                    </dd>
                  </dl>
                ) : (
                  <p>
                    펼친 실행 순서를 불러오면 다시 수행할 범위를 표시합니다.
                  </p>
                )}
                {!outdated && targetIndex >= 0 && (
                  <p id={rerunDescriptionId}>
                    바꾼 지침은 새 흐름 버전으로 저장되며, 이후 최신 저장본으로
                    시작하는 실행에 적용됩니다.
                  </p>
                )}
                <button
                  type="button"
                  aria-describedby={
                    !outdated && targetIndex >= 0
                      ? rerunDescriptionId
                      : undefined
                  }
                  disabled={
                    disabled ||
                    outdated ||
                    savingInstructions ||
                    targetIndex < 0 ||
                    !changed
                  }
                  onClick={() => rerun(targetId, instructions.trim())}
                >
                  Save and rerun from this step
                </button>
              </>
            )}
          </fieldset>
        </RunDetailDialog>
      )}
      {!run.retention?.expired && expanded && (
        <RunDetailDialog
          title="Run log"
          close={() => {
            setExpanded(false);
            if (openLog) {
              history.replaceState(
                history.state,
                '',
                '#/runs/' + run.summary.id,
              );
              onCloseLog();
            }
            logButton.current?.focus();
          }}
        >
          {logError ? (
            <p>{logError}</p>
          ) : (
            <ol
              className={styles.log}
              role="list"
              aria-label="최근 실행 이벤트"
            >
              {events.map((event, i) => {
                const next = events[i + 1];
                const eventStep = executionSteps.find(
                  (s) => s.id === event.stepId,
                );
                const missingApproval =
                  event.status === 'waiting' &&
                  event.gate === 'review' &&
                  eventStep?.kind === 'review' &&
                  !eventStep.startNextSession &&
                  next &&
                  (next.stepId !== event.stepId ||
                    next.status === 'completed') &&
                  !events.some(
                    (e) => e.stepId === event.stepId && e.reviewCompleted,
                  );
                return (
                  <li
                    key={i}
                    {...(eventIndex === String(i)
                      ? { ref: logEntry, tabIndex: -1, 'aria-current': 'true' }
                      : {})}
                  >
                    <span className={styles.logNumber} aria-hidden="true">
                      {i + 1}
                    </span>
                    <time dateTime={event.at}>
                      {new Date(event.at).toLocaleTimeString('ko-KR')}
                    </time>
                    <div className={styles.logEntry}>
                      <div>
                        <strong>{eventStep?.title ?? event.stepId}</strong> ·{' '}
                        <span className={styles.logStatus}>
                          {event.reviewCompleted
                            ? '승인 완료'
                            : event.reviewDeclined
                              ? '거절됨'
                              : runLabels[event.status]}
                        </span>
                      </div>
                      {missingApproval && (
                        <p className={styles.logNote}>
                          승인 완료 여부를 확인할 수 없음
                        </p>
                      )}
                      {event.status === 'failed' && (
                        <p className={styles.failureReason}>
                          <strong>실패 사유</strong>{' '}
                          {event.failureReason ??
                            '저장된 실패 사유가 없습니다.'}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </RunDetailDialog>
      )}
    </>
  );
}
