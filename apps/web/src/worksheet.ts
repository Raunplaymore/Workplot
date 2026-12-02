// Recognize only an explicitly unsubmitted answer section made entirely of blank rows.
export function readWorksheet(text: string) {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(newline);
  const marker = lines.findIndex((line) => line.trim() === '[미제출]');
  if (
    marker < 1 ||
    lines.slice(marker + 1).some((line) => line.trim() === '[미제출]')
  )
    return null;
  const before = lines.slice(0, marker).join('\n').trimEnd();
  const heading = before
    .split('\n')
    .at(-1)
    ?.match(/^#{2,6}\s+(.+)$/)?.[1];
  if (!heading || /^\s*(?:`{3,}|~{3,})/m.test(before)) return null;

  const rows: { label: string; line: number; parts: string[] }[] = [];
  let index = marker + 1;
  while (index < lines.length && !lines[index]!.trim()) index++;
  for (; index < lines.length && lines[index]!.trim(); index++) {
    const match = /^-\s+(.+?)\s+—\s+(.+)$/.exec(lines[index]!);
    if (!match) return null;
    const parts = match[2]!
      .trim()
      .split(/\s+\/\s+/)
      .map((part) => /^(?:(.+?)\s+)?_{3,}$/.exec(part));
    if (parts.some((part) => !part || (parts.length > 1 && !part[1])))
      return null;
    rows.push({
      label: match[1]!,
      line: index,
      parts: parts.map((part) => part![1] ?? ''),
    });
  }
  // A partial match must leave the ordinary document editor available.
  for (; index < lines.length && !/^#{1,6}\s/.test(lines[index]!); index++) {
    if (/_{3,}/.test(lines[index]!)) return null;
  }
  if (!rows.length) return null;
  const title =
    lines.find((line) => /^#\s+/.test(line))?.replace(/^#\s+/, '') || heading;
  const guide = /^## 작성 안내[ \t]*\n+([^\n#]+)(?:\n|$)/m
    .exec(before)?.[1]
    ?.trim();
  return { title, heading, guide, rows, marker, newline };
}

export type Worksheet = NonNullable<ReturnType<typeof readWorksheet>>;

export function writeWorksheet(
  text: string,
  sheet: Worksheet,
  answers: string[][],
) {
  const lines = text.split(sheet.newline);
  lines[sheet.marker] = '[제출]';
  for (const [i, row] of sheet.rows.entries()) {
    const line = lines[row.line]!;
    const start = line.indexOf('—') + 1;
    let column = 0;
    lines[row.line] =
      line.slice(0, start) +
      line
        .slice(start)
        .replace(/_{3,}(?=\s+\/\s+|\s*$)/g, () =>
          answers[i]![column++]!.trim().replace(/\r?\n/g, sheet.newline + '  '),
        );
  }
  return lines.join(sheet.newline);
}
