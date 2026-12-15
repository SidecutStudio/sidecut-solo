import { z } from 'zod';
import { cloneEvidenceSchema } from './clone-evidence';
import type { NavigationFailure, Omission } from './evidence';

// What the collector saw on one page at one viewport, before any analysis. The analysis core reads
// only this, so a capture saved as JSON replays without a browser.

export const rawCaptureVersion = 'sidecut-design-capture/raw-2' as const;

const viewport = z.object({
  id: z.string().min(1).max(200),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  deviceScaleFactor: z.number().positive().optional(),
});

const sampledElement = z.object({
  tag: z.string(),
  /** Whether the element renders text of its own, so its text colour is visible. */
  ownText: z.boolean().optional(),
  role: z.string().optional(),
  accessibleName: z.string().optional(),
  text: z.string().optional(),
  locator: z.string(),
  rect: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
  styles: z.record(z.string(), z.string()),
  pseudo: z.object({ before: z.string().optional(), after: z.string().optional() }).optional(),
});

/**
 * One visible element's box and drawn styles, for every visible element on the page (open shadow
 * roots included) up to a cap. Values that draw nothing (`none`, `0px`, transparent) are left out.
 */
const layoutElement = z.object({
  tag: z.string(),
  role: z.string().optional(),
  /** A custom element (its tag holds a hyphen) or an unknown one. */
  custom: z.boolean(),
  /** The element's own text, up to 80 characters. */
  text: z.string().optional(),
  /** x, y, width and height in CSS pixels from the viewport's top left, to a tenth of a pixel. */
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  styles: z.record(z.string(), z.string()),
});

const asset = z.object({
  url: z.string(),
  kind: z.enum(['image', 'stylesheet', 'font', 'background']),
  alt: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  complete: z.boolean().optional(),
  naturalWidth: z.number().optional(),
});

/** The page's elements sampled for computed styles, with its fonts, assets and links. */
const sampledPage = z.object({
  title: z.string(),
  language: z.string().optional(),
  documentWidth: z.number(),
  documentHeight: z.number(),
  nodeCount: z.number().int().nonnegative(),
  truncated: z.boolean(),
  text: z.string(),
  elements: z.array(sampledElement),
  assets: z.array(asset),
  links: z.array(z.string()),
  /** Web fonts the page declared and whether each loaded. */
  fonts: z.array(z.object({ family: z.string(), status: z.string() })),
  sensitiveLocators: z.array(z.string()),
  layout: z.object({
    elements: z.array(layoutElement),
    /** Stopped at the element cap. */
    truncated: z.boolean(),
  }),
  collectionError: z.string().optional(),
});

const navigationFailure: z.ZodType<NavigationFailure> = z.object({
  targetId: z.string(),
  routeId: z.string(),
  viewportId: z.string(),
  requestedUrl: z.string(),
  finalUrl: z.string().nullable(),
  category: z.enum([
    'http-error',
    'timeout',
    'blocked-destination',
    'no-response',
    'capture-error',
  ]),
  httpStatus: z.number().int().nullable(),
  headers: z.object({
    server: z.string().nullable(),
    'content-type': z.string().nullable(),
    'cf-ray': z.string().nullable(),
    'cf-mitigated': z.string().nullable(),
  }),
  requestCount: z.number().int().nonnegative(),
  capturedAt: z.string(),
});

const omission: z.ZodType<Omission> = z.object({
  code: z.string(),
  field: z.string().optional(),
  reason: z.string(),
});

export const rawCaptureSchema = z.object({
  version: z.literal(rawCaptureVersion),
  /** The target, route and state this capture belongs to; they group and order the analysis. */
  targetId: z.string().min(1),
  routeId: z.string().min(1),
  stateId: z.string().min(1),
  /** The page asked for, as given (redacted). */
  requestedUrl: z.string(),
  /** Where the page ended up (redacted). */
  finalUrl: z.string(),
  capturedAt: z.string(),
  viewport,
  /** Hash of the settings the page was rendered with, fonts included. */
  captureProfileHash: z.string(),
  origin: z.enum(['public-source', 'owned-fixture']),
  /** The main document's response, when one arrived. */
  httpStatus: z.number().int().nullable(),
  readiness: z.object({
    domContentLoaded: z.boolean(),
    fontsReady: z.boolean(),
    imagesComplete: z.boolean(),
    layoutStable: z.boolean(),
    scrolledForLazyContent: z.boolean(),
    /** Set when the capture waited for load and network quiet: whether the load event fired. */
    loaded: z.boolean().optional(),
    /** Set when the capture waited for load and network quiet: whether the network went quiet. */
    networkQuiet: z.boolean().optional(),
  }),
  /** Set when the page couldn't be captured; nothing else below is then present. */
  failure: navigationFailure.nullable(),
  page: sampledPage.nullable(),
  /** Base64 PNG of the viewport, with sensitive regions masked. */
  screenshot: z.string().nullable(),
  sensitiveMask: z.object({
    locatorCount: z.number(),
    boxedLocatorCount: z.number(),
    maskedAreaCssPixels: z.number(),
    maskFraction: z.number(),
    withheld: z.boolean(),
  }),
  clone: cloneEvidenceSchema.nullable(),
  coverage: z.enum(['complete', 'partial']),
  omissions: z.array(omission),
});
export type RawCapture = z.infer<typeof rawCaptureSchema>;
export type SampledPage = z.infer<typeof sampledPage>;
export type SampledElement = z.infer<typeof sampledElement>;
export type SampledAsset = z.infer<typeof asset>;
export type LayoutElement = z.infer<typeof layoutElement>;

/**
 * Checks a saved capture and returns it as it was given. The object itself is kept, not zod's
 * copy, so its clone evidence serializes to the same bytes (and the same file id) as when collected.
 */
export function parseRawCapture(value: unknown): RawCapture {
  rawCaptureSchema.parse(value);
  return value as RawCapture;
}
