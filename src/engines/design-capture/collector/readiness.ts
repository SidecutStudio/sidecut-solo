import type { Page, Request } from 'playwright-core';

// Waits, each bounded, for a page to settle before it is sampled: lazy content scrolled in,
// animations finished, layout stable, and on request the page loaded with its network quiet.

/**
 * What a capture waits for after navigating. `domcontentloaded` (the default) samples once the
 * document is parsed; `load-and-network-quiet` also waits for the load event and then for a spell
 * with no request in flight, for pages that fetch their content after load.
 */
export type CaptureReadiness = 'domcontentloaded' | 'load-and-network-quiet';

/** How long the network must stay idle to count as quiet. */
const networkQuietMs = 500;

export interface NetworkWatch {
  /** Waits, bounded, for the load event; true when it fired in time. */
  waitForLoad(timeoutMs: number): Promise<boolean>;
  /** Waits, bounded, for no request in flight for half a second; true when that happened in time. */
  waitForQuiet(timeoutMs: number): Promise<boolean>;
  stop(): void;
}

/** Starts counting the page's requests in flight; call before navigating so none are missed. */
export function watchNetwork(page: Page): NetworkWatch {
  const inFlight = new Set<Request>();
  let lastChange = Date.now();
  const started = (request: Request) => {
    inFlight.add(request);
    lastChange = Date.now();
  };
  const ended = (request: Request) => {
    if (inFlight.delete(request)) lastChange = Date.now();
  };
  page.on('request', started);
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  return {
    async waitForLoad(timeoutMs) {
      const loaded = await page
        .waitForLoadState('load', { timeout: timeoutMs })
        .then(() => true)
        .catch(() => false);
      // Quiet counts from load, so a fetch the page starts just after it isn't missed.
      lastChange = Date.now();
      return loaded;
    },
    async waitForQuiet(timeoutMs) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (inFlight.size === 0 && Date.now() - lastChange >= networkQuietMs) return true;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return inFlight.size === 0 && Date.now() - lastChange >= networkQuietMs;
    },
    stop() {
      page.off('request', started);
      page.off('requestfinished', ended);
      page.off('requestfailed', ended);
    },
  };
}

export async function boundedLazyLoadScroll(page: Page): Promise<boolean> {
  const dimensions = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    viewport: innerHeight,
  }));
  const steps = Math.max(
    1,
    Math.min(8, Math.ceil(dimensions.height / Math.max(1, dimensions.viewport))),
  );
  for (let index = 0; index < steps; index++) {
    await page.evaluate(
      ({ index, steps, height }) =>
        window.scrollTo(0, Math.floor((height - innerHeight) * ((index + 1) / steps))),
      { index, steps, height: dimensions.height },
    );
    await page.waitForTimeout(100);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await settleAnimations(page, 2_000);
  return dimensions.height > dimensions.viewport;
}

/**
 * Wait, bounded, for finite animations and transitions to finish. Sites that fade
 * content in as it scrolls into view would otherwise be captured mid-fade, blank.
 */
async function settleAnimations(page: Page, timeoutMs: number): Promise<void> {
  await page
    .evaluate(async (timeout) => {
      const start = performance.now();
      await new Promise((resolve) => setTimeout(resolve, 150));
      while (performance.now() - start < timeout) {
        const running = document.getAnimations().filter((animation) => {
          const end = animation.effect?.getComputedTiming().endTime;
          return animation.playState === 'running' && typeof end === 'number' && end < 10_000;
        });
        if (!running.length) return;
        await Promise.race([
          Promise.all(running.map((animation) => animation.finished.catch(() => undefined))),
          new Promise((resolve) => setTimeout(resolve, 250)),
        ]);
      }
    }, timeoutMs)
    .catch(() => undefined);
}

export async function sampleLayoutStability(page: Page, timeoutMs: number): Promise<boolean> {
  try {
    return await page.evaluate(async (timeout) => {
      function measure() {
        const root = document.documentElement;
        const body = document.body;
        return [
          root.scrollWidth,
          root.scrollHeight,
          body?.getBoundingClientRect().height ?? 0,
        ].join(':');
      }
      const start = performance.now();
      let prior = measure();
      let stableSamples = 0;
      while (performance.now() - start < timeout) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        const current = measure();
        stableSamples = current === prior ? stableSamples + 1 : 0;
        if (stableSamples >= 3) return true;
        prior = current;
      }
      return false;
    }, timeoutMs);
  } catch {
    return false;
  }
}

export async function safeFontReceipts(
  page: Page,
): Promise<Array<{ family: string; status: string }>> {
  try {
    return await page.evaluate(() =>
      [...document.fonts]
        .slice(0, 50)
        .map((font) => ({ family: font.family.slice(0, 100), status: font.status })),
    );
  } catch {
    return [];
  }
}
