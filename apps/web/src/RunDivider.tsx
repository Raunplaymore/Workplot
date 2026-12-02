import { useLayoutEffect, useRef, useState } from 'react';
import { editorPanelWidthKey } from './EditorSettings';
import styles from './WorkflowStudio.module.css';

const minDocumentWidth = 168;
const maxDocumentWidth = 328;

function preference(storageKey: string, defaultSize: number, pixels: boolean) {
  try {
    const n = Number(localStorage.getItem(storageKey));
    if (
      pixels ? n >= minDocumentWidth && n <= maxDocumentWidth : n > 0 && n < 1
    )
      return n;
  } catch {
    /* Storage is optional. */
  }
  return defaultSize;
}

const panels = {
  editor: {
    defaultSize: 0.4,
    storageKey: editorPanelWidthKey,
    property: '--design-panel-width',
    label: '와이어와 속성 패널 사이 너비 조절',
    controls: 'workflow-wire-canvas',
    section: '와이어',
    minLeft: 300,
    minRight: 320,
  },
  details: {
    defaultSize: 0.32,
    storageKey: 'workplot.runDetailFraction',
    property: '--run-detail-width',
    label: '문서와 실행 상세 사이 너비 조절',
    controls: 'run-documents',
    section: '문서',
    minLeft: 300,
    minRight: 260,
  },
  documents: {
    defaultSize: 224,
    storageKey: 'workplot.documentPanelWidth',
    property: '--run-document-width',
    label: '문서 탐색과 본문 사이 너비 조절',
    controls: 'run-document-browser',
    section: '문서 탐색',
    minLeft: minDocumentWidth,
    minRight: 380,
  },
};

export function RunDivider({
  panel = 'details',
}: { panel?: keyof typeof panels } = {}) {
  const {
    defaultSize,
    storageKey,
    property,
    label,
    controls,
    section,
    minLeft,
    minRight,
  } = panels[panel];
  const documents = panel === 'documents';
  const divider = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; offset: number } | null>(null);
  const [size, setSize] = useState(() =>
    preference(storageKey, defaultSize, documents),
  );
  const [width, setWidth] = useState(0);
  const gap = 12;
  const available = width - gap - minRight;
  const maxLeft = Math.max(
    minLeft,
    documents ? Math.min(maxDocumentWidth, available) : available,
  );
  const clamp = (n: number) => Math.min(maxLeft, Math.max(minLeft, n));
  const left = clamp(Math.round(documents ? size : width * (1 - size) - gap));
  const panelWidth = documents ? left : width - left - gap;
  useLayoutEffect(() => {
    const root = divider.current?.parentElement;
    if (!root) return;
    const measure = () => setWidth(root.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const root = divider.current?.parentElement;
    if (width && root) root.style.setProperty(property, panelWidth + 'px');
  }, [width, panelWidth, property]);
  function setting(leftWidth: number) {
    const clamped = clamp(leftWidth);
    return documents ? clamped : (width - gap - clamped) / width;
  }
  function change(leftWidth: number) {
    if (width) setSize(setting(leftWidth));
  }
  function remember(nextSize: number) {
    try {
      localStorage.setItem(storageKey, String(nextSize));
    } catch {
      /* private mode */
    }
  }
  function moveAndSave(n: number) {
    change(n);
    if (width) remember(setting(n));
  }
  return (
    <div
      ref={divider}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      aria-valuemin={minLeft}
      aria-valuemax={maxLeft}
      aria-valuenow={left}
      aria-valuetext={section + ' ' + left + 'px'}
      className={styles.runDivider}
      title="드래그 또는 ← → 키로 너비 조절 · 두 번 클릭해 초기화"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        drag.current = {
          pointer: e.pointerId,
          offset: e.clientX - e.currentTarget.getBoundingClientRect().left,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus({ preventScroll: true });
      }}
      onPointerMove={(e) => {
        if (drag.current?.pointer === e.pointerId)
          change(
            e.clientX -
              e.currentTarget.parentElement!.getBoundingClientRect().left -
              drag.current.offset,
          );
      }}
      onPointerUp={(e) => {
        if (drag.current?.pointer !== e.pointerId) return;
        moveAndSave(
          e.clientX -
            e.currentTarget.parentElement!.getBoundingClientRect().left -
            drag.current.offset,
        );
        drag.current = null;
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onDoubleClick={() => {
        setSize(defaultSize);
        remember(defaultSize);
      }}
      onKeyDown={(e) => {
        const delta = e.shiftKey ? 80 : 24;
        const positions: Record<string, number> = {
          ArrowLeft: left - delta,
          ArrowRight: left + delta,
          Home: minLeft,
          End: maxLeft,
        };
        if (e.key in positions) {
          e.preventDefault();
          moveAndSave(positions[e.key]!);
        }
      }}
    />
  );
}
