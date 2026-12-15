import type { Page } from 'playwright-core';
import type { SampledAsset, SampledPage } from '../contract/raw-capture';
import { redactSecretText } from '../core/redaction';

// Samples the page's painted elements for computed styles, spread across the whole page, with its
// fonts, assets and links, and records every visible element's box and drawn styles. Open shadow
// roots are walked like plain markup. Private regions and secret-looking text never leave the page.

export const defaultMaxStyleElements = 300;
export const defaultMaxLayoutElements = 1500;

/** The styles each layout element records (Reference Rebuild's capture-styles set). */
const layoutProperties = [
  'display',
  'position',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-transform',
  'text-align',
  'color',
  'background-color',
  'background-image',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-radius',
  'box-shadow',
  'outline',
  'opacity',
  'padding',
  'margin',
  'gap',
  'flex-direction',
  'align-items',
  'justify-content',
  'grid-template-columns',
  'grid-template-rows',
  'overflow',
  'white-space',
  'text-overflow',
  'cursor',
  'transition',
];

/** Values that draw nothing, left out of layout elements so each lists only what it sets. */
const quietValues = [
  'none',
  'normal',
  'auto',
  'visible',
  '0px',
  '0px none rgb(0, 0, 0)',
  'rgba(0, 0, 0, 0)',
  'static',
  'start',
  'stretch',
  'row',
  'clip',
  'all',
  '1',
];

export function sanitizeText(value: string): string {
  return redactSecretText(value).replace(/\s+/g, ' ').trim();
}

function redactCssUrls(value: string, redactUrl: (url: string) => string): string {
  return value.replace(/url\((["']?)([^"')]+)\1\)/g, (match, quote: string, url: string) =>
    url.startsWith('data:') ? match : `url(${quote}${redactUrl(url)}${quote})`,
  );
}

export async function samplePage(
  page: Page,
  redactUrl: (url: string) => string,
  maxNodes: number,
  maxStyleElements: number,
  maxLayoutElements = defaultMaxLayoutElements,
): Promise<{ dom: SampledPage; navigationLinks: string[] }> {
  try {
    const raw = await page.evaluate(
      ({ maxNodes, maxStyleElements, maxLayoutElements, layoutProperties, quietValues }) => {
        // Every element in document order, each open shadow root's content right after its host.
        const nodes: Element[] = [];
        const gather = (root: Element | ShadowRoot) => {
          for (const child of root.children) {
            if (nodes.length > maxNodes) return;
            nodes.push(child);
            if (child.shadowRoot) gather(child.shadowRoot);
            gather(child);
          }
        };
        gather(document.body);
        const truncated = nodes.length > maxNodes;
        if (truncated) nodes.length = maxNodes;
        // `closest` that carries on from a shadow root to its host.
        function closestAcross(element: Element, selector: string): Element | null {
          let current: Element | null = element;
          while (current) {
            const found = current.closest(selector);
            if (found) return found;
            const root = current.getRootNode();
            current = root instanceof ShadowRoot ? root.host : null;
          }
          return null;
        }
        const visible = nodes.filter((element) => {
          // Areas the page marks as not its own look (an example or embed shown inside it).
          if (closestAcross(element, '[data-capture-skip]')) return false;
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.visibility !== 'hidden' &&
            style.display !== 'none' &&
            // Also drops elements faded out by an ancestor (animated sections not yet shown).
            (typeof element.checkVisibility !== 'function' ||
              element.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
          );
        });
        function ownText(element: Element): boolean {
          return [...element.childNodes].some(
            (node) => node.nodeType === Node.TEXT_NODE && (node.textContent || '').trim() !== '',
          );
        }
        // Elements that paint something a visitor sees: semantic landmarks and controls,
        // text, a filled background, a border or a shadow. Wrappers that only lay out
        // their children would otherwise report inherited defaults nobody sees.
        const painting = visible.filter((element) => {
          if (
            /^(main|header|nav|footer|section|article|h1|h2|h3|button|a|img|input|textarea|select|summary|label)$/i.test(
              element.tagName,
            ) ||
            element.hasAttribute('role') ||
            ownText(element)
          )
            return true;
          const style = getComputedStyle(element);
          return (
            !/^(?:transparent|rgba\(0, 0, 0, 0\))$/.test(style.backgroundColor) ||
            [
              style.borderTopWidth,
              style.borderRightWidth,
              style.borderBottomWidth,
              style.borderLeftWidth,
            ].some((width) => Number.parseFloat(width) > 0) ||
            style.boxShadow !== 'none'
          );
        });
        // Sample evenly across the whole page, not just its first elements (the header).
        const budget = Math.max(0, maxStyleElements - 1);
        const sampled =
          painting.length <= budget
            ? painting
            : Array.from(
                { length: budget },
                (_, index) => painting[Math.floor((index * painting.length) / budget)] as Element,
              );
        // The body carries the page background.
        const selected = maxStyleElements > 0 ? [document.body, ...sampled] : [];
        function pathFor(element: Element): string {
          const pieces: string[] = [];
          let current: Element | null = element;
          while (current && current !== document.body && pieces.length < maxNodes + 1) {
            let piece = current.tagName.toLowerCase();
            const parent: Element | ShadowRoot | null =
              current.parentElement ??
              (current.parentNode instanceof ShadowRoot ? current.parentNode : null);
            if (parent) {
              const siblings = [...parent.children].filter(
                (child) => child.tagName === current?.tagName,
              );
              if (siblings.length > 1) piece += `:nth-of-type(${siblings.indexOf(current) + 1})`;
            }
            pieces.unshift(piece);
            // Inside an open shadow root: the host's path, then Playwright's `>>` into its root.
            if (parent instanceof ShadowRoot)
              return `${pathFor(parent.host)} >> ${pieces.join(' > ')}`;
            current = current.parentElement;
          }
          return pieces.length ? `body > ${pieces.join(' > ')}` : 'body';
        }
        const sensitivePattern =
          /(?:\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|CANARY[_:-][A-Z0-9_-]{3,}|\b(?:bearer\s+)[A-Z0-9._~+/-]+=*|\b(?:sk|pk|api)[-_][A-Z0-9_-]{12,}\b)/i;
        const sensitiveLocators = new Set<string>();
        for (const element of [document.body, ...nodes]) {
          const formValue =
            element instanceof HTMLInputElement ||
            element instanceof HTMLTextAreaElement ||
            element instanceof HTMLSelectElement
              ? element.value
              : '';
          if (
            element.matches(
              'input[type="password"], [data-sensitive="true"], [autocomplete="cc-number"], [autocomplete="cc-csc"]',
            ) ||
            (formValue && element.matches('input:not([type="range"]), textarea, select'))
          )
            sensitiveLocators.add(pathFor(element));
          const text = (element.textContent || '').trim();
          const childContainsPattern = [...element.children].some((child) =>
            sensitivePattern.test(child.textContent || ''),
          );
          if (
            (text &&
              sensitivePattern.test(text) &&
              (!childContainsPattern ||
                sensitivePattern.test(
                  [...element.childNodes]
                    .filter((node) => node.nodeType === Node.TEXT_NODE)
                    .map((node) => node.textContent || '')
                    .join(' '),
                ))) ||
            (formValue && sensitivePattern.test(formValue)) ||
            ['aria-label', 'title', 'alt'].some((name) =>
              sensitivePattern.test(element.getAttribute(name) || ''),
            ) ||
            ['::before', '::after'].some((pseudo) =>
              sensitivePattern.test(getComputedStyle(element, pseudo).content),
            )
          )
            sensitiveLocators.add(pathFor(element));
        }
        function publicText(element: Element): string {
          if (
            closestAcross(element, '[data-sensitive="true"]') ||
            element.matches('input:not([type="range"]),textarea,select')
          )
            return '[REDACTED_PRIVATE_REGION]';
          const copy = element.cloneNode(true) as Element;
          for (const node of copy.querySelectorAll(
            '[data-sensitive="true"],input:not([type="range"]),textarea,select,script,style',
          ))
            node.replaceWith(document.createTextNode('[REDACTED_PRIVATE_REGION]'));
          // Areas left out of the look (and those the host hides) leave their words out too.
          for (const node of copy.querySelectorAll('[data-capture-skip]')) node.remove();
          return copy.textContent || '';
        }
        const cssProperties = [
          'display',
          'position',
          'width',
          'height',
          'min-width',
          'max-width',
          'margin',
          'padding',
          'font-family',
          'font-size',
          'font-weight',
          'line-height',
          'letter-spacing',
          'color',
          'background-color',
          'border',
          'border-top-width',
          'border-right-width',
          'border-bottom-width',
          'border-left-width',
          'border-top-color',
          'border-right-color',
          'border-bottom-color',
          'border-left-color',
          'border-radius',
          'box-shadow',
          'text-align',
          'grid-template-columns',
          'gap',
          'opacity',
          'overflow',
          'font-style',
          'text-transform',
          'white-space',
          'text-overflow',
          'cursor',
          'outline',
          'border-top',
          'border-right',
          'border-bottom',
          'border-left',
          'transition',
        ];
        const layoutNodes = visible.filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.width >= 1 && rect.height >= 1;
        });
        const layoutTruncated = layoutNodes.length > maxLayoutElements;
        if (layoutTruncated) layoutNodes.length = maxLayoutElements;
        // The capture profile sets every transition to 0s so nothing is caught mid-fade, and hides
        // the caret. The page's own values for those are read with that rule switched off for one
        // synchronous moment: no frame is drawn and no property changes, so nothing starts moving.
        const frozenProperties = ['transition', 'caret-color'];
        const unfrozen = new Map<Element, Map<string, string>>();
        const freeze = [
          ...document.querySelectorAll('style[data-sidecut-capture="reads"]'),
        ].flatMap((style) =>
          (style as HTMLStyleElement).sheet ? [(style as HTMLStyleElement).sheet] : [],
        );
        for (const sheet of freeze) if (sheet) sheet.disabled = true;
        try {
          for (const element of new Set([...selected, ...layoutNodes])) {
            const style = getComputedStyle(element);
            unfrozen.set(
              element,
              new Map(
                frozenProperties.map((property) => [property, style.getPropertyValue(property)]),
              ),
            );
          }
        } finally {
          for (const sheet of freeze) if (sheet) sheet.disabled = false;
        }
        const styleValue = (element: Element, style: CSSStyleDeclaration, property: string) =>
          unfrozen.get(element)?.get(property) ?? style.getPropertyValue(property);
        const quiet = new Set(quietValues);
        const layout = layoutNodes.map((element) => {
          const style = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          const tag = element.tagName.toLowerCase();
          const role = element.getAttribute('role') || undefined;
          const text =
            closestAcross(element, '[data-sensitive="true"]') ||
            element.matches('input,textarea,select')
              ? ''
              : ownText(element)
                ? [...element.childNodes]
                    .filter((node) => node.nodeType === Node.TEXT_NODE)
                    .map((node) => node.textContent || '')
                    .join(' ')
                    .replace(/\s+/g, ' ')
                    .trim()
                    .slice(0, 80)
                : '';
          const styles: Record<string, string> = {};
          for (const property of layoutProperties) {
            const value = styleValue(element, style, property);
            if (value && !quiet.has(value)) styles[property] = value;
          }
          return {
            tag,
            ...(role ? { role } : {}),
            custom: tag.includes('-') || element instanceof HTMLUnknownElement,
            ...(text ? { text } : {}),
            box: [rect.x, rect.y, rect.width, rect.height].map(
              (value) => Math.round(value * 10) / 10,
            ) as [number, number, number, number],
            styles,
          };
        });
        const elements = selected.map((element) => {
          const style = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          const role = element.getAttribute('role') || undefined;
          const text = closestAcross(element, '[data-sensitive="true"]')
            ? '[REDACTED_PRIVATE_REGION]'
            : (element.getAttribute('aria-label') || publicText(element)).trim().slice(0, 300);
          const styles: Record<string, string> = {};
          for (const property of cssProperties)
            styles[property] = styleValue(element, style, property);
          function pseudoText(pseudo: string) {
            if (closestAcross(element, '[data-sensitive="true"]')) return undefined;
            const value = getComputedStyle(element, pseudo).content;
            return value && value !== 'none' && value !== 'normal'
              ? value.slice(0, 200)
              : undefined;
          }
          const before = pseudoText('::before');
          const after = pseudoText('::after');
          const accessibleName = closestAcross(element, '[data-sensitive="true"]')
            ? ''
            : (element.getAttribute('aria-label') || element.getAttribute('title') || '').slice(
                0,
                200,
              );
          return {
            tag: element.tagName.toLowerCase(),
            ownText: ownText(element),
            ...(role ? { role } : {}),
            ...(accessibleName ? { accessibleName } : {}),
            ...(text ? { text: text.slice(0, 300) } : {}),
            locator: pathFor(element),
            rect: {
              x: Math.round(rect.x),
              y: Math.round(rect.y),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            },
            styles,
            ...(before || after
              ? { pseudo: { ...(before ? { before } : {}), ...(after ? { after } : {}) } }
              : {}),
          };
        });
        const imageAssets: SampledAsset[] = [...document.images]
          .filter((image) => !image.closest('[data-sensitive="true"],[data-capture-skip="hidden"]'))
          .slice(0, 300)
          .map((image) => ({
            url: image.currentSrc || image.src,
            kind: 'image' as const,
            ...(image.alt.slice(0, 200) ? { alt: image.alt.slice(0, 200) } : {}),
            width: image.width,
            height: image.height,
            complete: image.complete,
            naturalWidth: image.naturalWidth,
          }));
        const resourceEntries = performance.getEntriesByType(
          'resource',
        ) as PerformanceResourceTiming[];
        const resourceAssets: SampledAsset[] = resourceEntries
          .slice(0, 500)
          .flatMap((entry): SampledAsset[] => {
            if (/\.(?:css)(?:[?#]|$)/i.test(entry.name))
              return [{ url: entry.name, kind: 'stylesheet' as const }];
            if (/\.(?:woff2?|ttf|otf)(?:[?#]|$)/i.test(entry.name))
              return [{ url: entry.name, kind: 'font' as const }];
            return [];
          });
        const backgroundAssets: SampledAsset[] = selected.flatMap((element) => {
          const imageSet = getComputedStyle(element).backgroundImage;
          const values = [...imageSet.matchAll(/url\(["']?(.*?)["']?\)/g)]
            .map((match) => match[1])
            .filter((url): url is string => !!url);
          return values.slice(0, 10).map((url) => ({
            url: new URL(url, location.href).toString(),
            kind: 'background' as const,
          }));
        });
        const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')]
          .filter(
            (anchor) => !anchor.closest('[data-sensitive="true"],[data-capture-skip="hidden"]'),
          )
          .slice(0, 200)
          .flatMap((anchor) => {
            try {
              const url = new URL(anchor.href, location.href);
              return ['http:', 'https:'].includes(url.protocol) ? [url.toString()] : [];
            } catch {
              return [];
            }
          });
        const fonts = [...document.fonts]
          .slice(0, 100)
          .map((font) => ({ family: font.family.slice(0, 100), status: font.status }));
        const text = publicText(document.body).slice(0, 20_000);
        const language = document.documentElement.lang.slice(0, 20);
        return {
          title: document.title.slice(0, 500),
          ...(language ? { language } : {}),
          documentWidth: document.documentElement.scrollWidth,
          documentHeight: document.documentElement.scrollHeight,
          nodeCount: nodes.length,
          truncated,
          text: text.slice(0, 20_000),
          elements,
          assets: [...imageAssets, ...resourceAssets, ...backgroundAssets].slice(0, 500),
          links,
          fonts,
          sensitiveLocators: [...sensitiveLocators],
          layout: { elements: layout, truncated: layoutTruncated },
        };
      },
      { maxNodes, maxStyleElements, maxLayoutElements, layoutProperties, quietValues },
    );
    const assets = raw.assets.map((asset) => ({
      ...asset,
      url: sanitizeText(redactUrl(asset.url)),
      ...(asset.alt ? { alt: sanitizeText(asset.alt) } : {}),
    }));
    const navigationLinks: string[] = [];
    const seenNavigationLinks = new Set<string>();
    for (const rawUrl of raw.links) {
      try {
        const url = new URL(rawUrl);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) continue;
        url.hash = '';
        const canonical = url.toString();
        if (redactUrl(canonical) !== canonical || seenNavigationLinks.has(canonical)) continue;
        seenNavigationLinks.add(canonical);
        navigationLinks.push(canonical.slice(0, 2048));
        if (navigationLinks.length >= 200) break;
      } catch {
        // Ignore malformed links rather than exporting or discovering them.
      }
    }
    return {
      navigationLinks,
      dom: {
        ...raw,
        links: raw.links.map((url) => sanitizeText(redactUrl(url)).slice(0, 2048)),
        fonts: raw.fonts.map((font) => ({ ...font, family: sanitizeText(font.family) })),
        title: sanitizeText(raw.title),
        text: sanitizeText(raw.text),
        elements: raw.elements.map((element) => ({
          ...element,
          styles: Object.fromEntries(
            Object.entries(element.styles).map(([key, value]) => [key, sanitizeText(value)]),
          ),
          ...(element.text ? { text: sanitizeText(element.text) } : {}),
          ...(element.accessibleName
            ? { accessibleName: sanitizeText(element.accessibleName) }
            : {}),
          ...(element.pseudo
            ? {
                pseudo: {
                  ...(element.pseudo.before ? { before: sanitizeText(element.pseudo.before) } : {}),
                  ...(element.pseudo.after ? { after: sanitizeText(element.pseudo.after) } : {}),
                },
              }
            : {}),
        })),
        assets,
        layout: {
          truncated: raw.layout.truncated,
          elements: raw.layout.elements.map((element) => ({
            ...element,
            ...(element.text ? { text: sanitizeText(element.text) } : {}),
            styles: Object.fromEntries(
              Object.entries(element.styles).map(([key, value]) => [
                key,
                sanitizeText(redactCssUrls(value, redactUrl)),
              ]),
            ),
          })),
        },
      },
    };
  } catch (error) {
    return {
      navigationLinks: [],
      dom: {
        title: '',
        documentWidth: 0,
        documentHeight: 0,
        nodeCount: 0,
        truncated: false,
        text: '',
        elements: [],
        assets: [],
        links: [],
        fonts: [],
        sensitiveLocators: [],
        layout: { elements: [], truncated: false },
        collectionError:
          error instanceof Error
            ? sanitizeText(error.message).slice(0, 200)
            : 'DOM collection failed.',
      },
    };
  }
}
