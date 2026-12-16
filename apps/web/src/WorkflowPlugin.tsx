import { NativeDialog } from './NativeDialog';
import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Workflow, X } from 'lucide-react';
import { RunDetailDialog } from './RunDetailDialog';
import { IconButton } from './IconButton';
import { ActionMenu, ActionMenuButton, type MenuPosition } from './ActionMenu';
import {
  insertPlugin,
  orderedSteps,
  pluginDefinition,
  requiredInputFields,
  workflowVersionSchema,
  writableStep,
  type WorkflowVersion,
} from '@studio/contracts';
import { localRequest } from './local-request';
import { downloadWorkflow } from './WorkflowPackage';
import styles from './WorkflowPackage.module.css';

type Props = {
  flow: WorkflowVersion;
  targets: { id: string; name: string }[];
  saved: (flow: WorkflowVersion) => Promise<void>;
};

export function WorkflowExport({
  flow,
  saved,
  close,
}: Pick<Props, 'flow' | 'saved'> & { close: () => void }) {
  const [configuring, setConfiguring] = useState(false);
  const [prepared, setPrepared] = useState<WorkflowVersion | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function download(version: WorkflowVersion, select: boolean) {
    setBusy(true);
    setError('');
    try {
      await downloadWorkflow({ ...version, name: version.definition.name });
      if (select) await saved(version);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : '파일을 내보내지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }
  if (configuring && flow.definition.plugin)
    return (
      <RunDetailDialog
        title="Export plugin"
        close={() => {
          if (!busy) close();
        }}
      >
        <h3>
          {flow.definition.name} · v{flow.version}
        </h3>
        <dl>
          <dt>Input</dt>
          <dd>{flow.definition.plugin.input}</dd>
          <dt>Output</dt>
          <dd>{flow.definition.plugin.output}</dd>
        </dl>
        <ol>
          {orderedSteps(flow.definition).map((step) => (
            <li key={step.id}>
              {step.title} ·{' '}
              {step.kind === 'review'
                ? 'Approval'
                : writableStep(step, orderedSteps(flow.definition))
                  ? 'Workspace write'
                  : 'Read only'}
            </li>
          ))}
        </ol>
        <button disabled={busy} onClick={() => void download(flow, false)}>
          Download plugin
        </button>
        {error && <p role="alert">{error}</p>}
      </RunDetailDialog>
    );
  if (configuring && !prepared)
    return (
      <PluginDialog
        mode="build"
        flow={flow}
        targets={[]}
        saved={async (plugin) => {
          setPrepared(plugin);
          await download(plugin, true);
        }}
        close={() => setConfiguring(false)}
        exporting
      />
    );
  return (
    <RunDetailDialog
      title="Export"
      close={() => {
        if (!busy) close();
      }}
    >
      <p>
        {(prepared ?? flow).definition.name} · v{(prepared ?? flow).version}
      </p>
      <div className={styles.actions}>
        {!prepared && (
          <button disabled={busy} onClick={() => void download(flow, false)}>
            Flow JSON
          </button>
        )}
        <button
          disabled={busy}
          onClick={() =>
            prepared ? void download(prepared, true) : setConfiguring(true)
          }
        >
          {prepared ? 'Download plugin' : 'Plugin'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </RunDetailDialog>
  );
}

export function PluginActions({
  flow,
  targets,
  saved,
  editSteps,
}: Props & {
  editSteps?: () => void;
}) {
  const [menu, setMenu] = useState<MenuPosition | null>(null);
  const [mode, setMode] = useState<'build' | 'link' | null>(null);
  return (
    <div className={styles.actions}>
      <IconButton
        icon={Workflow}
        label="Connect to flow"
        touchLabel="Connect"
        className={styles.linkAction}
        aria-haspopup="dialog"
        onClick={() => setMode('link')}
      />
      <ActionMenuButton
        label="Plugin actions"
        expanded={!!menu}
        change={setMenu}
      />
      {menu && (
        <ActionMenu
          label="Plugin actions"
          position={menu}
          close={() => setMenu(null)}
          items={[
            {
              label: 'Edit plugin details',
              action: () => setMode('build'),
            },
            {
              label: 'Edit flow steps',
              disabled: !editSteps,
              action: () => editSteps?.(),
            },
          ]}
        />
      )}
      {mode && (
        <PluginDialog
          mode={mode}
          flow={flow}
          targets={targets}
          saved={saved}
          close={() => setMode(null)}
        />
      )}
    </div>
  );
}

function PluginDialog({
  exporting = false,
  mode,
  flow,
  targets,
  saved,
  close,
}: Props & { exporting?: boolean; mode: 'build' | 'link'; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const steps = orderedSteps(flow.definition);
  const original = flow.definition.plugin;
  const boundary = steps.findIndex((s) =>
    s.kind === 'task' ? !!s.workflowRef : !!s.startNextSession,
  );
  const standalone = boundary < 0 ? steps : steps.slice(0, boundary);
  const ends = standalone.filter(
    (s, i) => s.kind === 'task' || standalone[i - 1]?.kind === 'task',
  );
  const defaultEnd = original
    ? ends.at(-1)
    : (ends.find((s) => s.kind === 'review') ?? ends.at(-1));
  const [end, setEnd] = useState(defaultEnd?.id ?? '');
  const [name, setName] = useState(
    original
      ? flow.definition.name
      : flow.definition.name.slice(0, 90) + ' plugin',
  );
  const [input, setInput] = useState(
    original?.input ?? requiredInputFields(flow.definition).join(', '),
  );
  const [output, setOutput] = useState(original?.output ?? '');
  const [sample, setSample] = useState(original?.sample ?? '');
  const [target, setTarget] = useState('');
  const [parent, setParent] = useState<WorkflowVersion | null>(null);
  const [before, setBefore] = useState('');
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (!target) return;
    const c = new AbortController();
    void localRequest('/workflows/' + target, 'GET', undefined, c.signal)
      .then((r) => r.json())
      .then((data) => {
        if (c.signal.aborted) return;
        const p = workflowVersionSchema.parse(data);
        setParent(p);
        setBefore(
          orderedSteps(p.definition).find((s) => s.kind === 'task')?.id ?? '',
        );
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [target]);
  const parentSteps = parent ? orderedSteps(parent.definition) : [];
  const destinationIndex = parentSteps.findIndex((step) => step.id === before);
  const destination = parentSteps[destinationIndex];
  const previous = parentSteps[destinationIndex - 1];
  const scope = steps.slice(0, steps.findIndex((s) => s.id === end) + 1);
  const ready =
    mode === 'link'
      ? parent?.id === target && !!before
      : !!(
          end &&
          name.trim() &&
          input.trim() &&
          output.trim() &&
          scope[0]?.kind === 'task'
        );
  async function save() {
    if (!ready || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      let response;
      if (mode === 'link' && parent) {
        const definition = insertPlugin(
          parent.definition,
          flow,
          before,
          'plugin-' + crypto.randomUUID(),
        );
        response = await localRequest('/workflows/' + parent.id, 'PUT', {
          baseVersion: parent.version,
          definition,
        });
      } else {
        const descriptor = { input, output, ...(sample.trim() && { sample }) };
        const definition = pluginDefinition(
          flow.definition,
          end,
          name,
          descriptor,
        );
        response = original
          ? await localRequest('/workflows/' + flow.id, 'PUT', {
              baseVersion: flow.version,
              definition: { ...flow.definition, ...definition },
            })
          : await localRequest('/workflows', 'POST', definition);
      }
      await saved(workflowVersionSchema.parse(await response.json()));
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했습니다.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function dismiss() {
    dialog.current?.close();
    close();
  }
  const title =
    mode === 'link'
      ? 'Connect to flow'
      : original
        ? 'Edit plugin'
        : exporting
          ? 'Export plugin'
          : 'Create plugin';
  return createPortal(
    <NativeDialog
      className={styles.dialog}
      ref={dialog}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!pending.current) dismiss();
      }}
    >
      <header>
        <h2>{title}</h2>
        <IconButton
          icon={X}
          label="Close"
          alignTip="end"
          disabled={busy}
          onClick={dismiss}
        />
      </header>
      <div className={styles.content}>
        <small>
          {flow.definition.name} · v{flow.version}
        </small>
        {mode === 'build' ? (
          <>
            <label className={styles.field}>
              Plugin name
              <input
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              Include through
              <select value={end} onChange={(e) => setEnd(e.target.value)}>
                {ends.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              Expected input
              <input
                required
                maxLength={500}
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              Returned document
              <input
                required
                maxLength={500}
                value={output}
                onChange={(e) => setOutput(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              Shareable sample (optional)
              <textarea
                rows={2}
                maxLength={2000}
                value={sample}
                onChange={(e) => setSample(e.target.value)}
              />
            </label>
            <p>
              단계 지침, 질문, 직접 입력한 예시가 파일에 포함됩니다. 공유할
              문구를 확인하세요. 실행 기록과 저장된 입력 자료, 프로젝트 폴더는
              제외됩니다.
            </p>
            {scope[0]?.kind !== 'task' && (
              <p role="alert">작업 단계로 시작하는 구간이 필요합니다.</p>
            )}
            <ol className={styles.inspect}>
              {scope.map((s) => (
                <li key={s.id}>
                  <strong>{s.title}</strong>
                  {s.kind === 'review' ? (
                    ' · Approval'
                  ) : (
                    <details>
                      <summary>Instructions &amp; access</summary>
                      <p>{s.instructions}</p>
                      {s.questionSet?.map((f, i) => (
                        <p key={i}>
                          {f.prompt}
                          {f.choices && ' · ' + f.choices.join(' / ')}
                        </p>
                      ))}
                      <small>
                        {[
                          s.agent === 'claude'
                            ? 'Claude Code'
                            : s.agent === 'unassigned'
                              ? 'Unassigned'
                              : 'Codex',
                          s.tool,
                          s.codexSkill?.title,
                          s.skill !== 'none' && s.skill,
                          writableStep(s, steps)
                            ? 'Workspace write'
                            : 'Read only',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </details>
                  )}
                </li>
              ))}
            </ol>
          </>
        ) : (
          <>
            {targets.every((x) => x.id === flow.id) && (
              <p role="status">연결할 플로우를 Flows에 먼저 저장하세요.</p>
            )}
            <label className={styles.field}>
              Destination flow
              <select
                value={target}
                onChange={(e) => {
                  setError('');
                  setParent(null);
                  setBefore('');
                  setTarget(e.target.value);
                }}
              >
                <option value="">Select a flow</option>
                {targets
                  .filter((x) => x.id !== flow.id)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </select>
            </label>
            {parent?.definition.plugin ? (
              <p role="alert">플러그인을 받을 일반 플로우를 선택하세요.</p>
            ) : (
              parent && (
                <label className={styles.field}>
                  Send result to
                  <select
                    value={before}
                    onChange={(e) => setBefore(e.target.value)}
                  >
                    {parentSteps
                      .filter((s) => s.kind === 'task')
                      .map((s) => (
                        <option value={s.id} key={s.id}>
                          {s.title}
                        </option>
                      ))}
                  </select>
                </label>
              )
            )}
            {parent && destination && !parent.definition.plugin && (
              <section
                className={styles.wirePreview}
                aria-label="Connection preview"
              >
                <dl>
                  <dt>Before · v{parent.version}</dt>
                  <dd>
                    {previous?.title ?? 'Start'}{' '}
                    <span aria-hidden="true">→</span> {destination.title}
                  </dd>
                  <dt>After · v{parent.version + 1} · 다음 새 실행부터</dt>
                  <dd>
                    {previous?.title ?? 'Start'}{' '}
                    <span aria-hidden="true">→</span>{' '}
                    <strong>
                      {flow.definition.name} · v{flow.version}
                    </strong>{' '}
                    <span aria-hidden="true">→</span> {destination.title}
                  </dd>
                </dl>
                <p>
                  {steps.at(-1)?.kind === 'review'
                    ? '승인 후 전달'
                    : '전달할 문서'}{' '}
                  · {original?.output}
                </p>
              </section>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer>
        <button
          disabled={
            !ready || busy || (mode === 'link' && !!parent?.definition.plugin)
          }
          onClick={() => void save()}
        >
          {mode === 'link' || original
            ? 'Save new version'
            : exporting
              ? 'Save and export plugin'
              : 'Save plugin'}
        </button>
      </footer>
    </NativeDialog>,
    document.body,
  );
}
