import {
  orderedSteps,
  workflowPlan,
  workflowDefinitionSchema,
  writableStep,
  type WorkflowDefinition,
  type WorkflowVersion,
} from './workflows.js';
import { requiredInputFields } from './material.js';
import { linkWorkflowStep } from './workflow-link.js';
import { insertWorkflowStep } from './workflow-layout.js';

type Steps = WorkflowDefinition['steps'];
function chain(steps: Steps) {
  return {
    steps,
    links: steps.slice(1).map((s, i) => ({ from: steps[i]!.id, to: s.id })),
  };
}

export function pluginDefinition(
  source: WorkflowDefinition,
  end: string,
  name: string,
  plugin: NonNullable<WorkflowDefinition['plugin']>,
): WorkflowDefinition {
  const ordered = orderedSteps(source);
  const index = ordered.findIndex((s) => s.id === end);
  if (index < 0) throw new Error('마지막으로 포함할 단계를 선택하세요.');
  const steps = ordered.slice(0, index + 1).map((original) => {
    const step = { ...original };
    delete step.templateOrigin;
    if (step.kind === 'task') {
      step.workspaceAccess = writableStep(step, ordered)
        ? 'write'
        : 'read-only';
    }
    return step;
  });
  return workflowDefinitionSchema.parse({
    name,
    plugin,
    tags: source.plugin ? source.tags : ['plugin'],
    inputFields: source.inputFields,
    ...chain(steps),
  });
}

export function insertPlugin(
  parent: WorkflowDefinition,
  plugin: WorkflowVersion,
  before: string,
  callId: string,
): WorkflowDefinition {
  const ordered = orderedSteps(parent);
  const i = ordered.findIndex((s) => s.id === before);
  const destination = ordered[i];
  if (!plugin.definition.plugin || destination?.kind !== 'task')
    throw new Error('결과를 받을 작업을 선택하세요.');
  const inputs = workflowPlan(parent).steps[i]!.inputs;
  if (inputs.length >= 4)
    throw new Error(
      '이 작업은 이미 문서 4개를 받습니다. 다른 작업을 선택하세요.',
    );
  const call = linkWorkflowStep(
    {
      id: callId,
      kind: 'task',
      title: '',
      instructions: '',
      position: { x: destination.position.x - 240, y: destination.position.y },
      inputFrom: inputs,
    },
    { id: plugin.id, version: plugin.version, name: plugin.definition.name },
  );
  const steps = ordered.map((s): Steps[number] =>
    s.kind === 'task'
      ? {
          ...s,
          workspaceAccess:
            s.workspaceAccess ??
            (writableStep(s, ordered) ? 'write' : 'read-only'),
          ...(s.id === before && { inputFrom: [...inputs, callId] }),
        }
      : s,
  );
  const updated =
    i === 0 ? [call, ...steps] : insertWorkflowStep(steps, i - 1, call);
  const required = requiredInputFields(plugin.definition);
  const inputFields = required.length
    ? [...new Set([...requiredInputFields(parent), ...required])]
    : parent.inputFields;
  if (inputFields && inputFields.length > 20)
    throw new Error('연결한 흐름의 필수 입력 항목은 최대 20개입니다.');
  return workflowDefinitionSchema.parse({
    ...parent,
    inputFields,
    ...chain(updated),
  });
}
