// The design-capture collector: a Playwright page in, a RawCapture out.
export type { CloneCaptureLimits } from './clone-evidence';
export { defaultCloneLimits, extractCloneEvidence } from './clone-evidence';
export type { CaptureViewport, CollectOptions } from './collect';
export { collectRawCapture, routeIdFor } from './collect';
export type { CaptureReadiness } from './readiness';
