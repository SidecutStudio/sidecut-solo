import type { LayoutElement, RawCapture } from '../contract/raw-capture';
import { cleanValue, type FontPlaceholders, roleOf } from './inspiration';

// One capture as Reference Rebuild's `<screen>.styles.json`: the page's most used values (tokens)
// and every visible element's box and drawn styles. Like Reference Rebuild's capture-styles, it
// always names elements by role and replaces brand fonts and image addresses, so a builder sees
// what is drawn, not how the original is written.

export interface StylesJson {
  viewport: { width: number; height: number };
  page: { width: number; height: number; background: string };
  truncated?: true;
  tokens: Record<string, { value: string; uses: number }[]>;
  elements: {
    role: string;
    text?: string;
    box: [number, number, number, number];
    style: Record<string, string>;
  }[];
}

/** Values that mean "nothing drawn". */
const quiet = new Set([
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
]);

/** Turns a page's layout into the file: cleaned styles and the most used values. */
export function describeStyles(raw: {
  viewport: StylesJson['viewport'];
  page: StylesJson['page'];
  truncated: boolean;
  elements: LayoutElement[];
}): StylesJson {
  const tally: Record<string, Record<string, number>> = {};
  const count = (kind: string, value: string | undefined) => {
    if (!value || quiet.has(value)) return;
    tally[kind] ??= {};
    tally[kind][value] = (tally[kind][value] ?? 0) + 1;
  };
  const fonts: FontPlaceholders = new Map();
  const elements = raw.elements.map((element) => {
    const style: Record<string, string> = {};
    for (const [property, value] of Object.entries(element.styles))
      if (!quiet.has(value)) style[property] = cleanValue(property, value, fonts);
    const css = { ...element.styles, ...style };
    count('backgrounds', css['background-color']);
    count('radii', css['border-radius']);
    count('shadows', css['box-shadow']);
    count(
      'borders',
      css['border-top'] && !css['border-top'].startsWith('0px') ? css['border-top'] : '',
    );
    count('paddings', css.padding);
    count('gaps', css.gap);
    if (element.text) {
      // Type tokens come from elements with their own text, not the containers they inherit from.
      count('colors', css.color);
      // A quiet line height (`normal`) isn't recorded, so it is named here.
      count('fontSizes', `${css['font-size']}/${css['line-height'] ?? 'normal'}`);
      count('fontWeights', css['font-weight']);
      count('fontFamilies', css['font-family']);
    }
    return {
      role: roleOf(element),
      ...(element.text ? { text: element.text } : {}),
      box: element.box,
      style,
    };
  });
  const tokens: StylesJson['tokens'] = {};
  for (const [kind, values] of Object.entries(tally))
    tokens[kind] = Object.entries(values)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 24)
      .map(([value, uses]) => ({ value, uses }));
  return {
    viewport: raw.viewport,
    page: raw.page,
    ...(raw.truncated ? { truncated: true as const } : {}),
    tokens,
    elements,
  };
}

/** The styles.json of one capture, or null when the page couldn't be captured. */
export function stylesView(capture: RawCapture): StylesJson | null {
  const page = capture.page;
  if (!page) return null;
  // The first sampled element is the body, which carries the page background.
  const body = page.elements.find((element) => element.tag === 'body');
  return describeStyles({
    viewport: { width: capture.viewport.width, height: capture.viewport.height },
    page: {
      width: page.documentWidth,
      height: page.documentHeight,
      background: body?.styles['background-color'] ?? 'rgba(0, 0, 0, 0)',
    },
    truncated: page.layout.truncated,
    elements: page.layout.elements,
  });
}
