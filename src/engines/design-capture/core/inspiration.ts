import type { CloneElementNode, CloneEvidence, CloneNode } from '../contract/clone-evidence';
import type { RawCapture } from '../contract/raw-capture';

// Inspiration mode: a site someone loves, kept for its feel and never its identity. Brand font
// names become numbered placeholders, image addresses become `url(image)`, and the page's text,
// names (custom tags, classes, ids, its own variable names) and markup that draws a logo go.
// Public typefaces, ARIA roles and shadcn/Tailwind's standard names stay: they say nothing about
// the original. From Reference Rebuild's capture-styles (cleanFonts, cleanValue, roleOf).

/** Generic families and widely published typefaces, which say nothing about the original. */
const publicFonts = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  '-apple-system',
  'blinkmacsystemfont',
  'segoe ui',
  'roboto',
  'helvetica',
  'helvetica neue',
  'arial',
  'inter',
  'noto sans',
  'open sans',
  'lato',
  'montserrat',
  'source sans pro',
  'source sans 3',
  'ubuntu',
  'cantarell',
  'fira sans',
  'georgia',
  'times',
  'times new roman',
  'courier',
  'courier new',
  'menlo',
  'monaco',
  'consolas',
  'sf mono',
  'sf pro',
  'sf pro text',
  'sf pro display',
  'jetbrains mono',
  'fira code',
  'ibm plex sans',
  'ibm plex mono',
  'ibm plex serif',
  'poppins',
  'nunito',
  'work sans',
  'dm sans',
  'manrope',
  'geist',
  'geist mono',
  'raleway',
  'merriweather',
  'playfair display',
  'pt sans',
  'liberation sans',
  'dejavu sans',
  'apple color emoji',
  'segoe ui emoji',
  'segoe ui symbol',
  'noto color emoji',
]);
const genericFamily = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+)$/;

/** Brand font names to their placeholders, shared by every capture of one look. */
export type FontPlaceholders = Map<string, string>;

const unquote = (font: string) => font.trim().replace(/^["']|["']$/g, '');

/** One family name: kept when public, else its placeholder. */
function fontName(font: string, fonts: FontPlaceholders): string {
  const key = font.toLowerCase();
  if (publicFonts.has(key)) return font;
  if (!fonts.has(key)) fonts.set(key, `custom-font-${fonts.size + 1}`);
  return fonts.get(key) as string;
}

/**
 * A font stack with every font outside the public list replaced by a numbered placeholder, ending
 * in a generic family so a reader knows what kind of type stood there.
 */
export function cleanFonts(value: string, fonts: FontPlaceholders): string {
  const out = value
    .split(',')
    .map(unquote)
    .filter(Boolean)
    .map((font) => fontName(font, fonts));
  if (!out.some((font) => genericFamily.test(font))) out.push('sans-serif');
  return out.map((font) => (/\s/.test(font) ? `"${font}"` : font)).join(', ');
}

/** A style value with anything that names the original's source taken out. */
export function cleanValue(
  property: string,
  value: string,
  fonts: FontPlaceholders = new Map(),
): string {
  if (property === 'font-family') return cleanFonts(value, fonts);
  let clean = value.replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, 'url(image)');
  if (property.startsWith('grid-template'))
    clean = clean.replace(/\[[^\]]*\]\s*/g, '').trim() || 'none';
  return clean;
}

/** ARIA role names; any other role attribute is the original's own word and stays out. */
const ariaRoles = new Set(
  (
    'alert alertdialog application article banner blockquote button caption cell checkbox code ' +
    'columnheader combobox complementary contentinfo definition deletion dialog directory document ' +
    'emphasis feed figure form generic grid gridcell group heading img insertion link list listbox ' +
    'listitem log main marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter ' +
    'navigation none note option paragraph presentation progressbar radio radiogroup region row ' +
    'rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong ' +
    'subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar ' +
    'tooltip tree treegrid treeitem'
  ).split(' '),
);

/** An ARIA role, or nothing when the attribute holds the original's own word. */
export function ariaRole(role: string | undefined): string | undefined {
  const first = role?.trim().split(/\s+/)[0]?.toLowerCase();
  return first && ariaRoles.has(first) ? first : undefined;
}

/** An element's name: its ARIA role, or its tag when it is standard HTML. */
export function roleOf(element: { role?: string; tag: string; custom: boolean }): string {
  return ariaRole(element.role) ?? (element.custom ? 'custom' : element.tag);
}

const customTag = (tag: string) => (tag.includes('-') ? 'custom' : tag);

/** A locator with custom element tags (the original's component names) replaced. */
function cleanLocator(locator: string): string {
  return locator.replace(/(^|[\s>])([a-z][a-z0-9]*-[a-z0-9-]*)(?=[:\s>]|$)/g, '$1custom');
}

const cleanStyles = (styles: Record<string, string>, fonts: FontPlaceholders) =>
  Object.fromEntries(
    Object.entries(styles).map(([property, value]) => [
      property,
      cleanValue(property, value, fonts),
    ]),
  );

// Variable names any shadcn or Tailwind site uses; others are the original's own words.
const publicVariable =
  /^--(?:background|foreground|card|popover|primary|secondary|muted|accent|destructive|border|input|ring|radius|chart|sidebar|font|color|text|spacing|shadow|tw|tracking|leading|ease|container|breakpoint)(?:-[a-z0-9-]+)?$/;
// Attributes that carry structure, not words: the rest (text, addresses, classes, ids) go.
const structuralAttribute =
  /^(type|tabindex|colspan|rowspan|width|height|viewbox|xmlns|aria-(hidden|expanded|selected|checked|disabled|pressed|current|orientation)|data-(state|orientation|slot|side|align|disabled|highlighted|selected|radix-collection-item))$/i;

function cleanClone(clone: CloneEvidence, fonts: FontPlaceholders): CloneEvidence {
  const variables = new Map<string, string>();
  const variableName = (name: string) => {
    if (publicVariable.test(name)) return name;
    if (!variables.has(name)) variables.set(name, `--var-${variables.size + 1}`);
    return variables.get(name) as string;
  };
  const classes = new Map<string, string>();
  const className = (name: string) => {
    // Icon library names are public, and the analysis spots Lucide icons by them.
    if (/^lucide-[a-z0-9-]+$/.test(name)) return name;
    if (!classes.has(name)) classes.set(name, `class-${classes.size + 1}`);
    return classes.get(name) as string;
  };
  for (const name of Object.keys(clone.rootVariables)) variableName(name);
  const renameVariables = (value: string) =>
    value.replace(/var\(\s*(--[A-Za-z0-9_-]+)/g, (_, name: string) => `var(${variableName(name)}`);
  const pseudo = (value: CloneElementNode['before']) =>
    value && {
      // Generated content is text; only empty content (a drawn shape) survives as it was.
      content: /^(?:""|'')$/.test(value.content) ? value.content : '""',
      styles: cleanStyles(value.styles, fonts),
    };
  const node = (input: CloneElementNode): CloneElementNode => {
    const attrs: Record<string, string> = {};
    for (const [name, value] of Object.entries(input.attrs)) {
      if (name === 'role') {
        const role = ariaRole(value);
        if (role) attrs.role = role;
      } else if (name === 'class') {
        attrs.class = value.split(/\s+/).filter(Boolean).map(className).join(' ');
      } else if (structuralAttribute.test(name)) attrs[name] = value;
    }
    const before = pseudo(input.before);
    const after = pseudo(input.after);
    return {
      tag: customTag(input.tag),
      attrs,
      rect: input.rect,
      styles: cleanStyles(input.styles, fonts),
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
      ...(input.redacted ? { redacted: true as const } : {}),
      children: input.children.flatMap((child: CloneNode) =>
        'text' in child ? [] : [node(child)],
      ),
    };
  };
  const { generator: _generator, ...fingerprints } = clone.fingerprints;
  return {
    ...clone,
    title: '',
    rootVariables: Object.fromEntries(
      Object.entries(clone.rootVariables).map(([name, value]) => [
        variableName(name),
        renameVariables(
          cleanValue(/font|family|typeface/i.test(name) ? 'font-family' : name, value, fonts),
        ),
      ]),
    ),
    fontFaces: [],
    fonts: clone.fonts.map((font) => ({ ...font, family: fontName(unquote(font.family), fonts) })),
    // Stylesheets name everything (classes, fonts, addresses); the computed styles keep their effect.
    stylesheets: [],
    fingerprints,
    tree: node(clone.tree),
  };
}

/** One capture as inspiration mode keeps it. */
export function inspirationCapture(capture: RawCapture, fonts: FontPlaceholders): RawCapture {
  const page = capture.page;
  const cleaned: RawCapture = {
    ...capture,
    page: page && {
      ...page,
      title: '',
      text: '',
      links: [],
      assets: [],
      fonts: page.fonts.map((font) => ({ ...font, family: fontName(unquote(font.family), fonts) })),
      sensitiveLocators: page.sensitiveLocators.map(cleanLocator),
      elements: page.elements.map(
        ({ text: _text, accessibleName: _name, pseudo: _pseudo, ...element }) => {
          const role = ariaRole(element.role);
          const { role: _role, ...rest } = element;
          return {
            ...rest,
            ...(role ? { role } : {}),
            tag: customTag(element.tag),
            locator: cleanLocator(element.locator),
            styles: cleanStyles(element.styles, fonts),
          };
        },
      ),
      layout: {
        ...page.layout,
        elements: page.layout.elements.map(({ text, role, ...element }) => {
          const aria = ariaRole(role);
          return {
            ...element,
            ...(aria ? { role: aria } : {}),
            // The words go; that the element shows text stays, so its type still counts.
            ...(text ? { text: '[text]' } : {}),
            tag: customTag(element.tag),
            styles: cleanStyles(element.styles, fonts),
          };
        }),
      },
    },
    clone: capture.clone && cleanClone(capture.clone, fonts),
  };
  // A brand name can still sit inside a value the rules above don't parse (a shorthand `font`,
  // a variable): every one found as a whole name is replaced in every text value but the
  // screenshot's bytes and the markers this file writes. Names shorter than 3 letters are left.
  const names = [...fonts]
    .filter(([name]) => name.length >= 3)
    .map(([name, placeholder]) => ({
      pattern: new RegExp(
        `(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`,
        'gi',
      ),
      placeholder,
    }));
  const marker = /^\[[a-z]+\]$/;
  return JSON.parse(
    JSON.stringify(cleaned, (key, value) =>
      typeof value === 'string' && key !== 'screenshot' && !marker.test(value)
        ? names.reduce(
            (text, { pattern, placeholder }) => text.replace(pattern, placeholder),
            value,
          )
        : value,
    ),
  ) as RawCapture;
}

/** Every capture of one look in inspiration mode, sharing one set of font placeholders. */
export function inspirationCaptures(captures: RawCapture[]): RawCapture[] {
  const fonts: FontPlaceholders = new Map();
  return captures.map((capture) => inspirationCapture(capture, fonts));
}
