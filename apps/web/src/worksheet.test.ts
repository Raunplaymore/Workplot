import { describe, expect, it } from 'vitest';
import { readWorksheet, writeWorksheet } from './worksheet';

describe('document worksheet', () => {
  const source = [
    '# 설계 연습',
    '## 작성 안내',
    '근거를 덧붙여 주세요.',
    '## 학습자 답안',
    '[미제출]',
    '- 문제 상황 — _____',
    '- MVP 범위 — 포함 _____ / 제외 _____',
    '',
    '## 검토 기준',
    '답변을 인용합니다.',
  ].join('\r\n');

  it('fills only the placeholders and preserves the authored brief and line endings', () => {
    const sheet = readWorksheet(source)!;
    expect(sheet.guide).toBe('근거를 덧붙여 주세요.');
    expect(sheet.rows.map((r) => r.parts)).toEqual([[''], ['포함', '제외']]);
    const result = writeWorksheet(source, sheet, [['$&\n둘째 줄'], ['A', 'B']]);
    expect(result).toBe(
      source
        .replace('[미제출]', '[제출]')
        .replace('— _____', () => '— $&\r\n  둘째 줄')
        .replace('포함 _____ / 제외 _____', '포함 A / 제외 B'),
    );
    expect(readWorksheet(result)).toBeNull();
  });

  it('keeps ordinary, partly filled and ambiguous documents in the document editor', () => {
    for (const text of [
      source.replace('[미제출]', ''),
      source.replace('— _____', '— 기존 답변'),
      source.replace('- MVP 범위', '\r\n- MVP 범위'),
      source + '\r\n[미제출]',
      '~~~markdown\r\n' + source + '\r\n~~~',
    ])
      expect(readWorksheet(text)).toBeNull();
  });
});
