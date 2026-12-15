import type { Locator, Page, Request, Response } from 'playwright-core';
import { cloneEvidenceVersion } from '../contract/clone-evidence';
import type { NavigationFailure, Omission } from '../contract/evidence';
import { type RawCapture, rawCaptureVersion } from '../contract/raw-capture';
import { sha256 } from '../core/hashing';
import { redactExportUrl } from '../core/redaction';
import { installCaptureProfile } from './capture-profile';
import {
  type CloneCaptureLimits,
  defaultCloneLimits,
  extractCloneEvidence,
} from './clone-evidence';
import {
  boundedLazyLoadScroll,
  type CaptureReadiness,
  type NetworkWatch,
  safeFontReceipts,
  sampleLayoutStability,
  watchNetwork,
} from './readiness';
import {
  defaultMaxLayoutElements,
  defaultMaxStyleElements,
  samplePage,
  sanitizeText,
} from './sample-page';
import { measureSensitiveMask } from './sensitive-mask';

// Captures one page at one viewport into a RawCapture. The host owns the browser context it hands
// over (viewport, locale, colour scheme, request routing and any network policy); the collector
// navigates the page, waits for it to settle and records what it shows.

export interface CaptureViewport {
  id: string;
  width: number;
  height: number;
  deviceScaleFactor?: number;
}

export interface CollectOptions {
  url: string;
  /** The viewport the page's context was created with. */
  viewport: CaptureViewport;
  /** Groups captures in the analysis; one site is one target. Defaults to `site`. */
  targetId?: string;
  routeId?: string;
  stateId?: string;
  origin?: RawCapture['origin'];
  /** Redacts URLs before they leave the page. Defaults to removing credentials and secrets. */
  redactUrl?: (url: string) => string;
  readyTimeoutMs?: number;
  /** What to wait for after navigating. Defaults to `domcontentloaded`. */
  waitFor?: CaptureReadiness;
  /**
   * Deny WebRTC, WebTransport, event streams and workers, recording each attempt. Defaults to
   * true; an app capturing its own pages may need them.
   */
  blockTransports?: boolean;
  /** Stop animations and transitions before sampling. Defaults to true. */
  freezeMotion?: boolean;
  maxDomNodes?: number;
  /** Elements sampled for computed styles, spread across the page. */
  maxStyleElements?: number;
  /** Visible elements whose box and drawn styles are recorded. */
  maxLayoutElements?: number;
  /**
   * CSS selectors for areas to hide before the capture (an original's brand, its marketing copy):
   * hidden in the screenshot and left out of every sample, as `data-capture-skip` areas are.
   */
  hide?: string[];
  /** Limits for the clone evidence, or false to skip it. */
  clone?: false | CloneCaptureLimits;
  screenshot?: boolean;
  /** The context settings the host rendered with, recorded in the capture profile hash. */
  profile?: {
    locale?: string;
    timezoneId?: string;
    colorScheme?: 'light' | 'dark';
    reducedMotion?: 'reduce' | 'no-preference';
  };
}

const noHeaders: NavigationFailure['headers'] = {
  server: null,
  'content-type': null,
  'cf-ray': null,
  'cf-mitigated': null,
};

/** The route id a site's page gets: stable for the same address. */
export function routeIdFor(targetId: string, url: URL): string {
  return `route-${sha256(`${targetId}\n${url.origin}${url.pathname}${url.search}`).slice(0, 20)}`;
}

function safeDiagnosticHeader(value: string | undefined): string | null {
  if (value === undefined) return null;
  const clean = [...value]
    .map((char) => {
      const code = char.charCodeAt(0);
      return code >= 32 && (code < 127 || code > 159) ? char : /\s/.test(char) ? ' ' : '';
    })
    .join('');
  const urlsRedacted = clean.replace(/https?:\/\/[^\s]+/gi, (url) => redactExportUrl(url));
  return sanitizeText(urlsRedacted)
    .replace(
      /\b([a-z0-9_-]*(?:token|secret|password|authorization|api[_-]?key|session|cookie|credential|signature)[a-z0-9_-]*)\s*[:=]\s*[^\s;,]+/gi,
      '$1=[REDACTED]',
    )
    .slice(0, 256);
}

function safeSourceUrl(redactUrl: (url: string) => string, url: string): string {
  const redacted = redactUrl(url);
  if (redacted.length <= 2048) return redacted;
  try {
    const bounded = new URL(redacted);
    bounded.search = '';
    bounded.hash = '';
    if (bounded.toString().length > 2048) bounded.pathname = '/[TRUNCATED_PATH]';
    return bounded.toString();
  } catch {
    return '[INVALID_URL]';
  }
}

function safeErrorText(error: unknown, redactUrl: (url: string) => string): string {
  const message = error instanceof Error ? error.message : 'Capture operation failed.';
  return message.replace(/https?:\/\/[^\s"'<>]+/gi, (matched) => redactUrl(matched)).slice(0, 240);
}

function profileHash(options: CollectOptions, fontReceipts: unknown): string {
  return sha256(
    JSON.stringify({
      viewport: options.viewport,
      locale: options.profile?.locale ?? 'en-US',
      timezoneId: options.profile?.timezoneId ?? 'UTC',
      colorScheme: options.profile?.colorScheme ?? 'light',
      reducedMotion: options.profile?.reducedMotion ?? 'reduce',
      serviceWorkers: 'blocked',
      readiness: 'domcontentloaded-fonts-images-stability-v1',
      ...(options.waitFor === 'load-and-network-quiet' ? { waitFor: options.waitFor } : {}),
      ...(options.blockTransports === false ? { blockTransports: false } : {}),
      ...(options.freezeMotion === false ? { freezeMotion: false } : {}),
      ...(options.hide?.length ? { hide: options.hide } : {}),
      ...(options.clone !== false ? { clone: cloneEvidenceVersion } : {}),
      fontReceipts,
    }),
  );
}

/**
 * Hides the areas the selectors match: invisible in the screenshot, and marked `data-capture-skip`
 * so the samples and clone evidence leave them out. Returns the selectors that aren't valid CSS.
 */
async function hideAreas(page: Page, selectors: string[]): Promise<string[]> {
  return page.evaluate((selectors) => {
    const invalid: string[] = [];
    const rules: string[] = [];
    for (const selector of selectors) {
      try {
        for (const element of document.querySelectorAll(selector))
          element.setAttribute('data-capture-skip', 'hidden');
        rules.push(`${selector}{visibility:hidden!important}`);
      } catch {
        invalid.push(selector);
      }
    }
    const style = document.createElement('style');
    style.setAttribute('data-sidecut-hide', 'true');
    style.textContent = rules.join('\n');
    document.head.appendChild(style);
    return invalid;
  }, selectors);
}

/** Captures the page at `options.url` into a RawCapture; a page that fails says why in `failure`. */
export async function collectRawCapture(page: Page, options: CollectOptions): Promise<RawCapture> {
  const redactUrl = options.redactUrl ?? redactExportUrl;
  const requested = new URL(options.url);
  const targetId = options.targetId ?? 'site';
  const routeId = options.routeId ?? routeIdFor(targetId, requested);
  const stateId = options.stateId ?? `${routeId}-default-${options.viewport.id}`;
  const readyTimeoutMs = Math.max(1_000, Math.min(options.readyTimeoutMs ?? 30_000, 30_000));
  const maxDomNodes = Math.max(100, Math.min(options.maxDomNodes ?? 20_000, 20_000));
  const maxStyleElements = options.maxStyleElements ?? defaultMaxStyleElements;
  const maxLayoutElements = options.maxLayoutElements ?? defaultMaxLayoutElements;
  const omissions: Omission[] = [];
  const readiness: RawCapture['readiness'] = {
    domContentLoaded: false,
    fontsReady: false,
    imagesComplete: false,
    layoutStable: false,
    scrolledForLazyContent: false,
  };
  let sensitiveMask: RawCapture['sensitiveMask'] = {
    locatorCount: 0,
    boxedLocatorCount: 0,
    maskedAreaCssPixels: 0,
    maskFraction: 0,
    withheld: false,
  };
  let requestCount = 0;
  let navigationResponse:
    | { url: string; status: number; headers: NavigationFailure['headers'] }
    | undefined;
  let blockedNavigation = false;
  let navigationTimedOut = false;
  let navigationFailed = false;

  const observeResponse = (response: Response) => {
    const request = response.request();
    if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return;
    const headers = response.headers();
    navigationResponse = {
      url: safeSourceUrl(redactUrl, response.url()).slice(0, 2048),
      status: response.status(),
      headers: {
        server: safeDiagnosticHeader(headers.server),
        'content-type': safeDiagnosticHeader(headers['content-type']),
        'cf-ray': safeDiagnosticHeader(headers['cf-ray']),
        'cf-mitigated': safeDiagnosticHeader(headers['cf-mitigated']),
      },
    };
  };
  const countRequest = () => {
    requestCount++;
  };
  const observeFailure = (request: Request) => {
    // A host's request routing refuses a destination by aborting it as blocked by the client.
    if (
      request.isNavigationRequest() &&
      request.frame() === page.mainFrame() &&
      /ERR_BLOCKED_BY_CLIENT/.test(request.failure()?.errorText ?? '')
    )
      blockedNavigation = true;
  };
  const waitForNetwork = options.waitFor === 'load-and-network-quiet';
  let network: NetworkWatch | undefined;
  const capturedAtStart = new Date().toISOString();
  // Listeners go on inside the try, so its finally takes them off whatever throws.
  try {
    page.on('request', countRequest);
    page.on('response', observeResponse);
    page.on('requestfailed', observeFailure);
    page.setDefaultNavigationTimeout(readyTimeoutMs);
    page.setDefaultTimeout(readyTimeoutMs);
    await installCaptureProfile(page, {
      blockTransports: options.blockTransports,
      freezeMotion: options.freezeMotion,
    });
    if (waitForNetwork) network = watchNetwork(page);
    try {
      const response = await page.goto(requested.toString(), {
        waitUntil: 'domcontentloaded',
        timeout: readyTimeoutMs,
      });
      if (response) observeResponse(response);
      if (!response || response.status() >= 400)
        throw new Error(`Navigation returned HTTP ${response?.status() ?? 'no response'}.`);
      readiness.domContentLoaded = true;
    } catch (error) {
      navigationTimedOut = error instanceof Error && error.name === 'TimeoutError';
      navigationFailed = true;
      throw error;
    }
    if (network) {
      readiness.loaded = await network.waitForLoad(readyTimeoutMs);
      if (!readiness.loaded)
        omissions.push({
          code: 'LOAD_TIMEOUT',
          reason: 'The load event did not fire before the bounded timeout.',
        });
      readiness.networkQuiet = await network.waitForQuiet(Math.min(readyTimeoutMs, 10_000));
      if (!readiness.networkQuiet)
        omissions.push({
          code: 'NETWORK_NOT_QUIET',
          reason: 'Requests were still in flight when the bounded wait for a quiet network ended.',
        });
    }

    try {
      readiness.fontsReady = await page.evaluate(
        async (timeout) =>
          Promise.race([
            document.fonts.ready.then(() => true),
            new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeout)),
          ]),
        Math.min(readyTimeoutMs, 5_000),
      );
    } catch {
      readiness.fontsReady = false;
    }
    if (!readiness.fontsReady)
      omissions.push({
        code: 'FONT_READINESS_TIMEOUT',
        reason: 'Font loading did not settle before the bounded timeout.',
      });
    try {
      readiness.scrolledForLazyContent = await boundedLazyLoadScroll(page);
    } catch {
      omissions.push({
        code: 'LAZY_SCROLL_FAILED',
        reason: 'Bounded lazy-content scroll could not complete.',
      });
    }
    try {
      readiness.imagesComplete = await page.evaluate(() =>
        [...document.images].every((image) => image.complete),
      );
    } catch {
      readiness.imagesComplete = false;
    }
    if (!readiness.imagesComplete)
      omissions.push({
        code: 'IMAGE_INCOMPLETE',
        reason: 'One or more images were incomplete at capture time.',
      });
    readiness.layoutStable = await sampleLayoutStability(page, Math.min(readyTimeoutMs, 2_000));
    if (!readiness.layoutStable)
      omissions.push({
        code: 'LAYOUT_UNSTABLE',
        reason: 'Layout did not remain stable during the bounded sample.',
      });

    const deniedTransports = await page
      .evaluate(
        () =>
          ((globalThis as Record<string, unknown>).__cloneLabDeniedTransportAttempts as
            | string[]
            | undefined) ?? [],
      )
      .catch((error: unknown) => {
        omissions.push({
          code: 'TRANSPORT_AUDIT_UNAVAILABLE',
          reason: safeErrorText(error, redactUrl),
        });
        return [] as string[];
      });
    for (const transport of new Set(deniedTransports))
      omissions.push({
        code: 'UNSUPPORTED_TRANSPORT',
        field: transport,
        reason: `${transport} use was denied by the capture profile.`,
      });

    if (options.hide?.length) {
      const invalid = await hideAreas(page, options.hide);
      for (const selector of invalid)
        omissions.push({
          code: 'HIDE_SELECTOR_INVALID',
          field: selector.slice(0, 200),
          reason: 'A hide selector is not valid CSS, so nothing was hidden for it.',
        });
    }

    const sample = () =>
      samplePage(page, redactUrl, maxDomNodes, maxStyleElements, maxLayoutElements);
    let { dom } = await sample();
    if (dom.collectionError?.includes('Execution context was destroyed')) {
      await page
        .waitForLoadState('domcontentloaded', { timeout: Math.min(readyTimeoutMs, 3_000) })
        .catch(() => undefined);
      ({ dom } = await sample());
    }
    if (dom.nodeCount === 0)
      throw new Error(`No document was captured: ${dom.collectionError ?? 'empty document'}`);
    if (dom.collectionError)
      omissions.push({ code: 'DOM_EXTRACT_FAILED', reason: dom.collectionError });
    if (dom.truncated)
      omissions.push({
        code: 'DOM_TRUNCATED',
        reason: `DOM serialization was bounded to ${maxDomNodes} nodes.`,
      });

    let screenshot: string | null = null;
    if (options.screenshot !== false) {
      const masks: Locator[] = dom.sensitiveLocators.map((selector) => page.locator(selector));
      sensitiveMask = await measureSensitiveMask(
        masks,
        options.viewport.width,
        options.viewport.height,
      );
      if (dom.truncated || dom.collectionError) sensitiveMask.withheld = true;
      if (sensitiveMask.locatorCount > 0)
        omissions.push({
          code: 'SENSITIVE_REGION_MASKED',
          reason: `${sensitiveMask.locatorCount} sensitive locator(s) masked; estimated coverage ${sensitiveMask.maskFraction.toFixed(4)} of the viewport.`,
        });
      if (sensitiveMask.withheld)
        omissions.push({
          code: 'SENSITIVE_REGION_GEOMETRY_UNAVAILABLE',
          reason:
            'A visible sensitive region could not be bounded safely, so the screenshot was withheld.',
        });
      else
        try {
          const png = await page.screenshot({
            type: 'png',
            fullPage: false,
            animations: 'disabled',
            caret: 'hide',
            mask: masks,
          });
          screenshot = Buffer.from(png).toString('base64');
        } catch (error) {
          omissions.push({ code: 'SCREENSHOT_FAILED', reason: safeErrorText(error, redactUrl) });
        }
    }

    // Clone evidence is best effort: a failure becomes an omission, never a failed capture.
    let clone: RawCapture['clone'] = null;
    if (options.clone !== false)
      try {
        clone = await extractCloneEvidence(
          page,
          redactUrl,
          {
            width: options.viewport.width,
            height: options.viewport.height,
            deviceScaleFactor: options.viewport.deviceScaleFactor ?? 1,
          },
          options.clone ?? defaultCloneLimits,
        );
        if (clone.truncated)
          omissions.push({
            code: 'CLONE_TRUNCATED',
            field: clone.limit ?? 'nodes',
            reason: `Clone evidence stopped at the ${clone.limit ?? 'node'} limit after ${clone.nodeCount} elements.`,
          });
        const unreadable = clone.stylesheets.filter((sheet) => sheet.omission).length;
        if (unreadable)
          omissions.push({
            code: 'CLONE_STYLESHEET_PARTIAL',
            reason: `${unreadable} stylesheet(s) were cross-origin or over the byte limit; computed styles still cover their effect.`,
          });
        if (clone.droppedSvgs)
          omissions.push({
            code: 'CLONE_SVG_DROPPED',
            reason: `${clone.droppedSvgs} inline SVG(s) were too large or not safe to export.`,
          });
      } catch (error) {
        omissions.push({ code: 'CLONE_CAPTURE_FAILED', reason: safeErrorText(error, redactUrl) });
      }

    const captureProfileHash = profileHash(options, await safeFontReceipts(page));
    return {
      version: rawCaptureVersion,
      targetId,
      routeId,
      stateId,
      requestedUrl: safeSourceUrl(redactUrl, requested.toString()),
      finalUrl: safeSourceUrl(redactUrl, page.url()),
      capturedAt: new Date().toISOString(),
      viewport: options.viewport,
      captureProfileHash,
      origin: options.origin ?? 'public-source',
      httpStatus: navigationResponse?.status ?? null,
      readiness,
      failure: null,
      page: dom,
      screenshot,
      sensitiveMask,
      clone,
      coverage: omissions.length === 0 ? 'complete' : 'partial',
      omissions,
    };
  } catch {
    const pageUrl = page.url();
    const category: NavigationFailure['category'] = blockedNavigation
      ? 'blocked-destination'
      : navigationTimedOut
        ? 'timeout'
        : navigationResponse && navigationResponse.status >= 400
          ? 'http-error'
          : navigationFailed
            ? 'no-response'
            : 'capture-error';
    return {
      version: rawCaptureVersion,
      targetId,
      routeId,
      stateId,
      requestedUrl: safeSourceUrl(redactUrl, requested.toString()),
      finalUrl: safeSourceUrl(redactUrl, /^https?:\/\//i.test(pageUrl) ? pageUrl : requested.href),
      capturedAt: capturedAtStart,
      viewport: options.viewport,
      captureProfileHash: profileHash(options, []),
      origin: options.origin ?? 'public-source',
      httpStatus: navigationResponse?.status ?? null,
      readiness,
      failure: {
        targetId: targetId.slice(0, 200),
        routeId: routeId.slice(0, 200),
        viewportId: options.viewport.id.slice(0, 200),
        requestedUrl: safeSourceUrl(redactUrl, requested.toString()).slice(0, 2048),
        finalUrl:
          navigationResponse?.url ??
          (/^https?:\/\//i.test(pageUrl) ? safeSourceUrl(redactUrl, pageUrl).slice(0, 2048) : null),
        category,
        httpStatus: navigationResponse?.status ?? null,
        headers: navigationResponse?.headers ?? noHeaders,
        requestCount,
        capturedAt: new Date().toISOString(),
      },
      page: null,
      screenshot: null,
      sensitiveMask,
      clone: null,
      coverage: 'partial',
      omissions: [],
    };
  } finally {
    network?.stop();
    page.off('request', countRequest);
    page.off('response', observeResponse);
    page.off('requestfailed', observeFailure);
  }
}
