// New Flow page for drafting results and saving reusable methods.
import { ProjectFlows, linkedEntries, type Entries } from './ProjectFlows';
import { SourcePicker, suggestions, type Selection } from './ChatSources';
import { NativeDialog } from './NativeDialog';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Lightbulb,
  Search,
  Sparkles,
  X,
  NotebookPen,
  Columns2,
  ListChecks,
  ArrowUpLeft,
  Copy,
  Check,
  Bookmark,
  Plus,
} from 'lucide-react';
import {
  chatMethodSchema,
  classifiedChatReplySchema,
  workflowVersionSchema,
  type WorkflowVersion,
  type RunList,
  flowChatReplySchema,
  workflowIdSchema,
  type ChatMethod,
  proposalResponseSchema,
  type WorkflowDefinition,
} from '@studio/contracts';
import { MarkdownDocument } from './MarkdownDocument';
import { ActionButton } from './ActionButton';
import { ChatInput } from './ChatInput';
import { localJson } from './local-request';
import styles from './NewFlowChat.module.css';

type Message = {
  role: 'user' | 'assistant';
  text: string;
  question?: boolean;
  result?: {
    id: string;
    method: ChatMethod;
    saved?: boolean;
    direct?: boolean;
    rule?: string;
  };
};
export const meetingPrompt = '회의 메모를 결정 사항과 미정 사항으로 나눠 줘.';
const meetingExample =
  meetingPrompt +
  ' 매번 새 메모 한 건을 받아 한 단계에서 정리하고, 내가 문서를 검토하면 끝내 줘. 예시 메모는 플로우에 저장하지 마.\n\n예시 메모 — 금요일 배포를 확정했다. 공지 시점은 다음 회의에서 정한다.';

const starters = [
  {
    icon: NotebookPen,
    title: '주간 인계',
    hint: '지난주에 남은 일과 이번 주 팀 대화를 대조해 줘',
    text: '매주 지난주 인계표와 이번 주 팀 대화를 함께 줄게. 완료된 일은 빼고, 남은 일과 새 일을 구분해서 담당자와 마감일을 표로 정리해 줘. 확인되지 않은 값은 미정으로 남겨 줘.\n\n지난주 인계표 — 민서: 가격표 수정, 지호: 고객 안내문 작성.\n이번 주 대화\n민서 — 가격표 수정 끝냈어요.\n지호 — 안내문은 금요일까지 마칠게요.\n서윤 — 영문 번역도 필요한데 누가 맡을까요?',
  },
  {
    icon: Columns2,
    title: '견적 비교',
    hint: '매번 첫해 총비용과 빠진 항목을 비교해 줘',
    text: '견적서를 받을 때마다 설치비, 월 요금, 부가세를 같은 기준으로 비교해 줘. 첫해 총비용을 계산하고, 비용이 불명확하면 순위를 정하지 말고 업체에 확인할 질문을 써 줘.\n\n가 업체 — 설치비 12만 원, 월 4만 원. 모두 부가세 포함.\n나 업체 — 월 3만 5천 원, 부가세 별도. 설치비는 현장 확인 후 결정.',
  },
  {
    icon: ListChecks,
    title: '게시 전 검수',
    hint: '공지마다 원본과 다른 날짜와 금액을 고쳐 줘',
    text: '공지를 올리기 전에 매번 원본과 초안을 함께 줄게. 날짜, 금액, 신청 조건이 다르거나 빠진 곳을 찾아 근거와 함께 보여 줘. 그다음 확인된 내용만 반영한 게시용 문안을 써 줘.\n\n원본 — 6월 8일 워크숍, 참가비 2만 원, 사전 신청 필수.\n초안 — 6월 9일 워크숍에 오세요. 참가비는 1만 원입니다.',
  },
];

const tipGuides = {
  discover: {
    title: '지난주에 두 번 이상 했던 일이 있나요?',
    intro:
      '매번 자료만 바뀌고 하는 순서는 비슷한 일을 떠올려 보세요. Workplot은 그 순서를 Flow로 저장해 다음 자료에도 쓸 수 있어요.',
    examples: [
      [
        'Find a routine',
        '아직 어떤 일을 맡길지 모르겠어. 지난주에 한 일부터 하나씩 물어보고, 그중 반복할 만한 일을 같이 골라 줘.',
      ],
      ['Organize notes', meetingExample],
      [
        'Compare options',
        '도구를 고를 때마다 후보 문서를 번갈아 봐. 비용과 유지보수 부담을 같은 표에 놓고, 근거가 없는 칸은 미확인으로 남겨 줘.',
      ],
    ],
  },
  refine: {
    title: '다음번에도 꼭 지켰으면 하는 기준은 뭔가요?',
    intro:
      '결과를 받고 늘 손으로 고치는 부분을 떠올려 보세요. 사용할 자료, 좋은 결과의 기준, 내 판단이 필요한 순간을 대화에 덧붙일 수 있어요.',
    examples: [
      [
        'Set the inputs',
        '이 일을 시작할 때 내가 어떤 자료를 주면 될지 정하고 싶어. 꼭 필요한 자료부터 한 가지 물어봐 줘.',
      ],
      [
        'Define done',
        '완성된 결과를 보고 바로 쓸 수 있을지 판단하고 싶어. 지금 이야기한 일에서 좋은 결과와 고쳐야 할 결과를 예로 들어 줘. 내가 기준을 고를게.',
      ],
      [
        'Add a review',
        '초안이 나오면 내 검토를 기다려 줘. 내가 수정하거나 승인한 내용을 다음 단계에서 사용하도록 Flow를 구성해 줘.',
      ],
    ],
  },
} as const;
const key = 'workplot.newFlowChat.v1';
const draftKey = key + '.draft';
function restore(): Message[] {
  try {
    const items: unknown = JSON.parse(sessionStorage.getItem(key) ?? '[]');
    if (
      Array.isArray(items) &&
      items.every(
        (m) =>
          m &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.text === 'string' &&
          (m.result === undefined ||
            (m.role === 'assistant' &&
              workflowIdSchema.safeParse(m.result?.id).success &&
              (m.result.direct === undefined ||
                typeof m.result.direct === 'boolean') &&
              (m.result.rule === undefined ||
                typeof m.result.rule === 'string') &&
              chatMethodSchema.safeParse(m.result.method).success &&
              (m.result.saved === undefined ||
                typeof m.result.saved === 'boolean'))),
      )
    )
      return items;
  } catch {}
  return [];
}

export function NewFlowChat({
  entries,
  rows,
  reuse,
  available,
  dirty,
  findFlow,
  apply,
}: {
  entries: Entries;
  rows: RunList | null;
  reuse: (v: WorkflowVersion, fromFolder: boolean) => void;
  available: boolean;
  dirty: boolean;
  findFlow: () => void;
  apply: (draft: WorkflowDefinition, setup: string[]) => void;
}) {
  const [selection, setSelection] = useState<Selection>();
  const sources = selection?.data;
  const linked = linkedEntries(entries, selection?.flowIds);
  const examples = selection ? suggestions(selection) : starters;
  const [messages, setMessages] = useState(restore);
  const latestResult = messages.at(-1)?.result;
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState('');
  const question = messages.at(-1)?.question;
  const [opening, setOpening] = useState(false);
  async function newInput(id: string, version = 1, fromFolder = false) {
    setOpening(true);
    setError('');
    try {
      const current = await localJson(
        workflowVersionSchema,
        '/workflows/' + id,
      );
      if (current.id !== id || current.version !== version)
        throw Error(
          '저장한 뒤 Flow가 변경됐습니다. Flows에서 최신 내용을 확인하고 실행하세요.',
        );
      reuse(current, fromFolder);
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장된 Flow를 확인하세요.');
    } finally {
      setOpening(false);
    }
  }
  const canRetryReply = messages.at(-1)?.role === 'user';
  const [input, setInput] = useState(() => {
    try {
      return sessionStorage.getItem(draftKey) ?? '';
    } catch {
      return '';
    }
  });
  function updateInput(value: string) {
    setInput(value);
    try {
      if (value) sessionStorage.setItem(draftKey, value);
      else sessionStorage.removeItem(draftKey);
    } catch {}
  }
  const [busy, setBusy] = useState<'send' | 'create' | null>(null);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const thread = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLFormElement>(null);
  const follow = useRef(true);
  const previousTop = useRef<number | null>(null);
  useLayoutEffect(() => {
    const form = composer.current;
    const log = thread.current;
    if (!form || !log) return;
    const top = form.offsetTop;
    const delta = previousTop.current === null ? 0 : previousTop.current - top;
    previousTop.current = top;
    if (follow.current) log.scrollTop = log.scrollHeight;
    if (!delta || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      return;
    const motion = form.animate(
      [{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }],
      { duration: 190, easing: 'ease-out' },
    );
    return () => motion.cancel();
  }, [messages, busy, error, available, dirty]);
  const [tipMode, setTipMode] = useState<keyof typeof tipGuides>('discover');
  const guide = tipGuides[tipMode];
  const tips = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(messages));
    } catch {}
  }, [messages]);

  async function submit(action: 'send' | 'create' | 'retry') {
    const create = action === 'create';
    const retry = action === 'retry';
    const text = retry ? '' : input.trim();
    const selectedResult = create && !text ? latestResult : undefined;
    if (active.current) return;
    if (!available || (create && dirty) || (retry && !canRetryReply)) return;
    const history: Message[] = text
      ? [...messages, { role: 'user', text }]
      : messages;
    if (!history.length || (action === 'send' && !text)) return;
    if (
      !create &&
      history.reduce((total, turn) => total + turn.text.length, 0) > 66000
    ) {
      setError(
        '대화가 길어졌습니다. 마지막 결과의 방식을 저장하거나 대화로 정한 일로 플로우를 만드세요.',
      );
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(create ? 'create' : 'send');
    setError('');
    follow.current = true;
    if (text) {
      setMessages(history);
      updateInput('');
    }
    try {
      if (create) {
        const clarifications = history.flatMap(({ role, text }) =>
          (text.match(/[\s\S]{1,500}/gu) ?? [])
            .filter((part) => part.trim())
            .map((part) => ({
              question:
                role === 'user'
                  ? '사용자가 말한 업무와 정정 사항'
                  : 'AI가 제안하거나 질문한 내용 (사용자 확정 전)',
              answer: part,
            })),
        );

        const result = await localJson(
          proposalResponseSchema,
          '/workflow-proposals',
          'POST',
          {
            mode: 'create',
            sources,
            harness: true,
            ...(selectedResult && { draftMethod: selectedResult.method }),
            request: selectedResult?.direct
              ? selectedResult.method.name
              : '아래 대화를 순서대로 읽고 사용자가 정한 업무를 Flow로 설계하세요. 나중에 정정한 내용이 우선입니다. 사용자가 수락하지 않은 AI 제안을 요구사항으로 간주하지 마세요.',
            ...(!selectedResult?.direct && { clarifications }),
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (result.kind === 'proposal') {
          try {
            sessionStorage.removeItem(key);
            sessionStorage.removeItem(draftKey);
          } catch {}
          apply(
            sources?.project
              ? { ...result.definition, project: sources.project }
              : result.definition,
            result.harness?.setup ?? [],
          );
          return;
        }
        setMessages([...history, { role: 'assistant', text: result.text }]);
      } else {
        const reply = await localJson(
          classifiedChatReplySchema.or(flowChatReplySchema),
          '/flow-chat',
          'POST',
          {
            sources,
            history: history.map(({ role, text }) => ({ role, text })),
            previousMethod:
              history.findLast((turn) => turn.result)?.result?.method ?? null,
            previousRule:
              history.findLast((turn) => turn.result)?.result?.rule ?? null,
          },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          const { answer, method } = reply;
          const info = 'route' in reply ? reply : undefined;

          const result =
            method && info?.route !== 'question'
              ? {
                  id: crypto.randomUUID(),
                  method,
                  direct: info?.route === 'document',
                  rule: info?.extraRule ?? undefined,
                }
              : undefined;
          setMessages([
            ...history,
            {
              role: 'assistant',
              text: answer,
              result,
              question: info?.route === 'question',
            },
          ]);
        }
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(e instanceof Error ? e.message : '다시 시도해 주세요.');
        if (text) {
          setMessages(messages);
          updateInput(input);
        }
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) {
        setBusy(null);
        requestAnimationFrame(() =>
          field.current?.focus({ preventScroll: true }),
        );
      }
    }
  }
  return (
    <section className={styles.chat} aria-label="Flow design chat">
      <div
        ref={thread}
        className={styles.thread}
        role="log"
        aria-label="Conversation"
        onScroll={(e) => {
          const log = e.currentTarget;
          follow.current =
            log.scrollHeight - log.clientHeight - log.scrollTop < 16;
        }}
      >
        {!messages.length && <h2>어떤 일을 반복하고 있나요?</h2>}
        {messages.map((m, i) =>
          m.result ? (
            <section key={i} className={styles.result} aria-label="Result">
              <MarkdownDocument text={m.text} view="preview" />
              {(m.result.saved || i === messages.length - 1) && (
                <footer className={styles.resultActions}>
                  <button
                    type="button"
                    className={styles.copy}
                    title="Copy Markdown"
                    aria-label={
                      copied === m.result.id ? 'Copied' : 'Copy Markdown'
                    }
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(m.text);
                        setCopied(m.result!.id);
                      } catch {
                        setError(
                          '복사할 수 없습니다. 문서를 선택해 직접 복사해 주세요.',
                        );
                      }
                    }}
                  >
                    {copied === m.result.id ? (
                      <Check size={16} />
                    ) : (
                      <Copy size={16} />
                    )}
                  </button>
                  <details>
                    <summary>재사용 지침 · {m.result.method.name}</summary>
                    <p>{m.result.method.instructions}</p>
                    {m.result.method.review && <p>결과 작성 후 사용자 검토</p>}
                  </details>
                  {m.result.direct && !m.result.saved && (
                    <ActionButton
                      emphasis="primary"
                      disabled={!!busy || opening || dirty}
                      onClick={() => setSaving(true)}
                    >
                      <Bookmark size={16} /> Save Flow
                    </ActionButton>
                  )}
                  {m.result.saved && (
                    <ActionButton
                      emphasis="primary"
                      disabled={!available || !!busy || opening || dirty}
                      onClick={() => void newInput(m.result!.id)}
                    >
                      <Plus size={16} /> New input
                    </ActionButton>
                  )}
                  {m.result.saved && (
                    <a href={'#/library/' + m.result.id}>Saved · v1</a>
                  )}
                </footer>
              )}
            </section>
          ) : (
            <p key={i} data-speaker={m.role}>
              <strong>{m.role === 'user' ? '나' : 'Workplot'}</strong>
              {m.text}
              {canRetryReply && !busy && i === messages.length - 1 && (
                <span className={styles.retry}>
                  <ActionButton
                    disabled={!available}
                    onClick={() => void submit('retry')}
                  >
                    Retry reply
                  </ActionButton>
                </span>
              )}
            </p>
          ),
        )}
      </div>
      <form
        ref={composer}
        onSubmit={(e) => {
          e.preventDefault();
          if (!e.currentTarget.querySelector('dialog[open]'))
            void submit('send');
        }}
      >
        <div className={styles.composer}>
          <ChatInput
            ref={field}
            aria-label="Message"
            placeholder={
              latestResult
                ? '이번에 고칠 점이나 다음에도 지킬 규칙을 적어 주세요…'
                : '매번 하는 일과 원하는 결과를 적거나 아래 예시를 골라 수정하세요.'
            }
            value={input}
            maxLength={8000}
            readOnly={!!busy}
            onChange={(event) => updateInput(event.target.value)}
            canSend={available && !busy && !!input.trim()}
          />
          <div className={styles.tools}>
            <SourcePicker
              reuse={(id, version) => void newInput(id, version, true)}
              entries={entries}
              value={selection}
              change={setSelection}
              disabled={!!busy}
            />
            <button
              aria-label="Tips"
              title="Tips"
              type="button"
              aria-haspopup="dialog"
              onClick={() => {
                setTipMode(
                  messages.some((message) => message.role === 'assistant')
                    ? 'refine'
                    : 'discover',
                );
                tips.current?.showModal();
              }}
            >
              <Lightbulb size={16} aria-hidden="true" /> <span>Tips</span>
            </button>
            {!messages.length && (
              <button
                type="button"
                aria-haspopup="dialog"
                disabled={!available || dirty}
                aria-label="Find a Flow"
                title="Find a Flow"
                onClick={findFlow}
              >
                <Search size={16} aria-hidden="true" /> <span>Find a Flow</span>
              </button>
            )}
          </div>
        </div>
        <small role="status">
          {busy === 'send' ? (
            '답변 작성 중…'
          ) : busy === 'create' ? (
            'Flow 초안 작성 중…'
          ) : dirty ? (
            'Editor의 편집 내용을 저장하면 새 초안을 만들 수 있습니다.'
          ) : !available ? (
            <>
              로컬 서버와 Codex 연결을 확인하세요.{' '}
              <a href="#/settings">Connection settings</a>
            </>
          ) : !messages.length &&
            !selection &&
            starters.some((item) => item.text === input) ? (
            '예시를 내 말로 고친 뒤 보내도 좋아요.'
          ) : !messages.length && !selection && !input.trim() ? (
            '폴더의 자료가 필요할 때만 프로젝트를 선택하세요.'
          ) : (
            ''
          )}
        </small>
        {error && <small role="alert">{error}</small>}
      </form>
      <footer className={styles.finish}>
        {!latestResult?.saved &&
          (!question || !!input.trim()) &&
          (messages.length > 0 || !!input.trim()) && (
            <button
              type="button"
              title={
                latestResult?.direct
                  ? 'Open the base method as a draft'
                  : 'Create a Flow draft in Editor'
              }
              className={
                latestResult?.direct || !messages.length
                  ? undefined
                  : styles.create
              }
              disabled={
                !!busy ||
                (!!latestResult?.direct && !!input.trim()) ||
                !available ||
                dirty ||
                (!input.trim() &&
                  !messages.some((message) => message.role === 'assistant'))
              }
              onClick={() => void submit('create')}
            >
              <Sparkles size={16} aria-hidden="true" />{' '}
              {latestResult?.direct ? 'Open Editor' : 'Create Flow'}
            </button>
          )}
        {latestResult?.saved && (
          <button
            type="button"
            disabled={!!busy || !!input}
            onClick={() => {
              setMessages([]);
              setSelection(undefined);

              setError('');
              field.current?.focus();
            }}
          >
            New chat
          </button>
        )}
      </footer>
      {!messages.length && !input && !busy && (
        <div className={styles.starters} role="group" aria-label="Examples">
          {linked.length > 0 && (
            <ProjectFlows
              entries={linked}
              disabled={opening || dirty || !available}
              onReuse={(item) => void newInput(item.id, item.version, true)}
              rows={rows}
              useNote={(note) => {
                updateInput(note);
                requestAnimationFrame(() => field.current?.focus());
              }}
            />
          )}
          {examples
            .slice(0, Math.max(1, 3 - linked.length))
            .map(({ icon: Icon, title, hint, text }) => (
              <button
                key={title}
                title="입력창에 예시 넣기"
                type="button"
                onClick={() => {
                  updateInput(text);
                  field.current?.focus();
                }}
              >
                <Icon size={17} aria-hidden="true" />
                {title}
                <span>{hint}</span>
                <ArrowUpLeft size={16} aria-hidden="true" />
              </button>
            ))}
        </div>
      )}
      {saving && latestResult && (
        <SaveMethod
          project={sources?.project}
          result={latestResult}
          close={() => setSaving(false)}
          saved={(method) => {
            setMessages((old) =>
              old.map((m) =>
                m.result?.id === latestResult.id
                  ? {
                      ...m,
                      result: { id: latestResult.id, method, saved: true },
                    }
                  : m,
              ),
            );
            setSaving(false);
          }}
        />
      )}
      <NativeDialog
        ref={tips}
        className={styles.tips}
        aria-labelledby="flow-tips-heading"
      >
        <header>
          <h2 id="flow-tips-heading">
            <Lightbulb size={18} aria-hidden="true" /> <span>Tips</span>
          </h2>
          <button
            type="button"
            aria-label="Close tips"
            onClick={() => tips.current?.close()}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div role="group" aria-label="Tip topic" className={styles.tipTopics}>
          <button
            type="button"
            aria-pressed={tipMode === 'discover'}
            onClick={() => setTipMode('discover')}
          >
            Find a task
          </button>
          <button
            type="button"
            aria-pressed={tipMode === 'refine'}
            onClick={() => setTipMode('refine')}
          >
            Shape a Flow
          </button>
        </div>
        <h3>{guide.title}</h3>
        <p>{guide.intro}</p>
        <p className={styles.tipHint}>
          문장을 고르면 입력창에서 내 말로 고칠 수 있어요.
        </p>
        {guide.examples.map(([label, text]) => (
          <button
            type="button"
            className={styles.example}
            key={label}
            disabled={
              !!busy || input.length + text.length + (input ? 1 : 0) > 8000
            }
            onClick={() => {
              updateInput(input ? input + '\n' + text : text);
              tips.current?.close();
              field.current?.focus({ preventScroll: true });
            }}
          >
            <strong>{label}</strong>
            <span>{text}</span>
          </button>
        ))}
      </NativeDialog>
    </section>
  );
}

function SaveMethod({
  project,
  result,
  close,
  saved,
}: {
  project?: string;
  result: NonNullable<Message['result']>;
  close: () => void;
  saved: (method: ChatMethod) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(result.method.name);
  const [instructions, setInstructions] = useState(result.method.instructions);
  const [review, setReview] = useState(result.method.review);
  const [include, setInclude] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const request = useRef(false);
  const method = chatMethodSchema.safeParse({
    name,
    instructions:
      instructions.trim() + (include && result.rule ? '\n' + result.rule : ''),
    review,
  });
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  async function save() {
    if (!method.success || request.current) return;
    request.current = true;
    setPending(true);
    setError('');
    try {
      const record = await localJson(
        workflowVersionSchema,
        '/flow-chat/methods/' + result.id,
        'PUT',
        { ...method.data, project },
      );
      if (record.id !== result.id) throw Error('저장 결과를 확인하세요.');
      saved(method.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장을 확인할 수 없습니다.');
      request.current = false;
      setPending(false);
    }
  }
  return (
    <NativeDialog
      ref={ref}
      className={styles.saveDialog}
      aria-labelledby="save-method-heading"
      onCancel={(event) => {
        if (pending) event.preventDefault();
      }}
      onClose={close}
    >
      <h2 id="save-method-heading">Save Flow</h2>
      {project && <p>프로젝트 분류 · {project}</p>}
      <p>
        다음 자료로 문서 한 건을 만듭니다. 이름과 지침에 이번 자료의 내용이 남아
        있지 않은지 확인하세요.
      </p>
      <label>
        Flow 이름
        <input
          value={name}
          maxLength={100}
          disabled={pending}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        다음에도 쓸 방법
        <textarea
          value={instructions}
          rows={5}
          maxLength={8000}
          disabled={pending}
          onChange={(e) => setInstructions(e.target.value)}
        />
      </label>
      {result.rule && (
        <label className={styles.option}>
          <input
            type="checkbox"
            checked={include}
            disabled={pending}
            onChange={(e) => setInclude(e.target.checked)}
          />
          <span>
            다음에도 이 수정 적용<small>{result.rule}</small>
          </span>
        </label>
      )}
      <label className={styles.option}>
        <input
          type="checkbox"
          checked={review}
          disabled={pending}
          onChange={(e) => setReview(e.target.checked)}
        />
        완료 전에 내가 결과 확인
      </label>
      {!method.success && (
        <p role="alert">
          이름과 지침을 입력하세요. 지침은 추가 규칙 포함 8,000자까지 저장할 수
          있습니다.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        <ActionButton disabled={pending} onClick={() => ref.current?.close()}>
          Cancel
        </ActionButton>
        <ActionButton
          emphasis="primary"
          disabled={pending || !method.success}
          onClick={() => void save()}
        >
          {pending ? 'Saving…' : 'Save'}
        </ActionButton>
      </footer>
    </NativeDialog>
  );
}
