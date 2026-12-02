import { useId, useState } from 'react';
import { Focus, PanelRight, RotateCcw, Settings, Type } from 'lucide-react';
import type { Viewport } from '@xyflow/react';
import { IconButton } from './IconButton';
import { RunDetailDialog } from './RunDetailDialog';
import styles from './EditorSettings.module.css';

const preferencesKey = 'workplot.editor.preferences';
const panelKey = 'workplot.editor.propertiesOpen';

export const editorPanelWidthKey = 'workplot.designPanelFraction';

export function resetEditorPanelWidth() {
  try {
    localStorage.removeItem(editorPanelWidthKey);
  } catch {
    /* Storage may be disabled. */
  }
}

export type EditorPreferences = {
  canvas: 'fit' | 'restore';
  properties: 'open' | 'collapsed' | 'remember';
  grid: boolean;
  prompt: 'small' | 'default' | 'large';
};

const defaults: EditorPreferences = {
  canvas: 'fit',
  properties: 'open',
  grid: true,
  prompt: 'default',
};

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Preferences still apply in the current tab. */
  }
}

export function loadEditorPreferences(): EditorPreferences {
  const saved = read<Partial<EditorPreferences>>(preferencesKey);
  return {
    canvas: saved?.canvas === 'restore' ? 'restore' : defaults.canvas,
    properties:
      saved?.properties === 'collapsed' || saved?.properties === 'remember'
        ? saved.properties
        : defaults.properties,
    grid: typeof saved?.grid === 'boolean' ? saved.grid : defaults.grid,
    prompt:
      saved?.prompt === 'small' || saved?.prompt === 'large'
        ? saved.prompt
        : defaults.prompt,
  };
}

export function persistEditorPreferences(preferences: EditorPreferences) {
  write(preferencesKey, preferences);
}

export function initialProperties(mode: EditorPreferences['properties']) {
  if (mode === 'remember') return read<boolean>(panelKey) !== false;
  return mode === 'open';
}

export function rememberProperties(open: boolean) {
  write(panelKey, open);
}

function viewportKey(flowId: string) {
  const layout = window.matchMedia('(max-width: 800px)').matches
    ? 'compact'
    : 'wide';
  return 'workplot.editor.viewport.' + flowId + '.' + layout;
}

export function restoreCanvas(flowId: string): Viewport | undefined {
  const saved = read<Viewport>(viewportKey(flowId));
  if (
    saved &&
    Number.isFinite(saved.x) &&
    Number.isFinite(saved.y) &&
    Number.isFinite(saved.zoom) &&
    saved.zoom >= 0.2 &&
    saved.zoom <= 2
  )
    return saved;
}

export function rememberCanvas(flowId: string, viewport: Viewport) {
  write(viewportKey(flowId), viewport);
}

function SettingChoices<T extends string>({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{
    value: T;
    label: string;
    accessibleName?: string;
    sample?: boolean;
  }>;
  change: (next: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className={styles.choices} aria-label={label}>
      {options.map((option) => (
        <label key={option.value} className={styles.choice}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            aria-label={option.accessibleName}
            onChange={() => change(option.value)}
          />
          <span className={styles.choiceSurface}>
            {option.sample && (
              <span
                className={styles.typeSample}
                data-size={option.value}
                aria-hidden="true"
              >
                Aa
              </span>
            )}
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function EditorSettings({
  preferences,
  change,
  resetWidth,
}: {
  preferences: EditorPreferences;
  change: (next: EditorPreferences) => void;
  resetWidth: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [widthReset, setWidthReset] = useState(false);
  return (
    <>
      <IconButton
        icon={Settings}
        label="Editor settings"
        className={styles.trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        alignTip="end"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setWidthReset(false);
          setOpen(true);
        }}
      />
      {open && (
        <RunDetailDialog
          title="Editor settings"
          compact
          close={() => setOpen(false)}
        >
          <div className={styles.settings}>
            <section className={styles.section} aria-label="Canvas">
              <header className={styles.sectionHeader}>
                <h3>
                  <Focus size={17} aria-hidden="true" /> Canvas
                </h3>
                <label className={styles.gridSwitch}>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label="Canvas grid"
                    checked={preferences.grid}
                    onChange={(event) =>
                      change({ ...preferences, grid: event.target.checked })
                    }
                  />
                  <span>Grid</span>
                  <span className={styles.track} aria-hidden="true" />
                </label>
              </header>
              <div className={styles.choiceRow}>
                <span className={styles.caption}>On open</span>
                <SettingChoices
                  label="Canvas on open"
                  value={preferences.canvas}
                  options={[
                    { value: 'fit', label: 'Fit to view' },
                    { value: 'restore', label: 'Restore last view' },
                  ]}
                  change={(canvas) => change({ ...preferences, canvas })}
                />
              </div>
            </section>
            <section className={styles.section} aria-label="Properties panel">
              <header className={styles.sectionHeader}>
                <h3>
                  <PanelRight size={17} aria-hidden="true" /> Properties panel
                </h3>
                <button
                  type="button"
                  className={styles.reset}
                  aria-label="Reset panel width"
                  onClick={() => {
                    resetWidth();
                    setWidthReset(true);
                  }}
                >
                  <RotateCcw size={15} aria-hidden="true" /> Reset width
                </button>
              </header>
              <SettingChoices
                label="Properties panel on open"
                value={preferences.properties}
                options={[
                  { value: 'open', label: 'Open' },
                  { value: 'collapsed', label: 'Collapsed' },
                  {
                    value: 'remember',
                    label: 'Remember',
                    accessibleName: 'Remember last state',
                  },
                ]}
                change={(properties) => change({ ...preferences, properties })}
              />
              {widthReset && (
                <p className={styles.resetStatus} role="status">
                  기본 너비로 돌아갔습니다.
                </p>
              )}
            </section>
            <section className={styles.section} aria-label="Prompt text size">
              <header className={styles.sectionHeader}>
                <h3>
                  <Type size={17} aria-hidden="true" /> Prompt text size
                </h3>
              </header>
              <SettingChoices
                label="Prompt text size"
                value={preferences.prompt}
                options={[
                  { value: 'small', label: 'Small', sample: true },
                  { value: 'default', label: 'Default', sample: true },
                  { value: 'large', label: 'Large', sample: true },
                ]}
                change={(prompt) => change({ ...preferences, prompt })}
              />
            </section>
          </div>
        </RunDetailDialog>
      )}
    </>
  );
}
