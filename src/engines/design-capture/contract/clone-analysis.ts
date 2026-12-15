import { z } from 'zod';

// The design a page's clone evidence shows: tokens and component candidates, each pointing back at
// the element it came from. Derived candidates, never a claim to recover the original source.

export const cloneAnalysisVersion = 'replicalab-clone-analysis/1' as const;

const source = (pointer: RegExp) =>
  z
    .object({
      artifactId: z
        .string()
        .min(1)
        .max(200)
        .regex(/^[A-Za-z0-9._-]+$/),
      /** JSON Pointer into the clone evidence, including text-node child indexes. */
      pointer: z.string().max(4096).regex(pointer),
    })
    .strict();

const tokenSchema = z
  .object({
    category: z.enum(['theme', 'color', 'type', 'spacing', 'radius', 'shadow']),
    property: z.string().min(1).max(96),
    value: z.string().min(1).max(256),
    occurrences: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    sources: z
      .array(
        source(
          /^\/(?:tree(?:\/children\/\d+)*\/styles\/[a-z-]+|rootVariables\/--[A-Za-z0-9_-]{1,80})$/,
        ),
      )
      .min(1)
      .max(8),
  })
  .strict()
  .refine((token) =>
    token.sources.every((source) =>
      token.category === 'theme'
        ? source.pointer === `/rootVariables/${token.property}`
        : source.pointer.startsWith('/tree/') &&
          source.pointer.endsWith(`/styles/${token.property}`),
    ),
  );

const componentSchema = z
  .object({
    kind: z.enum([
      'section',
      'repeated-structure',
      'shadcn-candidate',
      'radix-candidate',
      'lucide-candidate',
    ]),
    signature: z.string().min(1).max(256),
    occurrences: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    sources: z
      .array(source(/^\/tree(?:\/children\/\d+)*$/))
      .min(1)
      .max(8),
  })
  .strict();

export const cloneAnalysisSchema = z
  .object({
    version: z.literal(cloneAnalysisVersion),
    tokens: z.array(tokenSchema).max(160),
    components: z.array(componentSchema).max(120),
    coverage: z.literal('partial'),
    omissions: z.array(z.string().max(10000)).max(100),
  })
  .strict();

export type CloneAnalysis = z.infer<typeof cloneAnalysisSchema>;
export type CloneTokenRecord = CloneAnalysis['tokens'][number];
export type CloneComponentRecord = CloneAnalysis['components'][number];
export type CloneSourceReference = CloneTokenRecord['sources'][number];
