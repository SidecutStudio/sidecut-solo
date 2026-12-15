import type { Page } from 'playwright-core';
import {
  type CloneElementNode,
  type CloneEvidence,
  type CloneNode,
  type CloneStylesheet,
  cloneEvidenceVersion,
  isCloneTextNode,
} from '../contract/clone-evidence';
import { redactSecretText } from '../core/redaction';

export interface CloneCaptureLimits {
  /** Element nodes walked before stopping. */
  maxNodes: number;
  /** Approximate serialized bytes for the element tree before stopping. */
  maxTreeBytes: number;
  /** Combined stylesheet text bytes before later sheets are shortened. */
  maxStylesheetBytes: number;
}

export const defaultCloneLimits: Readonly<CloneCaptureLimits> = Object.freeze({
  maxNodes: 20_000,
  maxTreeBytes: 12_000_000,
  maxStylesheetBytes: 4_000_000,
});

const URL_ATTRIBUTES = new Set(['href', 'src', 'xlink:href', 'action', 'poster']);

/**
 * Collects clone evidence from an already-settled page. Runs after screenshots: it briefly adds a
 * hidden iframe to read per-tag default styles, then removes it.
 */
export async function extractCloneEvidence(
  page: Page,
  redactUrl: (url: string) => string,
  viewport: { width: number; height: number; deviceScaleFactor: number },
  limits: CloneCaptureLimits = defaultCloneLimits,
): Promise<CloneEvidence> {
  const raw = await page.evaluate(collectInPage, limits);
  return sanitizeCloneEvidence(raw, redactUrl, viewport);
}

type RawClone = Omit<CloneEvidence, 'version' | 'viewport'>;

/** Runs inside the page. Must stay self-contained: no closures over module scope. */
function collectInPage(limits: CloneCaptureLimits): RawClone {
  const INHERITED = new Set([
    'color',
    'cursor',
    'direction',
    'font-family',
    'font-feature-settings',
    'font-kerning',
    'font-optical-sizing',
    'font-size',
    'font-stretch',
    'font-style',
    'font-variant',
    'font-variant-caps',
    'font-variant-ligatures',
    'font-variant-numeric',
    'font-variation-settings',
    'font-weight',
    'hyphens',
    'letter-spacing',
    'line-height',
    'list-style-image',
    'list-style-position',
    'list-style-type',
    'overflow-wrap',
    'quotes',
    'tab-size',
    'text-align',
    'text-align-last',
    'text-indent',
    'text-rendering',
    'text-shadow',
    'text-transform',
    'text-wrap',
    'text-wrap-mode',
    'text-wrap-style',
    'visibility',
    'white-space',
    'white-space-collapse',
    'word-break',
    'word-spacing',
    'writing-mode',
    '-webkit-font-smoothing',
    '-webkit-text-fill-color',
    '-webkit-text-stroke-color',
    '-webkit-text-stroke-width',
  ]);
  const PSEUDO_PROPS = [
    'display',
    'position',
    'top',
    'right',
    'bottom',
    'left',
    'width',
    'height',
    'margin-top',
    'margin-right',
    'margin-bottom',
    'margin-left',
    'color',
    'background-color',
    'background-image',
    'border-top-width',
    'border-top-style',
    'border-top-color',
    'border-bottom-width',
    'border-bottom-style',
    'border-bottom-color',
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-left-radius',
    'border-bottom-right-radius',
    'font-size',
    'font-weight',
    'opacity',
    'transform',
    'z-index',
  ];
  const ATTRS =
    /^(id|class|role|href|src|srcset|sizes|alt|type|name|placeholder|for|title|target|rel|lang|dir|tabindex|colspan|rowspan|loading|aria-[a-z-]+|data-(state|orientation|slot|side|align|disabled|highlighted|selected|radix-collection-item)|viewbox|xmlns|width|height|fill|stroke|d)$/i;
  const SECRET =
    /(?:\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|CANARY[_:-][A-Z0-9_-]{3,}|\b(?:bearer\s+)[A-Z0-9._~+/-]+=*|\b(?:sk|pk|api)[-_][A-Z0-9_-]{12,}\b)/i;
  const UNSAFE_SVG =
    /<(?:script|foreignObject|iframe|object|embed|a|use|image)\b|\son[a-z]+\s*=|javascript:/i;
  const SKIP = new Set(['script', 'noscript', 'style', 'link', 'meta', 'template', 'head']);

  const props = [...getComputedStyle(document.documentElement)].filter(
    (name) =>
      !name.startsWith('--') &&
      !/^(animation|transition|view-timeline|scroll-timeline|view-transition)/.test(name),
  );

  const sandbox = document.createElement('iframe');
  sandbox.setAttribute('aria-hidden', 'true');
  sandbox.style.cssText =
    'position:absolute;left:-10000px;top:0;width:0;height:0;border:0;visibility:hidden';
  document.documentElement.appendChild(sandbox);
  const defaults = new Map<string, Record<string, string>>();
  const defaultFor = (tag: string): Record<string, string> => {
    const cached = defaults.get(tag);
    if (cached) return cached;
    const result: Record<string, string> = {};
    const doc = sandbox.contentDocument;
    const win = sandbox.contentWindow;
    if (doc && win) {
      // The capture profile reaches this frame too; its freeze would change the defaults.
      for (const style of doc.querySelectorAll('style[data-sidecut-capture]')) style.remove();
      const isSvg = tag === 'svg' || tag === 'path' || tag === 'g';
      const probe = isSvg
        ? doc.createElementNS('http://www.w3.org/2000/svg', tag)
        : doc.createElement(tag);
      (doc.body ?? doc.documentElement).appendChild(probe);
      const computed = win.getComputedStyle(probe);
      for (const name of props) result[name] = computed.getPropertyValue(name);
      probe.remove();
    }
    defaults.set(tag, result);
    return result;
  };

  let count = 0;
  let approxBytes = 0;
  let limit: 'nodes' | 'bytes' | undefined;
  let redactedElements = 0;
  let droppedSvgs = 0;

  const isPrivate = (element: Element) =>
    element.matches(
      '[data-sensitive="true"], input[type="password"], [autocomplete="cc-number"], [autocomplete="cc-csc"]',
    );

  function stylesFor(
    element: Element,
    computed: CSSStyleDeclaration,
    parent: CSSStyleDeclaration | null,
  ) {
    const base = defaultFor(element.tagName.toLowerCase());
    const plain = defaultFor('span');
    const styles: Record<string, string> = {};
    for (const name of props) {
      const value = computed.getPropertyValue(name);
      // An inherited value can be left to the parent only when the browser gives this tag no
      // special default for it (em is italic, strong is bold, a is coloured, h1 is large).
      if (
        parent &&
        INHERITED.has(name) &&
        parent.getPropertyValue(name) === value &&
        base[name] === plain[name]
      )
        continue;
      if (!parent || !INHERITED.has(name)) {
        if (value === base[name]) continue;
      }
      styles[name] = value;
    }
    return styles;
  }

  function pseudoFor(element: Element, which: '::before' | '::after') {
    const computed = getComputedStyle(element, which);
    const content = computed.content;
    if (!content || content === 'none' || content === 'normal') return undefined;
    const styles: Record<string, string> = {};
    for (const name of PSEUDO_PROPS) styles[name] = computed.getPropertyValue(name);
    return { content: content.slice(0, 500), styles };
  }

  function rectOf(element: Element) {
    const rect = element.getBoundingClientRect();
    return {
      x: Math.round(rect.x + scrollX),
      y: Math.round(rect.y + scrollY),
      w: Math.round(rect.width),
      h: Math.round(rect.height),
    };
  }

  function attrsOf(element: Element) {
    const attrs: Record<string, string> = {};
    for (const attribute of element.attributes)
      if (ATTRS.test(attribute.name)) attrs[attribute.name] = attribute.value.slice(0, 4000);
    return attrs;
  }

  function walk(element: Element, parent: CSSStyleDeclaration | null): CloneElementNode | null {
    if (limit) return null;
    const tag = element.tagName.toLowerCase();
    if (SKIP.has(tag) || element === sandbox) return null;
    // The page marks this area as not its own look (an example or embed shown inside it).
    if (element.hasAttribute('data-capture-skip')) return null;
    if (count >= limits.maxNodes) {
      limit = 'nodes';
      return null;
    }
    if (approxBytes >= limits.maxTreeBytes) {
      limit = 'bytes';
      return null;
    }
    count++;
    const computed = getComputedStyle(element);
    const node: CloneElementNode = {
      tag,
      attrs: attrsOf(element),
      rect: rectOf(element),
      styles: stylesFor(element, computed, parent),
      children: [],
    };
    if (isPrivate(element)) {
      redactedElements++;
      node.attrs = Object.fromEntries(
        Object.entries(node.attrs).filter(([name]) => name === 'class' || name === 'role'),
      );
      node.redacted = true;
      approxBytes += JSON.stringify(node).length;
      return node;
    }
    const before = pseudoFor(element, '::before');
    const after = pseudoFor(element, '::after');
    if (before) node.before = before;
    if (after) node.after = after;
    if (element instanceof HTMLImageElement && element.currentSrc)
      node.currentSrc = element.currentSrc;
    if (tag === 'svg') {
      const markup = element.outerHTML;
      if (markup.length <= 40_000 && !UNSAFE_SVG.test(markup) && !SECRET.test(markup))
        node.svg = markup;
      else droppedSvgs++;
      approxBytes += JSON.stringify(node).length;
      return node;
    }
    approxBytes += JSON.stringify(node).length;
    if (tag === 'textarea' || tag === 'select' || tag === 'input') return node;
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const value = (child.textContent ?? '').replace(/\s+/g, ' ');
        if (!value) continue;
        // Whitespace-only nodes still separate inline elements.
        node.children.push({ text: value });
        approxBytes += value.length + 12;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const built = walk(child as Element, computed);
        if (built) node.children.push(built);
        if (limit) break;
      }
    }
    return node;
  }

  // The capture profile's 0s transitions and hidden caret aren't the page's look: the walk reads
  // styles with that sheet switched off (animations stay frozen). It runs synchronously, so no
  // frame is drawn meanwhile.
  const freeze = [...document.querySelectorAll('style[data-sidecut-capture="reads"]')].flatMap(
    (style) =>
      (style as HTMLStyleElement).sheet ? [(style as HTMLStyleElement).sheet as CSSStyleSheet] : [],
  );
  for (const sheet of freeze) sheet.disabled = true;
  try {
    const tree = walk(document.body, null) ?? {
      tag: 'body',
      attrs: {},
      rect: { x: 0, y: 0, w: 0, h: 0 },
      styles: {},
      children: [],
    };

    const rootVariables: Record<string, string> = {};
    const rootStyle = getComputedStyle(document.documentElement);
    for (const name of rootStyle)
      if (name.startsWith('--'))
        rootVariables[name] = rootStyle.getPropertyValue(name).trim().slice(0, 2000);

    const stylesheets: CloneStylesheet[] = [];
    const fontFaces: string[] = [];
    let cssBytes = 0;
    // Rules that style only areas the host hid stay out, so a hidden brand's look isn't exported.
    const hidden = document.querySelector('[data-capture-skip="hidden"]') !== null;
    const onlyHidden = (selector: string): boolean => {
      try {
        const matches = document.querySelectorAll(selector.replace(/::?(?:before|after)\b/g, ''));
        return (
          matches.length > 0 &&
          [...matches].every((element) => element.closest('[data-capture-skip="hidden"]'))
        );
      } catch {
        return false;
      }
    };
    const ruleText = (rule: CSSRule): string => {
      if (!hidden) return rule.cssText;
      if (rule instanceof CSSStyleRule) return onlyHidden(rule.selectorText) ? '' : rule.cssText;
      if (rule instanceof CSSMediaRule) {
        const inner = [...rule.cssRules].map(ruleText).filter(Boolean).join('\n');
        return inner ? `@media ${rule.conditionText} {\n${inner}\n}` : '';
      }
      return rule.cssText;
    };
    for (const sheet of document.styleSheets) {
      // The styles the collector adds (the hide rules and the capture profile's freeze) aren't the
      // page's.
      if (
        sheet.ownerNode instanceof Element &&
        sheet.ownerNode.matches('style[data-sidecut-hide], [data-sidecut-capture]')
      )
        continue;
      const entry: CloneStylesheet = sheet.href ? { href: sheet.href } : {};
      try {
        const rules = [...sheet.cssRules];
        for (const rule of rules)
          if (rule instanceof CSSFontFaceRule && fontFaces.length < 200)
            fontFaces.push(rule.cssText.slice(0, 4000));
        let text = rules.map(ruleText).filter(Boolean).join('\n');
        const room = limits.maxStylesheetBytes - cssBytes;
        if (text.length > room) {
          text = text.slice(0, Math.max(0, room));
          entry.omission = 'byte-limit';
        }
        cssBytes += text.length;
        if (text) entry.cssText = text;
      } catch {
        entry.omission = 'cross-origin';
      }
      stylesheets.push(entry);
      if (stylesheets.length >= 200) break;
    }

    const classLists = [...document.querySelectorAll('[class]')].map(
      (element) => element.getAttribute('class') ?? '',
    );
    const generator = document.querySelector('meta[name="generator"]')?.getAttribute('content');
    const language = document.documentElement.lang.slice(0, 20);
    return {
      url: location.href,
      title: document.title.slice(0, 500),
      ...(language ? { language } : {}),
      documentWidth: document.documentElement.scrollWidth,
      documentHeight: document.documentElement.scrollHeight,
      nodeCount: count,
      truncated: !!limit,
      ...(limit ? { limit } : {}),
      redactedElements,
      droppedSvgs,
      rootVariables,
      fontFaces,
      fonts: [...document.fonts].slice(0, 200).map((font) => ({
        family: font.family.slice(0, 200),
        weight: font.weight,
        style: font.style,
        status: font.status,
      })),
      stylesheets,
      fingerprints: {
        radixNodes: document.querySelectorAll(
          '[data-radix-collection-item],[data-radix-popper-content-wrapper],[id^="radix-"]',
        ).length,
        dataStateNodes: document.querySelectorAll('[data-state]').length,
        dataSlots: [
          ...new Set(
            [...document.querySelectorAll('[data-slot]')].map(
              (element) => element.getAttribute('data-slot') ?? '',
            ),
          ),
        ].slice(0, 200),
        lucideIcons: document.querySelectorAll('svg.lucide, svg[class*="lucide-"]').length,
        tailwindLikeElements: classLists.filter((list) =>
          /(?:^|\s)(?:flex|grid|items-[a-z]+|justify-[a-z]+|[mp][xytrbl]?-\d|gap-\d|text-(?:xs|sm|base|lg|[2-9]?xl)|rounded(?:-[a-z0-9]+)?|bg-[a-z]+(?:-\d{2,3})?)(?:\s|$)/.test(
            list,
          ),
        ).length,
        classedElements: classLists.length,
        nextData: !!document.getElementById('__NEXT_DATA__'),
        viteModuleScript: !!document.querySelector('script[type="module"][src*="/assets/"]'),
        ...(generator ? { generator: generator.slice(0, 200) } : {}),
      },
      tree,
    };
  } finally {
    for (const sheet of freeze) sheet.disabled = false;
    sandbox.remove();
  }
}

/** Applies the URL redaction and secret patterns to everything exported. */
function sanitizeCloneEvidence(
  raw: RawClone,
  redactUrl: (url: string) => string,
  viewport: CloneEvidence['viewport'],
): CloneEvidence {
  const base = raw.url;
  const url = (value: string) => {
    if (value.startsWith('#')) return redactSecretText(value);
    try {
      const resolved = new URL(value, base);
      if (!['http:', 'https:', 'data:'].includes(resolved.protocol)) return '';
      // Inline data is kept only for images and fonts, never documents or scripts.
      if (resolved.protocol === 'data:')
        return value.length <= 20_000 &&
          /^data:(?:image\/(?!svg)|font\/|application\/font)/i.test(value)
          ? value
          : '';
      return redactUrl(resolved.toString());
    } catch {
      return '';
    }
  };
  const srcset = (value: string) =>
    value
      .split(',')
      .map((candidate) => {
        const [first = '', ...rest] = candidate.trim().split(/\s+/);
        const safe = url(first);
        return safe ? [safe, ...rest].join(' ') : '';
      })
      .filter(Boolean)
      .join(', ');
  const css = (text: string) =>
    redactSecretText(
      text.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, quote: string, target: string) => {
        if (target.startsWith('data:') || target.startsWith('#')) return match;
        const safe = url(target);
        return safe ? `url(${quote}${safe}${quote})` : 'none';
      }),
    );

  const node = (input: CloneNode): CloneNode => {
    if (isCloneTextNode(input)) return { text: redactSecretText(input.text) };
    const attrs: Record<string, string> = {};
    for (const [name, value] of Object.entries(input.attrs)) {
      if (URL_ATTRIBUTES.has(name)) {
        const safe = url(value);
        if (safe) attrs[name] = safe;
      } else if (name === 'srcset') {
        const safe = srcset(value);
        if (safe) attrs[name] = safe;
      } else attrs[name] = redactSecretText(value);
    }
    const styles = Object.fromEntries(
      Object.entries(input.styles).map(([name, value]) => [name, css(value)]),
    );
    const pseudo = (value: CloneElementNode['before']) =>
      value && {
        content: redactSecretText(value.content),
        styles: Object.fromEntries(
          Object.entries(value.styles).map(([name, style]) => [name, css(style)]),
        ),
      };
    const before = pseudo(input.before);
    const after = pseudo(input.after);
    const currentSrc = input.currentSrc ? url(input.currentSrc) : '';
    return {
      tag: input.tag,
      attrs,
      rect: input.rect,
      styles,
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
      ...(currentSrc ? { currentSrc } : {}),
      ...(input.svg ? { svg: redactSecretText(input.svg) } : {}),
      ...(input.redacted ? { redacted: true as const } : {}),
      children: input.children.map(node),
    };
  };

  return {
    version: cloneEvidenceVersion,
    url: redactUrl(raw.url),
    viewport,
    title: redactSecretText(raw.title),
    ...(raw.language ? { language: raw.language } : {}),
    documentWidth: raw.documentWidth,
    documentHeight: raw.documentHeight,
    nodeCount: raw.nodeCount,
    truncated: raw.truncated,
    ...(raw.limit ? { limit: raw.limit } : {}),
    redactedElements: raw.redactedElements,
    droppedSvgs: raw.droppedSvgs,
    rootVariables: Object.fromEntries(
      Object.entries(raw.rootVariables).map(([name, value]) => [name, css(value)]),
    ),
    fontFaces: raw.fontFaces.map(css),
    fonts: raw.fonts.map((font) => ({ ...font, family: redactSecretText(font.family) })),
    stylesheets: raw.stylesheets.map((sheet) => {
      const href = sheet.href ? url(sheet.href) : '';
      return {
        ...(href ? { href } : {}),
        ...(sheet.cssText !== undefined ? { cssText: css(sheet.cssText) } : {}),
        ...(sheet.omission ? { omission: sheet.omission } : {}),
      };
    }),
    fingerprints: {
      ...raw.fingerprints,
      dataSlots: raw.fingerprints.dataSlots.map(redactSecretText),
      ...(raw.fingerprints.generator
        ? { generator: redactSecretText(raw.fingerprints.generator) }
        : {}),
    },
    tree: node(raw.tree) as CloneElementNode,
  };
}
