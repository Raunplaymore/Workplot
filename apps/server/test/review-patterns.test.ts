import { expect, test } from 'vitest';
import { repeatedEdits } from '../src/review-patterns.js';
test('requires two new occurrences in separate approved documents and returns no source text', () => {
  const first = {
    original: 'A',
    approved: '# Alice\n> private\n> private\n- item',
  };
  const second = { original: '- item', approved: '# Bob\n> content\n- item' };
  expect(repeatedEdits([first])).toEqual([]);
  expect(repeatedEdits([first, second])).toEqual([
    { kind: 'heading', count: 2 },
    { kind: 'quote', count: 2 },
  ]);
});
test('ignores fenced examples and existing patterns', () => {
  const pairs = [
    { original: 'text', approved: '```md\n# title\n> sample\n```' },
    { original: '# A\n> sample', approved: '# B\n> sample' },
  ];
  expect(repeatedEdits([...pairs, ...pairs])).toEqual([]);
});
test('recognizes added tables, bullet lists and explicitly unknown fields', () => {
  const row = {
    original: 'text',
    approved: '| 이름 | 상황 |\n| --- | --- |\n| 팀 | 진행 |\n- 기한: 미정',
  };
  expect(repeatedEdits([row, row]).map((item) => item.kind)).toEqual([
    'bullets',
    'table',
    'unknown',
  ]);
});
