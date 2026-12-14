import { z } from 'zod';
import { standardModelSettingsSchema as modelSettingsSchema } from './workflows.js';

export const skillDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const skillBodySchema = z
  .string()
  .trim()
  .min(1)
  .max(16000)
  .refine((text) => !/^---(?:\r?\n|$)/.test(text));
export const skillSubjectSchema = z.strictObject({
  serviceId: z.uuid(),
  checkoutId: skillDigestSchema,
  folderKey: skillDigestSchema,
  id: skillDigestSchema,
});
export const comparisonFileSchema = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .refine(
    (path) =>
      !/[\\:]/.test(path) &&
      [...path].every((character) => character.charCodeAt(0) >= 32) &&
      path
        .split('/')
        .every(
          (part) =>
            !!part &&
            part !== '.' &&
            part !== '..' &&
            !/^\.git$/i.test(part) &&
            !/^\.env(?:$|\.)/i.test(part),
        ),
  );
const settings = modelSettingsSchema.required();
export const skillComparisonPermission = 'isolated-codex-v1';
export const skillComparisonRequestSchema = skillSubjectSchema.extend({
  requestId: z.uuid(),
  permission: z.literal(skillComparisonPermission),
  digest: skillDigestSchema,
  body: skillBodySchema,
  files: z
    .array(comparisonFileSchema)
    .max(12)
    .refine((files) => new Set(files).size === files.length),
  settings,
  cases: z
    .array(
      z.strictObject({
        task: z.string().trim().min(1).max(2400),
        check: z
          .strictObject({
            file: comparisonFileSchema.optional(),
            contains: z.string().trim().min(1).max(400),
          })
          .optional(),
      }),
    )
    .min(1)
    .max(2),
});

export type SkillComparisonRequest = z.infer<
  typeof skillComparisonRequestSchema
>;
export type SkillSubject = z.infer<typeof skillSubjectSchema>;
export type SkillComparisonSettings = z.infer<typeof settings>;
export type SkillComparisonLeg = {
  status: 'completed' | 'failed';
  report?: string;
  error?: string;
  observed?: { model: string; effort: string };
  checks: { label: string; status: string }[];
  files: { path: string; before?: string; after?: string }[];
  criterion?: boolean;
};
export type SkillComparison = {
  id: string;
  skill: string;
  digest: string;
  draftDigest: string;
  revision: string;
  files: string[];
  settings: SkillComparisonSettings;
  createdAt: string;
  permission?: SkillComparisonRequest['permission'];
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
  cases: (SkillComparisonRequest['cases'][number] & {
    original?: SkillComparisonLeg;
    revision?: SkillComparisonLeg;
  })[];
};
