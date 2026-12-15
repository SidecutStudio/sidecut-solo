import type {
  CloneAnalysis,
  CloneComponentRecord,
  CloneTokenRecord,
} from '../contract/clone-analysis';
import {
  type CloneElementNode,
  type CloneEvidence,
  cloneEvidenceVersion,
} from '../contract/clone-evidence';

const properties: Record<string, CloneTokenRecord['category']> = {
  color: 'color',
  'background-color': 'color',
  'border-top-color': 'color',
  'border-right-color': 'color',
  'border-bottom-color': 'color',
  'border-left-color': 'color',
  'font-family': 'type',
  'font-size': 'type',
  'font-weight': 'type',
  'line-height': 'type',
  'letter-spacing': 'type',
  gap: 'spacing',
  'row-gap': 'spacing',
  'column-gap': 'spacing',
  'border-radius': 'radius',
  'box-shadow': 'shadow',
};
for (const side of ['top', 'right', 'bottom', 'left']) {
  properties[`padding-${side}`] = 'spacing';
  properties[`margin-${side}`] = 'spacing';
}

for (const corner of ['top-left', 'top-right', 'bottom-left', 'bottom-right'])
  properties[`border-${corner}-radius`] = 'radius';

// Tailwind sites declare a lot of framework plumbing next to their own design. Theme variables rank
// the site's core design names and fonts first, their variants (foregrounds, sidebar, charts) next,
// its other custom variables after that and Tailwind's stock theme last; --tw-* internals are skipped.
const coreName =
  /^--(?:background|foreground|card|popover|primary|secondary|muted|accent|destructive|border|input|ring|radius)$/;
const fontName = /^--font-(?!weight-)[A-Za-z0-9_-]+$/;
const coreVariant =
  /^--(?:background|foreground|card|popover|primary|secondary|muted|accent|destructive|border|input|ring|radius|chart-\d|sidebar)(?:-[a-z-]+)?$/;
const tailwindDefaults = [
  /^--color-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe)-\d{2,3}$/,
  /^--color-(?:black|white)$/,
  /^--text-(?:xs|sm|base|lg|[2-9]?xl)(?:--line-height)?$/,
  /^--(?:container|breakpoint)-(?:3xs|2xs|xs|sm|md|lg|[2-7]?xl)$/,
  /^--(?:radius|shadow|inset-shadow|drop-shadow|text-shadow|blur)-(?:2xs|xs|sm|md|lg|[2-4]?xl)$/,
  /^--(?:font-weight|tracking|leading|ease|animate|perspective|aspect|default)-/,
  /^--spacing$/,
];
const themeTier = (name: string) =>
  coreName.test(name) || fontName.test(name)
    ? 0
    : coreVariant.test(name)
      ? 1
      : tailwindDefaults.some((pattern) => pattern.test(name))
        ? 3
        : 2;

/** Pure analysis of already redacted capture bytes. Fixed limits bound work and serialized output. */
export function analyzeClone(evidence: CloneEvidence, artifactId: string): CloneAnalysis {
  if (evidence.version !== cloneEvidenceVersion)
    throw new Error('Unsupported clone evidence version');
  const tokenGroups = new Map<CloneTokenRecord['category'], Map<string, CloneTokenRecord>>();
  const components = new Map<string, CloneComponentRecord>();
  const omissions = new Set<string>([
    'Computed-style deltas only; inherited/default values, unseen states and original component implementations are not inferred.',
  ]);
  const add = <T extends CloneTokenRecord | CloneComponentRecord>(
    map: Map<string, T>,
    key: string,
    value: T,
    pointer: string,
    limit: number,
  ) => {
    const previous = map.get(key);
    if (previous) {
      previous.occurrences++;
      if (previous.sources.length < 8) previous.sources.push({ artifactId, pointer });
      else omissions.add('Source examples limited to eight per record.');
    } else if (map.size < limit) map.set(key, { ...value, sources: [{ artifactId, pointer }] });
    else omissions.add('Distinct record limit reached.');
  };
  const token = (
    category: CloneTokenRecord['category'],
    property: string,
    value: string,
    pointer: string,
  ) => {
    if (!value || value.length > 256 || /url\s*\(/i.test(value) || value.includes('[REDACTED')) {
      omissions.add('Empty, redacted, URL-bearing or oversized token values excluded.');
      return;
    }
    let group = tokenGroups.get(category);
    if (!group) {
      group = new Map();
      tokenGroups.set(category, group);
    }
    add(
      group,
      JSON.stringify([category, property, value]),
      { category, property, value, occurrences: 1, sources: [] },
      pointer,
      160,
    );
  };
  let variables = 0;
  for (const [name, value] of Object.entries(evidence.rootVariables)) {
    if (name.startsWith('--tw-')) {
      omissions.add('Tailwind internal --tw-* variables excluded.');
      continue;
    }
    if (++variables > 256) {
      omissions.add('Root variable scan limited to 256 entries.');
      break;
    }
    if (/^--[a-zA-Z0-9_-]{1,80}$/.test(name)) token('theme', name, value, `/rootVariables/${name}`);
  }
  const pending = [{ node: evidence.tree, pointer: '/tree', depth: 0 }];
  let visited = 0;
  while (pending.length) {
    if (++visited > 5000) {
      omissions.add('Element scan limited to 5000 nodes.');
      break;
    }
    const item = pending.pop();
    if (!item) break;
    const { node, pointer, depth } = item;
    if (node.redacted) continue;
    for (const [property, category] of Object.entries(properties)) {
      const value = node.styles[property];
      if (value) token(category, property, value, `${pointer}/styles/${property}`);
    }
    const component = (kind: CloneComponentRecord['kind'], signature: string) => {
      if (signature.length > 256) {
        omissions.add('Oversized component signatures excluded.');
        return;
      }
      add(
        components,
        `${kind}:${signature}`,
        { kind, signature, occurrences: 1, sources: [] },
        pointer,
        120,
      );
    };
    if (['header', 'nav', 'main', 'section', 'article', 'aside', 'footer'].includes(node.tag))
      component('section', node.tag);
    const slot = node.attrs['data-slot'];
    if (slot && /^[a-z][a-z0-9-]{0,79}$/.test(slot))
      component('shadcn-candidate', `data-slot=${slot}`);
    if ('data-radix-collection-item' in node.attrs || node.attrs.id?.startsWith('radix-'))
      component('radix-candidate', 'Radix attribute/id marker');
    for (const name of (node.attrs.class ?? '').slice(0, 4096).split(/\s+/).slice(0, 128)) {
      if (/^lucide-[a-z0-9-]{1,80}$/.test(name)) component('lucide-candidate', name);
    }
    const children = node.children.filter((child): child is CloneElementNode => !('text' in child));
    if (children.length > 12)
      omissions.add(
        'Repeated-structure detection excludes containers with more than 12 element children.',
      );
    if (children.length && children.length <= 12 && node.attrs.class)
      component(
        'repeated-structure',
        JSON.stringify([node.tag, node.attrs.class, children.map((child) => child.tag)]),
      );
    if (depth >= 64) {
      if (children.length) omissions.add('Tree depth limited to 64.');
      continue;
    }
    for (let index = Math.min(node.children.length, 5000) - 1; index >= 0; index--) {
      const child = node.children[index];
      if (child && !('text' in child))
        pending.push({ node: child, pointer: `${pointer}/children/${index}`, depth: depth + 1 });
    }
    if (node.children.length > 5000) omissions.add('Child scan limited to 5000 entries.');
  }
  if (evidence.truncated) omissions.add('Source capture truncated.');
  if (evidence.redactedElements) omissions.add('Source contains redacted regions.');
  // Reserve representation for each measured category before filling the shared budget.
  // Root variables and early DOM colors must not crowd out typography and layout.
  const groups = [...tokenGroups].map(([category, group]) =>
    category === 'theme'
      ? [...group.values()]
          .map((record, index) => ({ record, index, tier: themeTier(record.property) }))
          .sort((a, b) => a.tier - b.tier || a.index - b.index)
          .map(({ record }) => record)
      : [...group.values()],
  );
  const tokens: CloneTokenRecord[] = [];
  for (
    let index = 0;
    tokens.length < 160 && groups.some((group) => index < group.length);
    index++
  ) {
    for (const group of groups) {
      const record = group[index];
      if (record && tokens.length < 160) tokens.push(record);
    }
  }
  if (groups.reduce((count, group) => count + group.length, 0) > tokens.length)
    omissions.add('Distinct record limit reached.');
  return {
    version: 'replicalab-clone-analysis/1',
    tokens,
    components: [...components.values()].filter(
      (record) => record.kind !== 'repeated-structure' || record.occurrences > 1,
    ),
    coverage: 'partial',
    omissions: [...omissions],
  };
}
