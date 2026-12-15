import type { CloneEvidence } from '../contract/clone-evidence';
import { evidenceFamily, type Observation, type Omission } from '../contract/evidence';
import type { Look } from '../contract/look';
import type { RawCapture } from '../contract/raw-capture';
import { analyzeClone } from './clone-analysis';
import { type CloneDesignExport, lookDesignExport } from './design-export';
import { createArtifactReceipt, sha256, stableId, stableJson } from './hashing';
import { inspirationCaptures } from './inspiration';
import { buildLook, type CapturedScreen } from './look';
import { deriveDesignTokens, type MeasuredSource } from './measured-tokens';
import { withShownFonts } from './shown-fonts';

// From raw captures to a look: the files each screen keeps, the clone analysis of each screen,
// the measured tokens across all of them, and the design export of the look.

export interface AnalyzeInput {
  /** The site the captures came from, as the person gave it. */
  url: string;
  label: string;
  capturedAt: string;
  /** Pages and viewports, in the order they were captured. */
  captures: RawCapture[];
  /** What the host left out around the captures (robots.txt, page limits, budgets). */
  omissions?: Omission[];
  /**
   * Inspiration mode: keep the site's feel, not its identity. Brand fonts become placeholders and
   * image addresses, text and names are dropped before anything is analysed or saved.
   */
  inspiration?: boolean;
}

export interface AnalyzeResult {
  look: Look;
  /** The look's zip: look.json with its screenshots and clone evidence files. */
  zip: Uint8Array;
  design: CloneDesignExport | null;
}

const encoder = new TextEncoder();

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** The capture's style observation, the record its measured tokens are traced back to. */
function styleObservation(capture: RawCapture): Observation {
  const value = capture.page?.elements ?? [];
  return {
    schemaVersion: evidenceFamily,
    evidenceId: stableId('evidence', [
      capture.targetId,
      capture.routeId,
      capture.stateId,
      capture.captureProfileHash,
      'style',
    ]),
    contentHash: sha256(stableJson({ kind: 'style', value })),
    targetId: capture.targetId,
    routeId: capture.routeId,
    stateId: capture.stateId,
    captureProfileHash: capture.captureProfileHash,
    sourceUrl: capture.finalUrl,
    capturedAt: capture.capturedAt,
    kind: 'style',
    epistemicStatus: 'observed',
    coverage: capture.omissions.length === 0 ? 'complete' : 'partial',
    origin: capture.origin,
    method: 'playwright-computed-style-v1',
    provider: 'native-browser',
    value,
    evidenceIds: [],
    artifactIds: [],
    omissions: capture.omissions,
  };
}

/** The tokens' source for one capture: its style observation and the elements it measured. */
export function measuredSourceOf(capture: RawCapture): MeasuredSource {
  return {
    observations: [styleObservation(capture)],
    dom: { elements: capture.page?.elements ?? [], fonts: capture.page?.fonts ?? [] },
  };
}

function failureOmission(capture: RawCapture): Omission | null {
  const failure = capture.failure;
  if (!failure) return null;
  return {
    code: 'CAPTURE_FAILED',
    reason: `Capture failed (${failure.category}); observed HTTP ${failure.httpStatus ?? 'unknown'}.`,
    diagnostics: failure,
  };
}

function screenOf(capture: RawCapture): CapturedScreen {
  const page = capture.page;
  const screenshot = capture.screenshot ? decodeBase64(capture.screenshot) : undefined;
  // The clone file's bytes are the evidence as collected, so its id matches the host's own copy.
  const cloneBytes = capture.clone ? encoder.encode(JSON.stringify(capture.clone)) : undefined;
  const cloneReceipt =
    cloneBytes &&
    createArtifactReceipt({
      prefix: 'clone',
      category: 'evidence/clone',
      extension: 'json',
      mimeType: 'application/json',
      bytes: cloneBytes,
    });
  const clone: CloneEvidence | null = capture.clone;
  return {
    routeUrl: capture.requestedUrl,
    viewportId: capture.viewport.id,
    result: {
      finalUrl: capture.finalUrl,
      dom: { title: page?.title ?? '' },
      viewport: { width: capture.viewport.width },
      coverage: capture.coverage,
      ...(screenshot
        ? {
            screenshot: {
              bytes: screenshot,
              receipt: createArtifactReceipt({
                prefix: 'screen',
                category: 'evidence/screenshots',
                extension: 'png',
                mimeType: 'image/png',
                bytes: screenshot,
              }),
            },
          }
        : {}),
      ...(cloneBytes && cloneReceipt
        ? { clone: { bytes: cloneBytes, receipt: cloneReceipt } }
        : {}),
    },
    // The look's fonts come from here, so they skip faces that never loaded too.
    ...(clone && cloneReceipt
      ? {
          analysis: {
            id: cloneReceipt.artifactId,
            value: withShownFonts(analyzeClone(clone, cloneReceipt.artifactId), clone.fonts),
          },
        }
      : {}),
  };
}

/** Builds the look, its zip and its design export from a site's raw captures. */
export function analyzeCaptures(input: AnalyzeInput): AnalyzeResult {
  const screens: CapturedScreen[] = [];
  const captured: RawCapture[] = [];
  const omissions: Omission[] = [];
  for (const capture of input.inspiration ? inspirationCaptures(input.captures) : input.captures) {
    const failed = failureOmission(capture);
    if (failed) {
      omissions.push(failed);
      continue;
    }
    omissions.push(...capture.omissions);
    captured.push(capture);
    screens.push(screenOf(capture));
  }
  omissions.push(...(input.omissions ?? []));
  const measured = captured.length
    ? deriveDesignTokens(
        captured.map((capture) => ({
          targetId: capture.targetId,
          result: measuredSourceOf(capture),
        })),
      ).tokens
    : [];
  const { look, zip } = buildLook({
    url: input.url,
    label: input.label,
    capturedAt: input.capturedAt,
    screens,
    measured,
    omissions,
  });
  return { look, zip, design: lookDesignExport(look) };
}
