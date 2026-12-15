// Captures one screen of a running page with the computed styles behind it, using Playwright and
// the bundled design-capture engine, so a builder can match sizes, type, colours, corners, shadows
// and spacing instead of reading them off a screenshot.
//   node capture-styles.cjs <url> <width>x<height> <out.png> [--full-page] [--hide <selector>]...
// Writes <out.png> and <out>.styles.json beside it: the page's most used values (tokens) and every
// visible element's box and styles. --hide hides an area (another product's logo, brand or copy)
// before capturing, and hidden elements stay out of the file. A page that answers with an error
// status is refused.
// Bundled into plugins/sidecut-solo/scripts/capture-styles.cjs by scripts/build-capture.ts;
// Playwright is resolved at runtime from PLAYWRIGHT_PATH, the current project, or Node's path.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type * as Playwright from 'playwright-core';
import { collectRawCapture } from '../engines/design-capture/collector';
import { stylesView } from '../engines/design-capture/core';

export interface CaptureOptions {
  url: string;
  width: number;
  height: number;
  output: string;
  fullPage: boolean;
  hide: string[];
}

export function parse(args: string[]): CaptureOptions | null {
  const [url, size, output, ...rest] = args;
  const viewport = /^(\d+)x(\d+)$/.exec(size ?? '');
  const hide: string[] = [];
  let fullPage = false;
  for (let i = 0; i < rest.length; i++) {
    const next = rest[i + 1];
    if (rest[i] === '--full-page') fullPage = true;
    else if (rest[i] === '--hide' && next) {
      hide.push(next);
      i++;
    } else return null;
  }
  if (!url || !viewport || !output?.endsWith('.png')) return null;
  const width = Number(viewport[1]);
  const height = Number(viewport[2]);
  if (width < 1 || height < 1) return null;
  return { url, width, height, output, fullPage, hide };
}

/**
 * Waits for load, then up to 5 s of network quiet. The engine moves on at DOMContentLoaded, and an
 * app often fills its screen from a fetch after that.
 */
export function waitForQuiet(page: Pick<Playwright.Page, 'goto' | 'waitForLoadState'>): void {
  const goto = page.goto.bind(page);
  page.goto = async (url, gotoOptions) => {
    const response = await goto(url, { ...gotoOptions, waitUntil: 'load' });
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
    return response;
  };
}

/** Resolves Playwright from PLAYWRIGHT_PATH, the current working directory, or Node's default path. */
function loadPlaywright(): typeof Playwright {
  const envPath = process.env.PLAYWRIGHT_PATH?.trim();
  if (envPath) return require(envPath) as typeof Playwright;
  const loaders = [createRequire(join(process.cwd(), 'package.json')), require];
  for (const loader of loaders) {
    for (const pkg of ['playwright-core', 'playwright']) {
      try {
        return loader(pkg) as typeof Playwright;
      } catch {
        // Try the next candidate.
      }
    }
  }
  throw new Error(
    'Playwright is required to capture screens. Install `playwright` or `playwright-core` in the project, or set PLAYWRIGHT_PATH to it.',
  );
}

async function main() {
  const options = parse(process.argv.slice(2));
  if (!options) {
    console.error(
      'Usage: node capture-styles.cjs <url> <width>x<height> <out.png> [--full-page] [--hide <selector>]...',
    );
    process.exit(2);
  }
  const { chromium } = loadPlaywright();
  const executablePath = process.env.CHROMIUM_PATH?.trim();
  const browser = await chromium.launch(executablePath ? { executablePath } : undefined);
  try {
    const page = await browser.newPage({
      viewport: { width: options.width, height: options.height },
    });
    waitForQuiet(page);
    const capture = await collectRawCapture(page, {
      url: options.url,
      viewport: {
        id: `${options.width}x${options.height}`,
        width: options.width,
        height: options.height,
      },
      origin: 'owned-fixture',
      hide: options.hide,
      screenshot: false,
      clone: false,
    });
    if (capture.failure)
      throw new Error(
        `The page could not be captured (${capture.failure.category}${capture.httpStatus ? `, HTTP ${capture.httpStatus}` : ''}).`,
      );
    const badHide = capture.omissions.find((omission) => omission.code === 'HIDE_SELECTOR_INVALID');
    if (badHide) throw new Error(`A --hide selector is not valid: ${badHide.reason}`);
    const styles = stylesView(capture);
    if (!styles) throw new Error('The page could not be captured.');
    mkdirSync(dirname(options.output), { recursive: true });
    await page.screenshot({
      path: options.output,
      fullPage: options.fullPage,
      animations: 'disabled',
      caret: 'hide',
    });
    const stylesPath = options.output.replace(/\.png$/, '.styles.json');
    writeFileSync(stylesPath, `${JSON.stringify(styles, null, 2)}\n`);
    console.log(
      JSON.stringify({
        screenshot: options.output,
        styles: stylesPath,
        elements: styles.elements.length,
        ...(styles.truncated ? { truncated: true } : {}),
        ...(capture.omissions.length
          ? { omitted: capture.omissions.map((omission) => omission.code) }
          : {}),
      }),
    );
  } finally {
    await browser.close();
  }
}

if (require.main === module)
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
