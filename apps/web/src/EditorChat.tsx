import { useEffect, useRef, useState } from 'react';
import { localRequest } from './local-request';
import { ActionButton } from './ActionButton';
import { ChatDialog, type ChatMessage } from './ChatDialog';
import styles from './EditorChat.module.css';

export type ChatTarget = {
  key: string;
  label: string;
  context: string;
  prompt: string | null;
  stepId?: string;
  file?: string;
  sessions?: { id: string; runNumber: number }[];
};
export function EditorChat({
  target,
  open,
  openFlow,
  close,
  apply,
  currentPrompt,
}: {
  target: ChatTarget;
  open: boolean;
  openFlow: () => void;
  close: () => void;
  currentPrompt: string | null;
  apply: (value: string) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [request, setRequest] = useState('');
  const [proposal, setProposal] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [base, setBase] = useState(target.prompt);
  const controller = useRef<AbortController | null>(null);
  const title = target.file
    ? 'Document chat'
    : target.stepId
      ? 'Step chat'
      : 'Flow chat';
  useEffect(() => () => controller.current?.abort(), []);
  async function send() {
    const text = request.trim();
    if (!text || controller.current) return;
    const ac = new AbortController();
    controller.current = ac;
    setBusy(true);
    setError('');
    const history: ChatMessage[] = [...messages, { role: 'user', text }];
    try {
      const records = await Promise.all(
        (target.sessions ?? []).map(async (session) => {
          const path =
            '/runs/' +
            session.id +
            '/results/' +
            encodeURIComponent(target.file!);
          const [doc, origin] = await Promise.all([
            localRequest(path, 'GET', undefined, ac.signal).then((r) =>
              r.text(),
            ),
            localRequest(path + '/prompt-origin', 'GET', undefined, ac.signal)
              .then((r) => r.json())
              .catch(() => null),
          ]);
          return {
            session: session.runNumber,
            run: session.id,
            file: target.file,
            document: doc.slice(0, 8000),
            truncated: doc.length > 8000,
            generatingPrompt:
              origin?.instructions?.slice(0, 8000) ?? '생성 지침 미확인',
          };
        }),
      );
      const result = await (
        await localRequest(
          '/editor-chat',
          'POST',
          {
            target: target.label,
            context: JSON.stringify({
              wire: target.context,
              records,
              previousProposal: proposal,
            }),
            prompt: currentPrompt,
            messages: history.slice(-12),
          },
          ac.signal,
        )
      ).json();
      if (ac.signal.aborted) return;
      setBase(currentPrompt);
      setMessages([...history, { role: 'assistant', text: result.answer }]);
      setProposal(result.replacement);
      setRequest('');
    } catch (e) {
      if (!ac.signal.aborted)
        setError(e instanceof Error ? e.message : '요청 실패');
    } finally {
      controller.current = null;
      if (!ac.signal.aborted) setBusy(false);
    }
  }
  return (
    <ChatDialog
      title={title}
      target={target.label}
      open={open}
      switchScope={title === 'Step chat' ? openFlow : undefined}
      close={close}
      messages={messages}
      value={request}
      change={setRequest}
      send={() => void send()}
      busy={busy}
      error={error}
    >
      {proposal && (
        <section className={styles.proposal}>
          <strong>Prompt revision</strong>
          <details>
            <summary>Current prompt</summary>
            <pre>{base}</pre>
          </details>
          <pre>{proposal}</pre>
          <ActionButton
            emphasis="primary"
            disabled={busy || currentPrompt !== base}
            onClick={() => {
              apply(proposal);
              setMessages((prev) => [
                ...prev,
                { role: 'assistant', text: '편집 초안에 반영했습니다.' },
              ]);
              setProposal('');
            }}
          >
            Apply to draft
          </ActionButton>
          {currentPrompt !== base && (
            <p>단계가 변경되었습니다. 현재 지침으로 다시 요청하세요.</p>
          )}
        </section>
      )}
    </ChatDialog>
  );
}
