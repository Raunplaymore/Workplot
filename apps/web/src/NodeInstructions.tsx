import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Maximize } from 'lucide-react';
import { WorkspaceDialogSurface } from './WorkspaceDialogSurface';
import { ActionButton } from './ActionButton';
import { localRequest } from './local-request';
import styles from './WorkflowStudio.module.css';

export function NodeInstructions({
  title,
  context,
  draftKey,
  value,
  change,
  available,
  actions,
}: {
  title: string;
  context: string;
  draftKey: string;
  value: string;
  change: (text: string) => void;
  available: boolean;
  actions: ReactNode;
}) {
  const [refining, setRefining] = useState(false);
  const refineId = useId();
  const key = 'workplot.refine.' + draftKey;
  const [request, setRequest] = useState(
    () => sessionStorage.getItem(key) ?? '',
  );
  useEffect(() => {
    if (request) sessionStorage.setItem(key, request);
    else sessionStorage.removeItem(key);
  }, [key, request]);
  const [proposal, setProposal] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    setProposal('');
    setPending(false);
    setError('');
    return () => active.current?.abort();
  }, [value, title, context]);
  async function ask() {
    if (pending || !request.trim()) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError('');
    try {
      const response = await localRequest(
        '/node-instructions',
        'POST',
        {
          title,
          context,
          instructions: proposal || value,
          request: request.trim(),
        },
        controller.signal,
      );
      const result = await response.json();
      if (!controller.signal.aborted) {
        setProposal(result.instructions);
        setRequest('');
      }
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : '제안 요청 실패');
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }
  const prompt = (
    <textarea
      aria-label="Prompt"
      placeholder="AI가 어떤 자료로 무엇을 하고, 어떤 결과를 내야 하는지 적어 주세요."
      rows={5}
      maxLength={8000}
      value={value}
      onChange={(e) => change(e.target.value)}
    />
  );
  return (
    <div className={styles.promptEditor}>
      <Dialog.Root>
        <Dialog.Trigger
          className={styles.expandPrompt}
          aria-label="Expand instructions"
          title="Expand instructions"
        >
          <Maximize size={16} aria-hidden="true" />
        </Dialog.Trigger>
        <WorkspaceDialogSurface title={'Prompt · ' + title}>
          <div className={styles.expandedPrompt}>{prompt}</div>
        </WorkspaceDialogSurface>
      </Dialog.Root>
      <label>{prompt}</label>
      <div className={styles.promptActions}>
        <ActionButton
          aria-expanded={refining}
          aria-controls={refineId}
          onClick={() => setRefining(!refining)}
        >
          Refine
        </ActionButton>
        {actions}
      </div>
      <div id={refineId} className={styles.refinePanel} hidden={!refining}>
        {proposal && (
          <label>
            AI 수정안
            <textarea rows={7} readOnly value={proposal} />
          </label>
        )}
        <label>
          AI에게 지침 수정 요청
          <textarea
            rows={2}
            maxLength={2000}
            value={request}
            disabled={pending}
            onChange={(e) => setRequest(e.target.value)}
            placeholder={
              proposal
                ? '수정안에서 더 바꿀 점'
                : '이 역할에서 보완할 점을 적어 주세요'
            }
          />
        </label>
        <button
          type="button"
          disabled={!available || pending || !request.trim()}
          onClick={() => void ask()}
        >
          {pending ? 'Drafting…' : 'Request revision'}
        </button>
        {proposal && (
          <>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                change(proposal);
                setProposal('');
                setRequest('');
              }}
            >
              Apply to instructions
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setProposal('');
                setRequest('');
              }}
            >
              Discard proposal
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  );
}
