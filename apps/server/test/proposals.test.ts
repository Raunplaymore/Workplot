import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildProposal,
  buildFlowEditChatReply,
  buildNewProposal,
  proposalRequestSchema,
  workflowDefinitionSchema,
  workflowPlan,
} from '@studio/contracts';
const base = workflowDefinitionSchema.parse(
  JSON.parse(
    readFileSync(new URL('../../../qa/workflow.json', import.meta.url), 'utf8'),
  ),
);
const addition = {
  after: 'draft',
  id: 'critique',
  title: 'AI 검토',
  instructions: '초안을 검토하세요.',
  inputFrom: ['draft'],
};
const edits = {
  clarification: '',
  additions: [addition],
  inputs: [{ stepId: 'revision', inputFrom: ['draft', 'critique'] }],
};
test('proposals preserve gates, task settings and implicit inputs outside the requested changes', () => {
  const original = structuredClone(base);
  const result = buildProposal(base, edits);
  if (result.kind !== 'proposal') throw Error('expected proposal');
  const steps = workflowPlan(result.definition).steps;
  expect(steps.map((s) => s.id)).toEqual([
    'draft',
    'critique',
    'review',
    'revision',
  ]);
  expect(steps.at(-1)?.inputs).toEqual(['draft', 'critique']);
  const gate = base.steps.find((s) => s.id === 'review')!;
  expect(result.definition.steps.find((s) => s.id === 'review')).toEqual({
    ...gate,
    position: { x: 480, y: 90 },
  });
  expect(result.definition.steps.map((s) => s.position.x)).toEqual([
    0, 240, 480, 720,
  ]);
  const insertion = buildProposal(base, { ...edits, inputs: [] });
  if (insertion.kind !== 'proposal') throw Error('expected proposal');
  expect(workflowPlan(insertion.definition).steps.at(-1)?.inputs).toEqual([
    'draft',
  ]);
  expect(base).toEqual(original);
});
test('rejects unrepresentable edits and handles clarification without changes', () => {
  for (const invalid of [
    { ...edits, remove: ['review'] },
    { ...edits, additions: [{ ...addition, id: 'draft' }] },
    { ...edits, additions: [{ ...addition, after: 'missing' }] },
    { ...edits, inputs: [{ stepId: 'critique', inputFrom: ['revision'] }] },
    { ...edits, inputs: [{ stepId: 'review', inputFrom: ['draft'] }] },
    { ...edits, clarification: '어떤 문서인가요?' },
  ])
    expect(() => buildProposal(base, invalid)).toThrow();
  expect(
    buildProposal(base, {
      clarification: '어떤 문서인가요?',
      additions: [],
      inputs: [],
    }),
  ).toEqual({ kind: 'question', text: '어떤 문서인가요?' });
});

test('a new goal produces a serial definition with a human gate and only earlier document inputs', () => {
  const task = {
    id: 'draft',
    kind: 'task',
    title: '초안',
    instructions: '자료로 초안을 작성하세요.',
    inputFrom: [],
  };
  const review = { id: 'approve', kind: 'review', title: '내 승인' };
  const revision = { ...task, id: 'revision', inputFrom: ['draft'] };
  const plan = {
    clarification: '',
    name: '매장 소개',
    steps: [task, review, revision],
  };
  const result = buildNewProposal('매장 소개', plan);
  if (result.kind !== 'proposal') throw Error('expected proposal');
  expect(
    workflowPlan(result.definition).steps.map((s) => [s.kind, s.inputs]),
  ).toEqual([
    ['task', []],
    ['review', ['draft']],
    ['task', ['draft']],
  ]);
  for (const steps of [
    [review],
    [task, task],
    [{ ...task, inputFrom: ['revision'] }, revision],
    [task, review, { ...revision, inputFrom: ['approve'] }],
  ])
    expect(() => buildNewProposal('목표', { ...plan, steps })).toThrow();
  expect(
    buildNewProposal('도와줘', {
      clarification: '어떤 문서를 만들까요?',
      name: '',
      steps: [],
    }),
  ).toEqual({ kind: 'question', text: '어떤 문서를 만들까요?' });
  expect(() =>
    buildNewProposal('목표', { ...plan, clarification: '질문' }),
  ).toThrow();
  expect(
    proposalRequestSchema.safeParse({
      mode: 'create',
      request: '목표',
      definition: base,
    }).success,
  ).toBe(false);
});

test('clarified proposals validate the exchange and carry the resolved goal into the definition', () => {
  const request = {
    mode: 'create',
    request: '도와줘',
    clarifications: [{ question: '어떤 문서인가요?', answer: '안내문' }],
  };
  expect(proposalRequestSchema.safeParse(request).success).toBe(true);
  expect(
    proposalRequestSchema.safeParse({
      ...request,
      clarifications: [{ question: '어떤 문서인가요?', answer: '  ' }],
    }).success,
  ).toBe(false);
  const plan = {
    name: '매장 안내',
    resolvedGoal: '방문객 안내문 작성',
    clarification: '',
    steps: [
      {
        id: 'draft',
        kind: 'task',
        title: '안내문',
        instructions: '안내하세요.',
        inputFrom: [],
      },
    ],
  };
  const result = buildNewProposal(request.request, plan, true);
  expect(result).toMatchObject({
    kind: 'proposal',
    definition: { goal: plan.resolvedGoal },
  });
  expect(() =>
    buildNewProposal(request.request, { ...plan, resolvedGoal: '' }, true),
  ).toThrow();
  expect(
    buildNewProposal(
      request.request,
      {
        name: '',
        resolvedGoal: '',
        clarification: '누가 읽을 문서인가요?',
        steps: [],
      },
      true,
    ),
  ).toEqual({ kind: 'question', text: '누가 읽을 문서인가요?' });
});

test('harness setup stays outside the saved definition and new tasks start read-only', () => {
  const plan = {
    clarification: '',
    name: '안내문',
    steps: [
      {
        id: 'draft',
        kind: 'task',
        title: '초안',
        instructions: '작성',
        inputFrom: [],
      },
      { id: 'review', kind: 'review', title: '확인' },
    ],
    harness: {
      setup: ['필요하면 다음 회차 시작을 설정합니다.'],
    },
  };
  const result = buildNewProposal('안내', plan, false, false, true);
  expect(result).toMatchObject({
    kind: 'proposal',
    harness: plan.harness,
    definition: {
      steps: [{ workspaceAccess: 'read-only' }, { kind: 'review' }],
    },
  });
  if (result.kind !== 'proposal') throw Error('expected proposal');
  expect(result.definition).not.toHaveProperty('harness');
  expect(() =>
    buildNewProposal(
      '안내',
      { ...plan, harness: { setup: [''] } },
      false,
      false,
      true,
    ),
  ).toThrow();
});

test('edits instructions and goals without changing gates, input or existing versions', () => {
  const edit = {
    ...edits,
    additions: [],
    inputs: [],
    instructions: [{ stepId: 'draft', text: '원본과 대조하세요.' }],
    goal: '세부 목표',
    doneWhen: '원본과 일치',
  };
  const result = buildProposal(base, edit);
  if (result.kind !== 'proposal') throw Error('expected proposal');
  expect(result.definition.steps[0]).toEqual({
    ...base.steps[0],
    instructions: '원본과 대조하세요.',
  });
  expect(result.definition.steps.slice(1)).toEqual(base.steps.slice(1));
  expect(result.definition).toMatchObject({
    goal: edit.goal,
    doneWhen: edit.doneWhen,
    input: base.input,
    links: base.links,
  });
  expect(() =>
    buildProposal(base, {
      ...edit,
      instructions: [{ stepId: 'review', text: '지침' }],
    }),
  ).toThrow();
  expect(() =>
    buildProposal(base, { ...edit, clarification: '질문?' }),
  ).toThrow();
});

test('binds only the selected skill to a task and never binds while asking or targeting a gate', () => {
  const skill = { id: 'a'.repeat(64), digest: 'b'.repeat(64), title: 'sample' };
  const patch = {
    clarification: '',
    additions: [],
    inputs: [],
    instructions: [],
    goal: null,
    doneWhen: null,
    skillStepId: 'revision',
  };
  const result = buildProposal(base, patch, skill);
  if (result.kind !== 'proposal') throw Error('expected proposal');
  expect(result.definition.steps).toEqual(
    base.steps.map((s) =>
      s.id === 'revision' ? { ...s, codexSkill: skill } : s,
    ),
  );
  expect(() => buildProposal(base, patch)).toThrow();
  for (const skillStepId of ['review', 'absent'])
    expect(() =>
      buildProposal(base, { ...patch, skillStepId }, skill),
    ).toThrow();
  expect(() =>
    buildProposal(base, { ...patch, clarification: '어느 단계인가요?' }, skill),
  ).toThrow();
  expect(
    buildProposal(
      base,
      { ...patch, skillStepId: null, clarification: '어느 단계인가요?' },
      skill,
    ).kind,
  ).toBe('question');
});

test('removing steps reconnects surviving stages and clears removed inputs', () => {
  const expanded = buildProposal(base, edits);
  if (expanded.kind !== 'proposal') throw Error();
  const patch = {
    clarification: '',
    removals: ['critique', 'review'],
    additions: [],
    inputs: [],
  };
  const result = buildProposal(expanded.definition, patch);
  if (result.kind !== 'proposal') throw Error();
  expect(result.definition.links).toEqual([{ from: 'draft', to: 'revision' }]);
  expect(workflowPlan(result.definition).steps.at(-1)?.inputs).toEqual([
    'draft',
  ]);
  for (const removals of [
    ['missing'],
    ['draft', 'draft'],
    ['draft', 'review', 'revision', 'critique'],
  ])
    expect(() =>
      buildProposal(expanded.definition, { ...patch, removals }),
    ).toThrow();
});

test('flow chat separates an answer, a clarification and an actionable change', () => {
  const noEdits = {
    clarification: '',
    removals: [],
    additions: [],
    inputs: [],
    instructions: [],
    goal: null,
    doneWhen: null,
  };
  expect(
    buildFlowEditChatReply(base, {
      ...noEdits,
      answer: '검토 단계가 있습니다.',
    }),
  ).toEqual({ kind: 'answer', text: '검토 단계가 있습니다.' });
  expect(
    buildFlowEditChatReply(base, {
      ...noEdits,
      answer: '',
      clarification: '어느 단계를 고칠까요?',
    }),
  ).toEqual({ kind: 'question', text: '어느 단계를 고칠까요?' });
  expect(
    buildFlowEditChatReply(base, { ...noEdits, ...edits, answer: '' }),
  ).toMatchObject({ kind: 'proposal' });
  expect(() =>
    buildFlowEditChatReply(base, {
      ...noEdits,
      ...edits,
      answer: '답변과 변경 혼합',
    }),
  ).toThrow('ambiguous chat response');
});
