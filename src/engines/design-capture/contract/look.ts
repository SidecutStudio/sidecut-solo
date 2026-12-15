// A look: the design captured from a site's pages, as Sidecut apps store and read it.
import { z } from 'zod';
import { cloneAnalysisSchema } from './clone-analysis';

export const lookVersion = 'sidecut-capture/1';
// A look's zip holds look.json, which describes the rest of the zip.
export const lookPath = 'look.json';

const text = (max: number) => z.string().max(max);
const count = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const httpUrl = z
  .string()
  .max(2000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
      );
    } catch {
      return false;
    }
  });
const fileId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/);
const bundlePath = z
  .string()
  .max(300)
  .regex(/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/)
  .refine((value) => !value.split('/').some((part) => part === '..' || part === '.'));

// One measured value: how often it was used and the CSS selectors of a few places it appeared.
const measuredValue = z
  .object({ value: text(160), uses: count, selectors: z.array(text(400)).max(12) })
  .strict();
const measuredList = z.array(measuredValue).max(64);

export const lookSchema = z
  .object({
    schemaVersion: z.literal(lookVersion),
    site: z.object({ url: httpUrl, label: text(160) }).strict(),
    capturedAt: z.string().datetime(),
    coverage: z.enum(['complete', 'partial', 'blocked']),
    // Set when nothing could be captured; analysis is then null.
    failure: z
      .object({
        kind: z.enum(['blocked', 'http-error', 'load-failed']),
        url: httpUrl.nullable(),
        httpStatus: z.number().int().min(100).max(599).nullable(),
        detail: text(120).nullable(),
      })
      .strict()
      .nullable(),
    // The site's own design: tokens with the element they came from, and repeated structures.
    analysis: z
      .object({
        id: fileId,
        value: cloneAnalysisSchema.refine((analysis) =>
          [...analysis.tokens, ...analysis.components].every((record) =>
            record.sources.every((source) => fileId.safeParse(source.artifactId).success),
          ),
        ),
      })
      .strict()
      .nullable(),
    measured: z
      .object({
        color: measuredList,
        'font-family': measuredList,
        'font-size': measuredList,
        'font-weight': measuredList,
        spacing: measuredList,
        radius: measuredList,
        shadow: measuredList,
      })
      .strict(),
    pages: z
      .array(
        z
          .object({
            url: httpUrl,
            title: text(200).nullable(),
            screens: z
              .array(
                z
                  .object({
                    device: z.enum(['desktop', 'tablet', 'mobile']),
                    path: bundlePath,
                    width: z.number().int().positive().max(10000),
                  })
                  .strict(),
              )
              .max(6),
          })
          .strict(),
      )
      .max(6),
    // What the capture couldn't see or left out.
    notes: z.array(text(400)).max(200),
    // Every other file in the zip.
    files: z
      .array(
        z
          .object({
            artifactId: fileId,
            bundlePath,
            mimeType: z.string().regex(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/),
            sha256: z.string().regex(/^[a-f0-9]{64}$/),
            byteLength: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
          })
          .strict(),
      )
      .max(500)
      .refine((files) => new Set(files.map((file) => file.artifactId)).size === files.length),
  })
  .strict()
  .refine((look) => !(look.failure && look.analysis));
export type Look = z.infer<typeof lookSchema>;
