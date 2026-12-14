import type { ReviewPattern } from '@studio/contracts';

const patterns: Record<ReviewPattern, RegExp> = {
  heading: /^#[ \t]+\S/m,
  quote: /^>[ \t]+\S/m,
  bullets: /^[-*+][ \t]+\S/m,
  table: /^\|?[ \t]*:?-{3,}:?[ \t]*\|[ \t]*:?-{3,}:?/m,
  unknown: /(?:담당자|기한|마감일|일정)[ \t]*[:：][ \t]*미정(?:\s|$)/m,
};

export function repeatedEdits(pairs: { original: string; approved: string }[]) {
  const counts = new Map<ReviewPattern, number>();
  for (const { original, approved } of pairs) {
    if (/^\s*(?:```|~~~)/m.test(original + '\n' + approved)) continue;
    for (const key of Object.keys(patterns) as ReviewPattern[]) {
      const pattern = patterns[key];
      if (!pattern.test(original) && pattern.test(approved))
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return Array.from(counts, ([kind, count]) => ({ kind, count })).filter(
    (item) => item.count >= 2,
  );
}
