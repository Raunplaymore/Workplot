import { useEffect, useRef, useState } from 'react';
import {
  flowEditChatResponseSchema,
  type DesignSkill,
  type WorkflowDefinition,
} from '@studio/contracts';
import { Sparkles } from 'lucide-react';
import { ActionButton } from './ActionButton';
import { ChatDialog, type ChatMessage } from './ChatDialog';
import { localJson, localRequest } from './local-request';
import { WorkflowComposer } from './WorkflowComposer';
import { WorkflowProposalPreview } from './WorkflowProposalPreview';
import styles from './EditorChat.module.css';

export function FlowChangeChat({
  base,
  apply,
  disabled,
  chatDisabled,
  selectedStep,
}: {
  base: WorkflowDefinition;
  disabled: boolean;
  chatDisabled: boolean;
  selectedStep?: { title: string; openChat: () => void };
  apply: (definition: WorkflowDefinition) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [skill, setSkill] = useState<DesignSkill | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [proposal, setProposal] = useState<{
    base: WorkflowDefinition;
    definition: WorkflowDefinition;
  } | null>(null);
  const [clarifying, setClarifying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const stale = proposal !== null && proposal.base !== base;
  useEffect(() => () => active.current?.abort(), []);

  async function send(text = value.trim()) {
    if (!text || active.current || chatDisabled) return;
    const controller = new AbortController();
    active.current = controller;
    const history: ChatMessage[] = [...messages, { role: 'user', text }];
    setMessages(history);
    setValue('');
    setBusy(true);
    setError('');
    try {
      const recent = history.slice(-12);
      if (disabled) {
        const response = await localRequest(
          '/editor-chat',
          'POST',
          {
            target: base.name + ' › Flow',
            context: JSON.stringify(base).slice(0, 12000),
            prompt: null,
            messages: recent,
          },
          controller.signal,
        );
        const { answer } = await response.json();
        if (!controller.signal.aborted) {
          setClarifying(false);
          setMessages([...history, { role: 'assistant', text: answer }]);
        }
        return;
      }
      const result = await localJson(
        flowEditChatResponseSchema,
        '/workflow-proposals',
        'POST',
        {
          request: text,
          definition: proposal && !stale ? proposal.definition : base,
          messages: recent,
          ...(skill && { designSkill: { id: skill.id, digest: skill.digest } }),
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setClarifying(result.kind === 'question');
      const reply =
        result.kind === 'proposal' ? '변경안을 준비했습니다.' : result.text;
      setMessages([...history, { role: 'assistant', text: reply }]);
      if (result.kind === 'proposal')
        setProposal({ base, definition: result.definition });
    } catch (cause) {
      if (!controller.signal.aborted) {
        setMessages(messages);
        setValue(text);
        setError(
          cause instanceof Error
            ? cause.message
            : '요청을 처리하지 못했습니다.',
        );
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <>
      <ActionButton
        aria-haspopup="dialog"
        disabled={chatDisabled}
        onClick={() => setOpen(true)}
      >
        <Sparkles size={16} aria-hidden="true" /> Ask AI
      </ActionButton>
      <ChatDialog
        title="Flow chat"
        target={base.name}
        open={open}
        close={() => setOpen(false)}
        messages={messages}
        busy={busy}
        composer={
          open ? (
            <WorkflowComposer
              base={base}
              disabled={disabled}
              busy={busy || chatDisabled}
              showSuggestion={!messages.length}
              value={value}
              change={setValue}
              skill={skill}
              selectSkill={setSkill}
              submit={(text) => void send(text)}
            />
          ) : null
        }
        error={error}
        action={
          selectedStep && (
            <ActionButton
              title={selectedStep.title}
              disabled={chatDisabled}
              onClick={() => {
                setOpen(false);
                selectedStep.openChat();
              }}
            >
              Ask about step
            </ActionButton>
          )
        }
      >
        {proposal && (
          <section className={styles.proposal} aria-label="Change proposal">
            <h3>Change proposal</h3>
            <WorkflowProposalPreview
              base={proposal.base}
              candidate={proposal.definition}
            />
            {stale && (
              <p role="status">
                현재 초안이 바뀌었습니다. 새 초안을 기준으로 다시 요청해 주세요.
              </p>
            )}
            <ActionButton
              emphasis="primary"
              disabled={busy || clarifying || stale || disabled}
              onClick={() => {
                apply(proposal.definition);
                setProposal(null);
                setMessages((history) => [
                  ...history,
                  {
                    role: 'assistant',
                    text: '편집 초안에 반영했습니다. Save를 누르면 새 버전으로 저장됩니다.',
                  },
                ]);
              }}
            >
              Apply to draft
            </ActionButton>
          </section>
        )}
      </ChatDialog>
    </>
  );
}
