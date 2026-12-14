import { it, expect, vi } from 'vitest';
import { modelSettingsSchema, persistentModel } from '@studio/contracts';
import {
  supportsPersistent,
  codexProfile,
  assessmentSettings,
} from '../src/codex-modes.js';
import { codexDeadline } from '../src/codex-deadline.js';
import { readTurnUsage } from '../src/codex-runner.js';

const execution = { provider: 'openai', mode: 'persistent', minutes: 5 };
const model = persistentModel;
it('uses the OpenAI CLI mapping only on work calls', () => {
  const settings = modelSettingsSchema.parse({ model, execution });
  expect(codexProfile(settings)).toEqual({
    effort: 'persistent',
    limitMs: 300000,
  });
  expect(assessmentSettings(settings)).toEqual({ model, effort: 'high' });
  expect(codexProfile(assessmentSettings(settings))).toBeUndefined();
});
it('keeps provider modes separate from ordinary reasoning levels', () => {
  expect(modelSettingsSchema.parse({ model, execution })).toEqual({
    model,
    execution,
  });
  expect(modelSettingsSchema.parse({ effort: 'high' })).toEqual({
    effort: 'high',
  });
  for (const value of [
    { model, effort: 'persistent' },
    { model, execution, effort: 'high' },
    { model: 'other', execution },
    { model, execution: { ...execution, provider: 'other' } },
    ...[0, 1441, 1.5].map((minutes) => ({
      model,
      execution: { ...execution, minutes },
    })),
  ])
    expect(modelSettingsSchema.safeParse(value).success).toBe(false);
});
it('requires an exact supported model and mode', () => {
  const entry = {
    slug: model,
    supported_reasoning_levels: [{ effort: 'persistent' }],
  };
  expect(supportsPersistent([entry])).toBe(true);
  expect(
    supportsPersistent([{ ...entry, slug: 'other' }, { slug: model }]),
  ).toBe(false);
});
it('caps persistent calls even with ongoing work and cancels disposed deadlines', () => {
  vi.useFakeTimers();
  try {
    const expire = vi.fn();
    const timer = codexDeadline(true, false, expire, 300000);
    codexDeadline(true, false, expire, 300000).dispose();
    vi.advanceTimersByTime(299999);
    timer.observe({
      type: 'item.completed',
      item: { type: 'command_execution', exit_code: 0 },
    });
    expect(expire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(expire).toHaveBeenCalledExactlyOnceWith('fixed');
  } finally {
    vi.useRealTimers();
  }
});
it('counts reported tokens without inventing missing usage', () => {
  expect(readTurnUsage('invalid', 100)).toBeUndefined();
  expect(
    readTurnUsage(
      JSON.stringify({
        type: 'turn.completed',
        usage: {
          input_tokens: 12,
          output_tokens: 8,
          reasoning_output_tokens: 5,
        },
      }),
      100,
    ),
  ).toEqual({ input: 12, output: 8, reasoning: 5, elapsedMs: 100 });
});
