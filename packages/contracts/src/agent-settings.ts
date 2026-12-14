import { z } from 'zod';
import { versionSchema } from './workflows.js';

const pin = z.strictObject({ flowId: z.uuid(), version: versionSchema });
export const agentGrantSchema = z.strictObject({
  label: z
    .string()
    .trim()
    .regex(/^[\p{L}\p{N} _.-]{1,48}$/u),
  maxRuns: z.number().int().min(0).max(100),
  pins: z
    .array(pin)
    .min(1)
    .max(50)
    .refine(
      (rows) => new Set(rows.map((row) => row.flowId)).size === rows.length,
    ),
});
export const agentChoicesSchema = z.array(
  z.strictObject({
    flowId: z.uuid(),
    name: z.string(),
    versions: z.array(versionSchema),
  }),
);
export const agentListSchema = z.array(
  z.strictObject({
    id: z.uuid(),
    label: z.string(),
    expires: z.number(),
    maxRuns: z.number(),
    used: z.number(),
    lastCall: z.number().nullable(),
    flows: z.array(pin.extend({ name: z.string() })),
  }),
);
export const agentConfigSchema = z.strictObject({
  command: z.string(),
  args: z.array(z.string()),
});
export type AgentItem = z.infer<typeof agentListSchema>[number];
export type AgentChoice = z.infer<typeof agentChoicesSchema>[number];
