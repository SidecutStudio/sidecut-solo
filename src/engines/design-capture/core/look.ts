import { strToU8, zipSync } from 'fflate';
import type { CloneAnalysis } from '../contract/clone-analysis';
import type { ArtifactReceipt, NavigationFailure } from '../contract/evidence';
import { type Look, lookPath, lookSchema, lookVersion } from '../contract/look';

// Turns captured screens into a look and the one zip that holds it with its files. Pure:
// everything it needs is passed in.

/** What a look needs from one captured screen. */
export interface LookScreenSource {
  finalUrl: string;
  dom: { title: string };
  viewport: { width: number };
  coverage: 'complete' | 'partial';
  screenshot?: { bytes: Uint8Array; receipt: ArtifactReceipt };
  /** The clone evidence file the analysis's sources point into. */
  clone?: { bytes: Uint8Array; receipt: ArtifactReceipt };
}

export type CapturedScreen = {
  routeUrl: string;
  viewportId: string;
  result: LookScreenSource;
  analysis?: { id: string; value: CloneAnalysis };
};
type Measured = {
  category: string;
  value: string;
  occurrenceCount: number;
  sourceSelectors: string[];
};
type Omission = { code: string; reason: string; diagnostics?: NavigationFailure };

const categories = [
  'color',
  'font-family',
  'font-size',
  'font-weight',
  'spacing',
  'radius',
  'shadow',
] as const;
const devices: Record<string, Look['pages'][number]['screens'][number]['device']> = {
  desktop: 'desktop',
  tablet: 'tablet',
  mobile: 'mobile',
};

const validUrl = (value: string) => {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
      ? url.href.slice(0, 2000)
      : null;
  } catch {
    return null;
  }
};

// Why nothing could be captured, from the first page that failed to load.
function failureOf(omissions: Omission[]): Look['failure'] {
  const receipt = omissions.find((item) => item.diagnostics)?.diagnostics;
  // Nothing loaded at all: the first reason given (a refused address, robots.txt) says why.
  if (!receipt)
    return {
      kind: 'load-failed',
      url: null,
      httpStatus: null,
      detail: omissions[0]?.reason.slice(0, 120) ?? 'no page could be captured',
    };
  // Some sites answer bots with made-up codes (LinkedIn's 999); only real HTTP statuses count.
  const status =
    receipt.httpStatus && receipt.httpStatus >= 100 && receipt.httpStatus <= 599
      ? receipt.httpStatus
      : null;
  const blocked =
    receipt.headers['cf-mitigated'] === 'challenge' ||
    (status === 403 && receipt.headers.server === 'cloudflare');
  return {
    kind: blocked ? 'blocked' : status ? 'http-error' : 'load-failed',
    url: validUrl(receipt.requestedUrl),
    httpStatus: status,
    detail:
      receipt.httpStatus && !status
        ? `the site answered ${receipt.httpStatus}`
        : receipt.category.slice(0, 120),
  };
}

export function buildLook(input: {
  url: string;
  label: string;
  capturedAt: string;
  screens: CapturedScreen[];
  measured: Measured[];
  omissions: Omission[];
}): { look: Look; zip: Uint8Array } {
  const files: Record<string, Uint8Array> = {};
  const listed: Look['files'] = [];
  const keep = (
    receipt: {
      artifactId: string;
      bundlePath: string;
      mimeType: string;
      sha256: string;
      byteLength: number;
    },
    bytes: Uint8Array,
  ) => {
    if (files[receipt.bundlePath]) return;
    files[receipt.bundlePath] = bytes;
    listed.push({
      artifactId: receipt.artifactId,
      bundlePath: receipt.bundlePath,
      mimeType: receipt.mimeType,
      sha256: receipt.sha256,
      byteLength: receipt.byteLength,
    });
  };

  const pages = new Map<string, Look['pages'][number]>();
  for (const screen of input.screens) {
    const { result } = screen;
    const page = pages.get(screen.routeUrl) ?? {
      url: validUrl(result.finalUrl) ?? input.url,
      title: result.dom.title.trim().slice(0, 200) || null,
      screens: [],
    };
    pages.set(screen.routeUrl, page);
    if (result.screenshot) {
      keep(result.screenshot.receipt, result.screenshot.bytes);
      const device = devices[screen.viewportId];
      if (device && page.screens.length < 6)
        page.screens.push({
          device,
          path: result.screenshot.receipt.bundlePath,
          width: result.viewport.width,
        });
    }
    // The element tree the site's design came from, which the analysis's sources point into.
    if (result.clone) keep(result.clone.receipt, result.clone.bytes);
  }

  // The site's own design from the first desktop screen that has one, else any screen.
  const analysis =
    input.screens.find((screen) => screen.analysis && screen.viewportId === 'desktop')?.analysis ??
    input.screens.find((screen) => screen.analysis)?.analysis ??
    null;

  const measured = Object.fromEntries(
    categories.map((category) => [
      category,
      input.measured
        .filter(
          (item) =>
            item.category === category &&
            item.value.length <= 160 &&
            Number.isSafeInteger(item.occurrenceCount) &&
            item.occurrenceCount > 0,
        )
        .sort((a, b) => b.occurrenceCount - a.occurrenceCount)
        .slice(0, 64)
        .map((item) => ({
          value: item.value,
          uses: item.occurrenceCount,
          selectors: item.sourceSelectors.filter((selector) => selector.length <= 400).slice(0, 12),
        })),
    ]),
  ) as Look['measured'];

  const failure = input.screens.length ? null : failureOf(input.omissions);
  const notes = [...new Set(input.omissions.map((item) => item.reason.slice(0, 400)))].slice(
    0,
    200,
  );
  const look = lookSchema.parse({
    schemaVersion: lookVersion,
    site: { url: input.url, label: input.label.slice(0, 160) },
    capturedAt: input.capturedAt,
    coverage: failure
      ? 'blocked'
      : input.screens.every((screen) => screen.result.coverage === 'complete') &&
          !input.omissions.length
        ? 'complete'
        : 'partial',
    failure,
    analysis: failure ? null : analysis,
    measured,
    pages: [...pages.values()].slice(0, 6),
    notes,
    files: listed.slice(0, 500),
  } satisfies Look);

  // Screenshots are already compressed, so they're stored as they are.
  const zip = zipSync({
    [lookPath]: strToU8(JSON.stringify(look)),
    ...Object.fromEntries(
      Object.entries(files).map(([path, bytes]) => [
        path,
        [bytes, { level: path.endsWith('.png') ? 0 : 6 }] as const,
      ]),
    ),
  });
  return { look, zip };
}
