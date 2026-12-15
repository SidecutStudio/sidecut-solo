import type {
  CloneAnalysis,
  CloneComponentRecord,
  CloneSourceReference,
  CloneTokenRecord,
} from '../contract/clone-analysis';
import type { Look } from '../contract/look';

// A look's design as CSS variables, a Tailwind theme and named scales, each value keeping the
// element it came from. From Clone Lab's design export, which Builder vendored.

interface CloneExportToken {
  name: string;
  value: string;
  uses?: number;
  sources: CloneSourceReference[];
}
export interface CloneDesignExport {
  evidenceId: string;
  coverage: 'partial';
  counts: Record<string, number>;
  tokens: Record<string, CloneExportToken[]>;
  components: CloneComponentRecord[];
  css: string;
  tailwind: string;
  gaps: string[];
}

/** Captured text is data; never let URLs, paths, secrets or declaration syntax become code. */
function safeText(value: string) {
  return (
    !/(?:https?:|file:|data:|url\s*\(|(?:bearer|token|secret|password|authorization|cookie|api[_-]?key|credential)\s*[:= ]|(?:~?\/|[A-Za-z]:[\\/])[\w.-]|gh[pousr]_|github_pat_|sk-[A-Za-z0-9_-]+|AKIA[A-Z0-9]+|\[redacted)/i.test(
      value,
    ) && !/\p{Cc}/u.test(value)
  );
}

function safe(value: string) {
  return (
    safeText(value) &&
    !/[;{}<>\\]|\/\*|\*\//.test(value) &&
    !/\b(?:image-set|image|cross-fade|paint|element|expression)\s*\(/i.test(value)
  );
}

export type Scale =
  | 'colors'
  | 'fonts'
  | 'textSizes'
  | 'fontWeights'
  | 'lineHeights'
  | 'letterSpacings'
  | 'spacing'
  | 'radii'
  | 'shadows';
export const scales: Record<Scale, { prefix: string; max: number; numeric: boolean }> = {
  colors: { prefix: '--color-', max: 24, numeric: false },
  fonts: { prefix: '--font-', max: 6, numeric: false },
  textSizes: { prefix: '--text-', max: 12, numeric: true },
  fontWeights: { prefix: '--font-weight-', max: 6, numeric: true },
  lineHeights: { prefix: '--leading-', max: 8, numeric: true },
  letterSpacings: { prefix: '--tracking-', max: 6, numeric: true },
  spacing: { prefix: '--spacing-', max: 16, numeric: true },
  radii: { prefix: '--radius-', max: 8, numeric: true },
  shadows: { prefix: '--shadow-', max: 6, numeric: false },
};
export function scaleOf(property: string): Scale | undefined {
  if (
    /^(?:color|background-color|border-color|border-(?:top|right|bottom|left)-color)$/.test(
      property,
    )
  )
    return 'colors';
  if (property === 'font-family') return 'fonts';
  if (property === 'font-size') return 'textSizes';
  if (property === 'font-weight') return 'fontWeights';
  if (property === 'line-height') return 'lineHeights';
  if (property === 'letter-spacing') return 'letterSpacings';
  if (
    /^(?:spacing|gap|row-gap|column-gap|(?:padding|margin)(?:-(?:top|right|bottom|left))?)$/.test(
      property,
    )
  )
    return 'spacing';
  if (property === 'radius' || /radius$/.test(property)) return 'radii';
  if (property === 'shadow' || property === 'box-shadow') return 'shadows';
  return undefined;
}
export const SHADCN = new Set([
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'destructive',
  'destructive-foreground',
  'border',
  'input',
  'ring',
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
  'sidebar',
  'sidebar-foreground',
  'sidebar-primary',
  'sidebar-primary-foreground',
  'sidebar-accent',
  'sidebar-accent-foreground',
  'sidebar-border',
  'sidebar-ring',
]);
const EMPTY = new Set([
  '',
  'none',
  'normal',
  'auto',
  '0',
  '0px',
  'transparent',
  'rgba(0, 0, 0, 0)',
  'initial',
  'inherit',
  'unset',
]);
/** Values go into CSS text, so anything that could close a declaration or comment is dropped. */
export function cssValue(value: string) {
  const v = value.trim();
  return EMPTY.has(v) || v.startsWith('[redacted') || /[;{}<>\\\n\r]|\/\*|\*\//.test(v)
    ? undefined
    : v;
}
export function px(value: string) {
  const m = /^(-?[\d.]+)(px|rem|em)?$/.exec(value);
  return m ? Number(m[1]) * (m[2] === 'rem' || m[2] === 'em' ? 16 : 1) : Number.POSITIVE_INFINITY;
}
/** One captured state per export: never merge conflicting page, viewport or theme values. */
export function buildCloneDesignExport(
  evidenceId: string,
  analysis: CloneAnalysis,
): CloneDesignExport {
  const gaps = new Set<string>([
    'Partial computed-style deltas from one captured state. Unseen states, defaults and original component implementations are not inferred.',
  ]);
  const tokens: Record<string, CloneExportToken[]> = { theme: [] };
  const groups = new Map<string, Map<string, CloneExportToken>>();
  for (const key of Object.keys(scales)) groups.set(key, new Map());
  const names = new Set<string>();
  const theme = tokens.theme as CloneExportToken[];
  for (const record of analysis.tokens) {
    if (!safe(record.value) || !safe(record.property)) {
      gaps.add('Unsafe, redacted or URL-bearing values excluded.');
      continue;
    }
    if (record.category === 'theme') {
      if (
        !/^--[A-Za-z0-9_-]{1,80}$/.test(record.property) ||
        /secret|token|password|credential|authorization|cookie|api.?key/i.test(record.property)
      ) {
        gaps.add('Unsafe variable names excluded.');
        continue;
      }
      if (names.has(record.property)) {
        gaps.add('Duplicate theme variable definitions excluded.');
        continue;
      }
      if (theme.length >= 64) {
        gaps.add('Theme export limited to 64 variables.');
        continue;
      }
      names.add(record.property);
      theme.push({ name: record.property, value: record.value, sources: record.sources });
      continue;
    }
    const scale = scaleOf(record.property);
    const expected: Record<Scale, CloneTokenRecord['category']> = {
      colors: 'color',
      fonts: 'type',
      textSizes: 'type',
      fontWeights: 'type',
      lineHeights: 'type',
      letterSpacings: 'type',
      spacing: 'spacing',
      radii: 'radius',
      shadows: 'shadow',
    };
    if (!scale || expected[scale] !== record.category || !cssValue(record.value)) continue;
    if (scale === 'spacing' && /^-\d/.test(record.value)) {
      gaps.add(
        'Negative margin deltas excluded from the shared spacing scale; source findings retain them.',
      );
      continue;
    }
    const group = groups.get(scale);
    if (!group) continue;
    const existing = group.get(record.value);
    if (existing) {
      existing.uses = Math.min(Number.MAX_SAFE_INTEGER, (existing.uses ?? 0) + record.occurrences);
      for (const source of record.sources)
        if (
          existing.sources.length < 8 &&
          !existing.sources.some(
            (s) => s.artifactId === source.artifactId && s.pointer === source.pointer,
          )
        )
          existing.sources.push(source);
    } else
      group.set(record.value, {
        name: '',
        value: record.value,
        uses: record.occurrences,
        sources: [...record.sources],
      });
  }
  // Preserve site names and skip generated names which would collide with them.
  for (const scale of Object.keys(scales) as Scale[]) {
    const { max, numeric } = scales[scale];
    // Tailwind shares text-* between colors/sizes and font-* between families/weights.
    const prefix =
      scale === 'fonts'
        ? '--font-family-'
        : scale === 'textSizes'
          ? '--text-size-'
          : scales[scale].prefix;
    const collides = (name: string) => {
      const counterpart = name.startsWith('--font-weight-')
        ? name.replace('--font-weight-', '--font-')
        : name.startsWith('--font-')
          ? name.replace('--font-', '--font-weight-')
          : name.startsWith('--color-')
            ? name.replace('--color-', '--text-')
            : name.startsWith('--text-')
              ? name.replace('--text-', '--color-')
              : name;
      return names.has(name) || names.has(counterpart);
    };
    const values = [...(groups.get(scale)?.values() ?? [])].sort(
      (a, b) => (b.uses ?? 0) - (a.uses ?? 0) || a.value.localeCompare(b.value),
    );
    if (values.length > max)
      gaps.add('Generated scales limited to their most frequent captured values.');
    const top = values.slice(0, max);
    if (numeric) top.sort((a, b) => px(a.value) - px(b.value) || a.value.localeCompare(b.value));
    let index = 0;
    for (const token of top) {
      do {
        token.name = `${prefix}${++index}`;
      } while (collides(token.name));
      names.add(token.name);
    }
    tokens[scale] = top;
  }
  const components = analysis.components.filter((c) => safe(c.signature)).slice(0, 12);
  if (components.length !== analysis.components.length)
    gaps.add(
      'Component candidates limited to 12 safe examples; they are markers, not recovered implementations.',
    );
  if (components.length)
    gaps.add(
      'Component candidates are evidence markers only; no component source or behavior is generated.',
    );
  const sourceOmissions = analysis.omissions.map((omission) =>
    safeText(omission) ? omission.slice(0, 320) : 'Unsafe source omission text excluded.',
  );
  const header =
    '/* Clone Lab: derived from one captured state. Numbered names are generated; component markers do not prove a library or implementation. */';
  const block = (open: string, lines: string[]) =>
    lines.length ? [`${open} {`, ...lines, '}'] : [];
  const declaration = (t: CloneExportToken) =>
    `  ${t.name}: ${t.value};${t.uses ? ` /* ${t.uses} uses */` : ''}`;
  let byteLimited = false;
  const render = (): CloneDesignExport => {
    const scaleLines = (Object.keys(scales) as Scale[]).flatMap(
      (k) => tokens[k]?.map(declaration) ?? [],
    );
    const aliases: string[] = theme
      .filter((token) =>
        /^--(?:color|font|text|font-weight|leading|tracking|spacing|radius|shadow)-[A-Za-z0-9_-]+$/.test(
          token.name,
        ),
      )
      .map(declaration);
    for (const token of theme) {
      const name = token.name.slice(2);
      if (SHADCN.has(name) && !names.has(`--color-${name}`)) {
        if (names.has(`--text-${name}`)) {
          gaps.add(
            'Color aliases that collide with captured text-size utility names excluded; original variables retained.',
          );
          continue;
        }
        // Channel triples do not identify their color space. Do not guess an hsl() wrapper.
        if (
          /^(?:#(?:[a-f0-9]{3}|[a-f0-9]{4}|[a-f0-9]{6}|[a-f0-9]{8})|(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\([^;{}]+\))$/i.test(
            token.value,
          )
        )
          aliases.push(`  --color-${name}: var(${token.name});`);
        else
          gaps.add(
            'Some named theme values have no verified Tailwind color mapping; original variables are retained.',
          );
      }
    }
    if (
      theme.some((t) => t.name === '--radius' && /^\d+(?:\.\d+)?(?:px|rem|em)$/.test(t.value)) &&
      !names.has('--radius-lg')
    )
      aliases.push('  --radius-lg: var(--radius);');
    if (![...Object.values(tokens)].some((items) => items.length))
      gaps.add('No usable design values were found in this captured state.');
    const referenced = new Set(
      Object.values(tokens).flatMap((items) =>
        items.flatMap((t) => [...t.value.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)/g)].map((m) => m[1])),
      ),
    );
    if (
      [...referenced].some(
        (name) => !Object.values(tokens).some((items) => items.some((t) => t.name === name)),
      )
    )
      gaps.add('Some values reference variables absent from this bounded export.');
    const notes = [
      ...new Set([
        ...(byteLimited
          ? ['Export byte limit reached; source examples and scale records limited.']
          : []),
        ...sourceOmissions.filter((note) => /truncated|redacted regions/i.test(note)),
        ...gaps,
        ...sourceOmissions,
      ]),
    ];
    const boundedNotes =
      notes.length > 8
        ? [
            ...notes.slice(0, 7),
            `${notes.length - 7} additional source/export limitations omitted.`,
          ]
        : notes;
    return {
      evidenceId,
      coverage: 'partial',
      tokens,
      components,
      counts: Object.fromEntries(Object.entries(tokens).map(([key, items]) => [key, items.length])),
      css: [header, ...block(':root', [...theme.map(declaration), ...scaleLines])].join('\n'),
      tailwind: [
        header,
        ...block(':root', theme.map(declaration)),
        ...block('@theme inline', [...aliases, ...scaleLines]),
      ].join('\n'),
      gaps: boundedNotes,
    };
  };
  let output = render();
  if (new TextEncoder().encode(JSON.stringify(output)).byteLength > 40000) {
    byteLimited = true;
    // Keep a verifiable source for every value before dropping measured categories.
    for (const items of Object.values(tokens))
      for (const token of items) token.sources = token.sources.slice(0, 1);
    output = render();
  }
  // Includes code, metadata and provenance. Leaves room inside MCP's existing 48 KiB envelope.
  while (new TextEncoder().encode(JSON.stringify(output)).byteLength > 40000) {
    byteLimited = true;
    if (components.length) components.pop();
    else {
      const last = Object.values(tokens)
        .filter((items) => items.length)
        .sort((a, b) => b.length - a.length)[0];
      if (!last) break;
      last.pop();
    }
    output = render();
  }
  return output;
}

// The export keeps the first 64 theme variables, and Tailwind sites declare a lot of framework
// plumbing next to their own design. Rank before exporting: the site's core design names and
// fonts first, its other custom variables next, Tailwind's stock theme last, and its internal
// --tw-* variables not at all.
const coreNames =
  /^--(?:background|foreground|card|popover|primary|secondary|muted|accent|destructive|border|input|ring|radius|chart-\d|sidebar)(?:-[a-z-]+)?$/;
const fontName = /^--font-(?!weight-)[A-Za-z0-9_-]+$/;
const tailwindDefaults = [
  /^--color-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe)-\d{2,3}$/,
  /^--color-(?:black|white)$/,
  /^--text-(?:xs|sm|base|lg|[2-9]?xl)(?:--line-height)?$/,
  /^--(?:container|breakpoint)-(?:3xs|2xs|xs|sm|md|lg|[2-7]?xl)$/,
  /^--(?:radius|shadow|inset-shadow|drop-shadow|text-shadow|blur)-(?:2xs|xs|sm|md|lg|[2-4]?xl)$/,
  /^--(?:font-weight|tracking|leading|ease|animate|perspective|aspect|default)-/,
  /^--spacing$/,
];

export function rankThemeVariables(analysis: CloneAnalysis): CloneAnalysis {
  const tier = (property: string) =>
    coreNames.test(property) || fontName.test(property)
      ? 0
      : tailwindDefaults.some((pattern) => pattern.test(property))
        ? 2
        : 1;
  const theme = analysis.tokens
    .filter((token) => token.category === 'theme' && !token.property.startsWith('--tw-'))
    .map((token, index) => ({ token, index, tier: tier(token.property) }))
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map(({ token }) => token);
  return {
    ...analysis,
    tokens: [...theme, ...analysis.tokens.filter((token) => token.category !== 'theme')],
  };
}

/** The design export of a look's analysis, with its theme variables ranked first. */
export function lookDesignExport(look: Look): CloneDesignExport | null {
  return look.analysis
    ? buildCloneDesignExport(look.analysis.id, rankThemeVariables(look.analysis.value))
    : null;
}
