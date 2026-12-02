import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { CodeXml, FileText } from 'lucide-react';
import { IconButton } from './IconButton';
import { ActionButton } from './ActionButton';
import { documentMatch } from './RunLookup';
import { RunDocumentToolbar } from './RunDocumentToolbar';
import { MarkdownDocument } from './MarkdownDocument';
import styles from './RunDocumentReader.module.css';

export function RunDocumentReader({
  runId,
  file,
  text,
  searchMatch,
  heading,
  tools,
  onReview,
  children,
  handoff,
}: {
  runId?: string;
  file: string;
  text: string;
  searchMatch?: { query: string };
  heading: Ref<HTMLHeadingElement>;
  tools: ReactNode;
  onReview?: () => void;
  children: ReactNode;
  handoff?: ReactNode;
}) {
  const [source, setSource] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const triedSource = useRef<{ query: string }>(undefined);
  const fileHeading = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!searchMatch) return;
    if (!searchMatch.query) {
      const frame = requestAnimationFrame(() =>
        fileHeading.current?.querySelector('h2')?.focus(),
      );
      return () => cancelAnimationFrame(frame);
    }
    const root = content.current?.querySelector(
      '[data-markdown-body], [data-markdown-source]',
    );
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes: { node: Node; start: number; end: number }[] = [];
    let plain = '';
    let node = walker.nextNode();
    while (node) {
      const start = plain.length;
      plain += node.textContent ?? '';
      nodes.push({ node, start, end: plain.length });
      node = walker.nextNode();
    }
    const match = documentMatch(plain, searchMatch.query);
    if (!match) {
      if (!source && triedSource.current !== searchMatch) {
        triedSource.current = searchMatch;
        setSource(true);
      }
      return;
    }
    const endIndex = match.index + match[0].length;
    const first = nodes.find((entry) => entry.end > match.index);
    const last = nodes.find((entry) => entry.end >= endIndex);
    if (!first || !last) return;
    const range = new Range();
    range.setStart(first.node, match.index - first.start);
    range.setEnd(last.node, endIndex - last.start);
    CSS.highlights?.set('workplot-document-match', new Highlight(range));
    const frame = requestAnimationFrame(() => {
      fileHeading.current?.querySelector('h2')?.focus({ preventScroll: true });
      first.node.parentElement?.scrollIntoView({ block: 'center' });
    });
    return () => {
      cancelAnimationFrame(frame);
      CSS.highlights?.delete('workplot-document-match');
    };
  }, [searchMatch, source, text]);
  const body = useId();
  const title = useId();
  return (
    <section className={styles.reader} aria-labelledby={title}>
      <RunDocumentToolbar
        key={text}
        runId={runId}
        file={file}
        text={text}
        name={
          <div className={styles.file} ref={fileHeading}>
            <FileText size={16} aria-hidden="true" />
            <h2 id={title} ref={heading} tabIndex={-1} title={file}>
              {file}
            </h2>
          </div>
        }
      >
        <IconButton
          icon={CodeXml}
          label="View source"
          aria-pressed={source}
          aria-controls={body}
          alignTip="end"
          onClick={() => setSource(!source)}
        />
        {tools}
        {onReview && (
          <ActionButton onClick={onReview}>Go to review</ActionButton>
        )}
      </RunDocumentToolbar>
      <div id={body} className={styles.content} ref={content}>
        {!source && children}
        <MarkdownDocument text={text} view={source ? 'source' : 'preview'} />
      </div>
      {handoff && <footer className={styles.handoff}>{handoff}</footer>}
    </section>
  );
}
