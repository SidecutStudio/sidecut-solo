import type { CloneAnalysis, CloneTokenRecord } from '../contract/clone-analysis';

// Which face a font stack really shows: a web font that never loaded gives way to the next name.

const fontKey = (name: string) =>
  name
    .trim()
    .replace(/^(["'])(.*)\1$/, '$2')
    .trim()
    .toLowerCase();

// The web fonts a page declared (`document.fonts`), by name, and whether any face of each shows.
// A face still loading when the capture stopped waiting isn't on screen yet: its fallback is.
export function addFaces(
  faces: Map<string, boolean>,
  fonts: ReadonlyArray<{ family: string; status: string }>,
): Map<string, boolean> {
  for (const font of fonts) {
    const name = fontKey(font.family);
    const shown = font.status === 'loaded';
    if (name) faces.set(name, faces.get(name) === true || shown);
  }
  return faces;
}

/**
 * The clone analysis a saved look is made from, with each font stack starting at the face its
 * text shows (as the measured values do), and stacks that become the same merged into one.
 */
export function withShownFonts(
  analysis: CloneAnalysis,
  fonts: ReadonlyArray<{ family: string; status: string }>,
): CloneAnalysis {
  const faces = addFaces(new Map(), fonts);
  if (!faces.size) return analysis;
  const merged = new Map<string, CloneTokenRecord>();
  const tokens: CloneTokenRecord[] = [];
  for (const token of analysis.tokens) {
    if (token.property !== 'font-family') {
      tokens.push(token);
      continue;
    }
    const value = shownStack(token.value, faces);
    if (!value) continue;
    const same = merged.get(value);
    if (same) {
      same.occurrences += token.occurrences;
      same.sources = [...same.sources, ...token.sources].slice(0, 8);
      continue;
    }
    const shown = { ...token, value, sources: [...token.sources] };
    merged.set(value, shown);
    tokens.push(shown);
  }
  return { ...analysis, tokens };
}

// A stack's names, split on the commas between them: a comma or apostrophe inside a quoted
// name ("Acme, Display", "Pat's Font") belongs to the name.
function stackNames(stack: string): string[] {
  const names: string[] = [];
  let current = '';
  let quote = '';
  for (const char of stack) {
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === ',') {
      names.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  names.push(current);
  return names;
}

// Generic names every browser has: the first one in a stack always shows, so names after it don't.
const genericFont =
  /^(?:system-ui|ui-(?:serif|sans-serif|monospace|rounded)|-apple-system|blinkmacsystemfont|sans-serif|serif|monospace|cursive|fantasy|emoji|math)$/;

// A stack from the face its text actually shows. A web font that loaded wins over the names
// before it ("SF Pro Display, Inter" with Inter loaded reads "Inter"), unless a generic name comes
// first. With none loaded, web fonts the page declared but never loaded give way to the next
// name, and names the page didn't declare (an installed font) stay. Without the page's font list
// the stack stays as it is.
export function shownStack(stack: string, faces: ReadonlyMap<string, boolean>): string {
  if (!faces.size) return stack;
  const parts = stackNames(stack);
  let shown = -1;
  for (let index = 0; index < parts.length; index++) {
    const name = fontKey(parts[index] ?? '');
    if (genericFont.test(name)) break;
    if (faces.get(name) === true) {
      shown = index;
      break;
    }
  }
  if (shown < 0) shown = parts.findIndex((part) => faces.get(fontKey(part)) !== false);
  // Every name failed, so the browser's own default shows: the stack names no face.
  if (shown < 0) return '';
  return shown <= 0
    ? stack
    : parts
        .slice(shown)
        .map((part) => part.trim())
        .join(', ');
}
