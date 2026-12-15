import { z } from 'zod';

/**
 * Clone evidence: one page state's full rendered element tree, computed styles and stylesheets.
 * Everything here is observed, after redaction; findings derived from it live in the analysis.
 */
export const cloneEvidenceVersion = 'replicalab-clone/1' as const;

const cloneRect = z.object({
  /** CSS pixels in document coordinates (scroll offset included). */
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
});

const clonePseudo = z.object({ content: z.string(), styles: z.record(z.string(), z.string()) });

export interface CloneTextNode {
  text: string;
}

export interface CloneElementNode {
  tag: string;
  /** Allowlisted attributes only; URLs are redacted. */
  attrs: Record<string, string>;
  rect: z.infer<typeof cloneRect>;
  /** Computed longhands that differ from the same tag's default; motion properties excluded. */
  styles: Record<string, string>;
  before?: z.infer<typeof clonePseudo>;
  after?: z.infer<typeof clonePseudo>;
  /** For images, the redacted URL the browser actually rendered (from srcset or src). */
  currentSrc?: string;
  /** Sanitized inline SVG markup (no scripts, event handlers or foreign content). */
  svg?: string;
  /** Present when a private region was replaced; its subtree is not exported. */
  redacted?: true;
  children: CloneNode[];
}

export type CloneNode = CloneElementNode | CloneTextNode;

const cloneTextNode = z.object({ text: z.string() });
const cloneElementNode: z.ZodType<CloneElementNode> = z.lazy(() =>
  z.object({
    tag: z.string(),
    attrs: z.record(z.string(), z.string()),
    rect: cloneRect,
    styles: z.record(z.string(), z.string()),
    before: clonePseudo.optional(),
    after: clonePseudo.optional(),
    currentSrc: z.string().optional(),
    svg: z.string().optional(),
    redacted: z.literal(true).optional(),
    children: z.array(z.union([cloneTextNode, cloneElementNode])),
  }),
);

const cloneStylesheet = z.object({
  /** Redacted URL of an external sheet; absent for inline `<style>` blocks. */
  href: z.string().optional(),
  /** Serialized CSS rules as the browser parsed them. Absent when the sheet was unreadable. */
  cssText: z.string().optional(),
  /** Why `cssText` is missing or shortened. */
  omission: z.enum(['cross-origin', 'byte-limit']).optional(),
});

export const cloneEvidenceSchema = z.object({
  version: z.literal(cloneEvidenceVersion),
  url: z.string(),
  viewport: z.object({ width: z.number(), height: z.number(), deviceScaleFactor: z.number() }),
  title: z.string(),
  language: z.string().optional(),
  documentWidth: z.number(),
  documentHeight: z.number(),
  nodeCount: z.number().int().nonnegative(),
  /** Stopped at the node or byte limit; `limit` names which. */
  truncated: z.boolean(),
  limit: z.enum(['nodes', 'bytes']).optional(),
  /** Elements replaced because they were private regions or matched a secret pattern. */
  redactedElements: z.number().int().nonnegative(),
  /** Inline SVGs dropped because their markup could not be exported safely. */
  droppedSvgs: z.number().int().nonnegative(),
  rootVariables: z.record(z.string(), z.string()),
  fontFaces: z.array(z.string()),
  fonts: z.array(
    z.object({ family: z.string(), weight: z.string(), style: z.string(), status: z.string() }),
  ),
  stylesheets: z.array(cloneStylesheet),
  fingerprints: z.object({
    /** Elements carrying Radix collection, popper or generated-id markers. */
    radixNodes: z.number(),
    dataStateNodes: z.number(),
    /** Distinct `data-slot` values, used by current shadcn components. */
    dataSlots: z.array(z.string()),
    lucideIcons: z.number(),
    /** Elements whose class lists look like Tailwind utilities. */
    tailwindLikeElements: z.number(),
    classedElements: z.number(),
    nextData: z.boolean(),
    viteModuleScript: z.boolean(),
    generator: z.string().optional(),
  }),
  tree: cloneElementNode,
});
export type CloneEvidence = z.infer<typeof cloneEvidenceSchema>;
export type CloneStylesheet = z.infer<typeof cloneStylesheet>;

export function isCloneTextNode(node: CloneNode): node is CloneTextNode {
  return 'text' in node;
}
