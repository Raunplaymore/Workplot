import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, Lightbulb, Sparkles, X } from 'lucide-react';
import {
  proposalResponseSchema,
  type WorkflowDefinition,
} from '@studio/contracts';
import { ActionButton } from './ActionButton';
import { localRequest } from './local-request';
import styles from './NewFlowChat.module.css';

type Message = { role: 'user' | 'assistant'; text: string };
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
      [
        'Organize notes',
        '회의가 끝날 때마다 메모를 다시 읽어. 결정한 일과 아직 답이 없는 질문을 나눠서 다음 회의에 가져갈 목록을 만들고 싶어.',
      ],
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
          typeof m.text === 'string',
      )
    )
      return items;
  } catch {
    /* Storage can be unavailable. */
  }
  return [];
}

export function NewFlowChat({
  available,
  dirty,
  apply,
}: {
  available: boolean;
  dirty: boolean;
  apply: (draft: WorkflowDefinition) => void;
}) {
  const [messages, setMessages] = useState(restore);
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
    } catch {
      /* Keep the composer usable without tab storage. */
    }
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
    } catch {
      /* Keep working in memory. */
    }
  }, [messages]);

  async function submit(action: 'send' | 'create' | 'retry') {
    const create = action === 'create';
    const retry = action === 'retry';
    if (
      active.current ||
      !available ||
      (create && dirty) ||
      (retry && !canRetryReply)
    )
      return;
    const text = retry ? '' : input.trim();
    const history: Message[] = text
      ? [...messages, { role: 'user', text }]
      : messages;
    if (!history.length || (action === 'send' && !text)) return;
    const previous = JSON.stringify(history.slice(0, -1));
    if (previous.length > 58000 && !create) {
      setError(
        '대화가 길어졌습니다. 지금까지의 내용으로 Flow 초안을 만들 수 있습니다.',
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
        const response = await localRequest(
          '/workflow-proposals',
          'POST',
          {
            mode: 'create',
            request:
              '아래 대화를 순서대로 읽고 사용자가 정한 업무를 Flow로 설계하세요. 나중에 정정한 내용이 우선입니다. 사용자가 수락하지 않은 AI 제안을 요구사항으로 간주하지 마세요.',
            clarifications,
          },
          controller.signal,
        );
        const result = proposalResponseSchema.parse(await response.json());
        if (controller.signal.aborted) return;
        if (result.kind === 'proposal') {
          try {
            sessionStorage.removeItem(key);
            sessionStorage.removeItem(draftKey);
          } catch {
            /* The draft can still open without browser storage. */
          }
          apply(result.definition);
          return;
        }
        setMessages([...history, { role: 'assistant', text: result.text }]);
      } else {
        const response = await localRequest(
          '/editor-chat',
          'POST',
          {
            target:
              '새 Flow 설계 대화. 반복할 일과 원하는 결과를 이해하고 필요한 경우에만 한 번에 한 가지를 물으세요. 이미 정한 내용을 되묻지 말고 사용자 정정을 반영하세요. 충분하면 합의한 방식을 짧게 정리하세요.',
            context: previous,
            prompt: null,
            messages: history.slice(-1),
          },
          controller.signal,
        );
        const result = await response.json();
        if (!controller.signal.aborted)
          setMessages([...history, { role: 'assistant', text: result.answer }]);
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
        {!messages.length && (
          <h2>어떤 일을 매번 AI에게 다시 설명하고 있나요?</h2>
        )}
        {messages.map((m, i) => (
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
        ))}
      </div>
      <form
        ref={composer}
        onSubmit={(e) => {
          e.preventDefault();
          void submit('send');
        }}
      >
        <div className={styles.inputBox}>
          <textarea
            ref={field}
            aria-label="Message"
            placeholder="반복하고 싶은 일을 이야기해 주세요…"
            value={input}
            maxLength={8000}
            readOnly={!!busy}
            onChange={(e) => updateInput(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void submit('send');
              }
            }}
          />
          <button
            className={styles.send}
            type="submit"
            aria-label="Send message"
            title="Send message"
            disabled={!available || !!busy || !input.trim()}
          >
            <ArrowUp size={18} />
          </button>
        </div>
        <small role="status">
          {busy === 'send'
            ? '답변 작성 중…'
            : busy === 'create'
              ? 'Flow 초안 작성 중…'
              : dirty
                ? 'Editor의 편집 내용을 저장하면 새 초안을 만들 수 있습니다.'
                : !available
                  ? '대화하려면 로컬 서버와 Codex 연결을 확인하세요.'
                  : ''}
        </small>
        {error && <small role="alert">{error}</small>}
      </form>
      <footer className={styles.finish}>
        <button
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
          <Lightbulb size={16} aria-hidden="true" /> Tips
        </button>
        {messages.some((message) => message.role === 'assistant') && (
          <button
            type="button"
            disabled={!available || !!busy || dirty}
            onClick={() => void submit('create')}
          >
            <Sparkles size={16} aria-hidden="true" /> Create Flow
          </button>
        )}
      </footer>
      <dialog
        ref={tips}
        className={styles.tips}
        aria-labelledby="flow-tips-heading"
      >
        <header>
          <h2 id="flow-tips-heading">
            <Lightbulb size={18} aria-hidden="true" /> Tips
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
      </dialog>
    </section>
  );
}
