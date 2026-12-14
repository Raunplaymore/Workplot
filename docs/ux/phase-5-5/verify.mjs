import { URL } from 'node:url';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import console from 'node:console';
const read = (file) =>
  JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const { flow, rule, rows, cases, evidence } = read('./results.json');
const { rule: chosen, flow: prior } = read('../phase-5-4/codex.json');
assert.equal(chosen, rule);
assert.deepEqual(flow.definition, prior.definition);
assert.equal(new Set(rows.map((r) => r.id)).size, 16);
assert.equal(rows.length, 16);
assert.equal(
  rows.length,
  new Set(rows.map((r) => r.v + '/' + r.c + '/' + r.method)).size,
);
const tally = [];
for (const v of [1, 2]) {
  const subset = rows.filter((row) => row.v === v);
  for (const c of ['A', 'B', 'C', 'D']) {
    const pair = subset.filter((row) => row.c === c);
    assert.deepEqual(pair.map((r) => r.method).sort(), ['folder', 'recent']);
    assert.equal(pair[0].prompt.hash, pair[1].prompt.hash);
  }
  for (const r of subset) {
    const { id, c, method, prompt, models, material, text } = r;
    assert.equal(r.completed, true);
    assert.equal(prompt.source, cases[c]);
    assert.equal(material.source, cases[c]);
    assert.equal(
      prompt.instructions,
      flow.definition.steps[0].instructions + (v === 2 ? '\n\n' + rule : ''),
    );
    assert.equal(prompt.leak, false);
    assert.equal(models.length, 1);
    assert.equal(models[0].model, 'gpt-6.2-sol');
    assert.equal(models[0].effort, 'none');
    const lines = text.trim().split('\n');
    const quotes = lines
      .filter((t) => t.startsWith('>'))
      .map((t) => t.slice(1).trim());
    const correctQuote = evidence[c]
      ? quotes.length === 1 &&
        quotes[0] === evidence[c] &&
        lines.at(-1).startsWith('>')
      : !quotes.length;
    assert.equal(correctQuote, !r.quoteEdit);
    if (r.quoteEdit)
      assert.equal(r.quoteEdit, text.trim() + '\n\n> ' + evidence[c]);
    assert.equal(r.open.length, method === 'folder' ? 3 : 2);
    assert.equal(r.start.length, 4);
    const body = lines.filter((t) => !t.startsWith('>')).join(' ');
    const signal = {
      A: /금요일/,
      B: /6월\s*18일/,
      C: /없|않|미정|언급되지|불명|미기재|제시되지|기록되지/,
      D: /보류|미정|확정되지|결정되지/,
    }[c].test(body);
    const { input, output, elapsedMs } = models[0].usage;
    tally.push({
      v,
      c,
      method,
      id: id.slice(0, 8),
      open: r.open.length,
      start: r.start.length,
      signal,
      correctQuote,
      edit: Number(!!r.quoteEdit),
      input,
      output,
      elapsedMs,
    });
  }
}
console.table(tally);
for (const v of [1, 2]) {
  const part = tally.filter((r) => r.v === v);
  console.log(
    'v' + v,
    Object.fromEntries(
      [
        'open',
        'start',
        'edit',
        'input',
        'output',
        'elapsedMs',
        'signal',
        'correctQuote',
      ].map((k) => [k, part.reduce((a, r) => a + Number(r[k]), 0)]),
    ),
  );
}
