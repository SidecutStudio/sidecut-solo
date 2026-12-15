// Evidence records: what was observed on a page and what the analysis derived from it, each
// keeping the target, route, state and capture profile it came from.

/** Wire family of evidence records; readers still accept family 1. */
export const evidenceFamily = 'replicalab/2' as const;
type EvidenceFamily = 'replicalab/1' | typeof evidenceFamily;

type EpistemicStatus = 'observed' | 'derived' | 'hypothesis' | 'unknown';
type Coverage = 'complete' | 'partial' | 'blocked' | 'unavailable';
type Origin = 'public-source' | 'owned-fixture';
type ObservationKind =
  | 'page'
  | 'layout'
  | 'style'
  | 'text'
  | 'asset'
  | 'network-metadata'
  | 'interaction'
  | 'catalog-field'
  | 'policy';

/** A file kept with a capture, named by its content. */
export interface ArtifactReceipt {
  artifactId: string;
  kvsKey: string;
  bundlePath: string;
  mimeType: string;
  sha256: string;
  byteLength: number;
  visibility: 'private-analysis' | 'redistributable';
}

/** Why a page couldn't be captured, with only export-safe response details. */
export interface NavigationFailure {
  targetId: string;
  routeId: string;
  viewportId: string;
  requestedUrl: string;
  finalUrl: string | null;
  category: 'http-error' | 'timeout' | 'blocked-destination' | 'no-response' | 'capture-error';
  httpStatus: number | null;
  headers: {
    server: string | null;
    'content-type': string | null;
    'cf-ray': string | null;
    'cf-mitigated': string | null;
  };
  requestCount: number;
  capturedAt: string;
}

/** Something a capture left out or couldn't see, in plain words. */
export interface Omission {
  code: string;
  field?: string;
  reason: string;
  diagnostics?: NavigationFailure;
}

export interface Observation<T = unknown> {
  schemaVersion: EvidenceFamily;
  evidenceId: string;
  contentHash: string;
  targetId: string;
  routeId: string;
  stateId: string;
  captureProfileHash: string;
  sourceUrl: string;
  capturedAt: string;
  kind: ObservationKind;
  epistemicStatus: EpistemicStatus;
  coverage: Coverage;
  origin: Origin;
  method: string;
  provider: 'native-browser' | 'native-http' | 'firecrawl';
  value: T;
  evidenceIds: string[];
  artifactIds: string[];
  omissions: Omission[];
}
