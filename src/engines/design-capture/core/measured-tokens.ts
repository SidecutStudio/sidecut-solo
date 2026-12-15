import type { Observation } from '../contract/evidence';
import { evidenceFamily } from '../contract/evidence';
import { sha256, stableId, stableJson } from './hashing';
import { addFaces, shownStack } from './shown-fonts';

// Measured tokens: exact computed values grouped by how often the page uses them. These are
// observed usage clusters, not authored tokens.

/** One capture's style observations and the elements they were measured on. */
export interface MeasuredSource {
  observations: Observation[];
  dom: {
    elements: ReadonlyArray<{ locator: string; styles: Record<string, string>; ownText?: boolean }>;
    fonts?: ReadonlyArray<{ family: string; status: string }>;
  };
}

export interface MeasuredToken {
  category: 'color' | 'font-family' | 'font-size' | 'font-weight' | 'spacing' | 'radius' | 'shadow';
  value: string;
  occurrenceCount: number;
  sourceSelectors: string[];
  basis: string;
}

interface ScopedMeasuredToken extends MeasuredToken {
  targetId: string;
  routeId: string;
  stateId: string;
  captureProfileHash: string;
  sourceUrl: string;
  origin: Observation['origin'];
}

export interface DesignAnalysis {
  /** Backwards-compatible cross-capture aggregates used by the human-readable notes. */
  tokens: MeasuredToken[];
  /** The same measurements kept separate by their source observation identity. */
  scopedTokens: ScopedMeasuredToken[];
  observations: Observation<MeasuredToken>[];
  /** Exact number of distinct scope/category/value clusters omitted by the bounded result. */
  omittedDerivedObservationCount: number;
  designMarkdown: string;
  agentBrief: string;
}

const DEFAULT_MAX_DERIVED_OBSERVATIONS = 1_200;
const HARD_MAX_DERIVED_OBSERVATIONS = 10_000;

interface SourceGroup {
  identity: string;
  sources: Observation[];
  elements: Array<{ locator: string; styles: Record<string, string>; ownText?: boolean }>;
  /** Web fonts the page declared, by name, and whether any face of each loaded. */
  faces: Map<string, boolean>;
}

interface CandidateToken {
  category: MeasuredToken['category'];
  value: string;
  selector: string;
}

/** Groups exact computed values per captured state, then across them. */
export function deriveDesignTokens(
  captures: Array<{
    targetId: string;
    result: MeasuredSource;
  }>,
  options: { maxDerivedObservations?: number } = {},
): DesignAnalysis {
  const requestedMaximum = options.maxDerivedObservations;
  const maxDerivedObservations = Number.isFinite(requestedMaximum)
    ? Math.max(
        0,
        Math.min(
          HARD_MAX_DERIVED_OBSERVATIONS,
          Math.floor(requestedMaximum ?? DEFAULT_MAX_DERIVED_OBSERVATIONS),
        ),
      )
    : DEFAULT_MAX_DERIVED_OBSERVATIONS;
  const groups = new Map<
    string,
    {
      category: MeasuredToken['category'];
      value: string;
      selectors: Set<string>;
      count: number;
      source: Observation[];
      coverage: Observation['coverage'];
    }
  >();
  const sourceGroupsByIdentity = new Map<string, SourceGroup>();
  for (const { targetId, result } of captures) {
    const sourceRecords = result.observations.filter(
      (item) => item.kind === 'style' && item.epistemicStatus === 'observed',
    );
    if (!sourceRecords.length) continue;
    const captureIdentities = new Set<string>();
    for (const source of sourceRecords) {
      // A capture result may only contribute evidence for the target that owns its DOM.
      if (source.targetId !== targetId) continue;
      const identity = identityKey(source);
      const group = sourceGroupsByIdentity.get(identity) ?? {
        identity,
        sources: [],
        elements: [],
        faces: new Map<string, boolean>(),
      };
      if (!group.sources.some((item) => item.evidenceId === source.evidenceId))
        group.sources.push(source);
      if (!captureIdentities.has(identity)) {
        group.elements.push(...result.dom.elements);
        addFaces(group.faces, result.dom.fonts ?? []);
      }
      captureIdentities.add(identity);
      sourceGroupsByIdentity.set(identity, group);
    }
  }
  const sourceGroups = [...sourceGroupsByIdentity.values()].sort((a, b) =>
    a.identity.localeCompare(b.identity),
  );
  const baseQuota = sourceGroups.length
    ? Math.floor(maxDerivedObservations / sourceGroups.length)
    : 0;
  const extraQuota = sourceGroups.length ? maxDerivedObservations % sourceGroups.length : 0;
  const extraGroupIndexes = new Set<number>();
  if (extraQuota > 0) {
    for (let index = 0; index < extraQuota; index++) {
      // Spread remainder slots across the sorted source list for deterministic fairness.
      extraGroupIndexes.add(Math.floor(((index + 0.5) * sourceGroups.length) / extraQuota));
    }
  }
  let totalDistinctClusters = 0;
  const selectedKeys = new Set<string>();
  for (let groupIndex = 0; groupIndex < sourceGroups.length; groupIndex++) {
    const sourceGroup = sourceGroups[groupIndex];
    if (!sourceGroup) continue;
    const quota = Math.min(
      maxDerivedObservations,
      baseQuota + (extraGroupIndexes.has(groupIndex) ? 1 : 0),
    );
    const distinct = new Set<string>();
    for (const candidate of candidatesFor(sourceGroup.elements, sourceGroup.faces)) {
      const valueKey = `${candidate.category}\0${candidate.value}`;
      if (distinct.has(valueKey)) continue;
      distinct.add(valueKey);
      totalDistinctClusters++;
      if (distinct.size <= quota) selectedKeys.add(`${sourceGroup.identity}\0${valueKey}`);
    }
  }
  for (const sourceGroup of sourceGroups) {
    const sources = sourceGroup.sources;
    for (const candidate of candidatesFor(sourceGroup.elements, sourceGroup.faces)) {
      const key = `${sourceGroup.identity}\0${candidate.category}\0${candidate.value}`;
      if (!selectedKeys.has(key)) continue;
      const group = groups.get(key) ?? {
        category: candidate.category,
        value: candidate.value,
        selectors: new Set<string>(),
        count: 0,
        source: sources,
        coverage: sources.some((item) => item.coverage === 'partial') ? 'partial' : 'complete',
      };
      group.count++;
      if (group.selectors.size < 12) group.selectors.add(candidate.selector);
      groups.set(key, group);
    }
  }
  const scoped = [...groups.entries()].flatMap(([key, group]) => {
    const identity = key.split('\0', 1)[0] ?? '';
    const source = sourceGroupsByIdentity.get(identity);
    const first = source?.sources[0];
    if (!first) return [];
    const token: MeasuredToken = {
      category: group.category,
      value: group.value,
      occurrenceCount: group.count,
      sourceSelectors: [...group.selectors],
      basis: 'Exact computed-style value grouped within one captured source state.',
    };
    return [
      {
        token: {
          ...token,
          targetId: first.targetId,
          routeId: first.routeId,
          stateId: first.stateId,
          captureProfileHash: first.captureProfileHash,
          sourceUrl: first.sourceUrl,
          origin: first.origin,
        } satisfies ScopedMeasuredToken,
        measured: token,
        source: group.source,
        coverage: group.coverage,
      },
    ];
  });
  const scopedTokens = scoped.map(({ token }) => token).sort(scopedTokenOrder);
  const omittedDerivedObservationCount = Math.max(0, totalDistinctClusters - scoped.length);
  const aggregateGroups = new Map<string, MeasuredToken>();
  for (const { measured: token } of scoped) {
    const key = `${token.category}\0${token.value}`;
    const current = aggregateGroups.get(key);
    aggregateGroups.set(
      key,
      current
        ? {
            ...current,
            occurrenceCount: current.occurrenceCount + token.occurrenceCount,
            sourceSelectors: [
              ...new Set([...current.sourceSelectors, ...token.sourceSelectors]),
            ].slice(0, 12),
          }
        : {
            ...token,
            basis: 'Exact computed-style value aggregated across retained source-state clusters.',
          },
    );
  }
  const tokens = [...aggregateGroups.values()].sort(tokenOrder).slice(0, 120);
  const styleRecords = sourceGroups.flatMap((group) => group.sources);
  const now = new Date().toISOString();
  const observations: Observation<MeasuredToken>[] = scoped.map(
    ({ token: scope, measured: token, source, coverage }) => {
      const evidenceIds = [...new Set(source.map((item) => item.evidenceId))];
      return {
        schemaVersion: evidenceFamily,
        evidenceId: stableId('evidence-derived', [token, evidenceIds]),
        contentHash: sha256(stableJson(token)),
        targetId: scope.targetId,
        routeId: scope.routeId,
        stateId: scope.stateId,
        captureProfileHash: scope.captureProfileHash,
        sourceUrl: scope.sourceUrl,
        capturedAt: now,
        kind: 'style',
        epistemicStatus: 'derived',
        coverage,
        origin: scope.origin,
        method: 'exact-computed-style-frequency-clustering-v1',
        provider: 'native-browser',
        value: token,
        evidenceIds,
        artifactIds: [],
        omissions: [],
      };
    },
  );
  const sections = new Map<string, MeasuredToken[]>();
  tokens.forEach((token) => {
    sections.set(token.category, [...(sections.get(token.category) ?? []), token]);
  });
  const designMarkdown = [
    '# Measured design notes',
    '',
    '> Values below aggregate exact computed styles across retained source-state clusters. Each derived evidence observation remains scoped to its source target, route, state, and capture profile; aggregates describe the retained selection and are not claims about the original design system.',
    '',
    ...[...sections.entries()].map(
      ([category, values]) =>
        `## ${title(category)}\n\n${
          values
            .slice(0, 30)
            .map(
              (token) =>
                `- \`${escapeMarkdown(token.value)}\` — observed ${token.occurrenceCount} time(s); examples: ${token.sourceSelectors
                  .slice(0, 3)
                  .map((selector) => `\`${escapeMarkdown(selector)}\``)
                  .join(', ')}`,
            )
            .join('\n') || '- No values measured.'
        }`,
    ),
    '',
    '## Coverage',
    '',
    `- Captured viewport states: ${sourceGroups.length}`,
    `- Source style observations: ${styleRecords.length}`,
    `- Derived evidence observations retained: ${observations.length}`,
    `- Distinct derived evidence observations omitted: ${omittedDerivedObservationCount}`,
    '- Retained token summaries describe only the selected derived evidence observations.',
    '- Breakpoints beyond the sampled viewports remain unknown.',
    '- Canvas, closed shadow DOM, and cross-origin widgets may be present only as pixels and are not structured here.',
  ].join('\n');
  const agentBrief = [
    '# Agent brief',
    '',
    'Use this brief with the evidence bundle to plan an independently authored implementation. It does not include or execute source page scripts.',
    '',
    `- Captured states: ${sourceGroups.length}`,
    `- Retained evidence-backed style clusters: ${observations.length}`,
    `- Distinct derived evidence observations omitted: ${omittedDerivedObservationCount}`,
    '- Aggregate summaries describe only the selected retained evidence observations.',
    '- Treat every value as measured in the sampled rendered states; do not assume it is a source design token.',
    '- Check artifact previews and omissions before reproducing assets or interactions.',
    '- Recheck responsive behavior at viewports beyond the sampled widths.',
    '- Do not infer account, payment, or submission behavior from this bundle.',
  ].join('\n');
  return {
    tokens,
    scopedTokens,
    observations,
    omittedDerivedObservationCount,
    designMarkdown,
    agentBrief,
  };
}

function identityKey(item: Observation): string {
  return stableJson([
    item.targetId,
    item.routeId,
    item.stateId,
    item.captureProfileHash,
    item.sourceUrl,
    item.origin,
  ]);
}

// The colours of the borders an element shows: a side counts when it has a width (a side with no
// border style computes to 0), and a colour counts once per element however many sides use it.
function borderColours(styles: Record<string, string>): string[] {
  const colours = new Set<string>();
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const colour = styles[`border-${side}-color`];
    if (colour && Number.parseFloat(styles[`border-${side}-width`] ?? '') > 0) colours.add(colour);
  }
  return [...colours];
}

function* candidatesFor(
  elements: ReadonlyArray<{ locator: string; styles: Record<string, string>; ownText?: boolean }>,
  faces: ReadonlyMap<string, boolean>,
): Generator<CandidateToken> {
  for (const element of elements) {
    const styles = element.styles;
    // Text styles are only seen where the element shows text of its own. Older
    // captures have no ownText flag, so their text styles still count.
    const text = element.ownText !== false;
    const values: Array<[MeasuredToken['category'], string]> = [
      ['color', text ? (styles.color ?? '') : ''],
      ...borderColours(styles).map((value): [MeasuredToken['category'], string] => [
        'color',
        value,
      ]),
      ['color', styles['background-color'] ?? ''],
      ['font-family', text ? shownStack(styles['font-family'] ?? '', faces) : ''],
      ['font-size', text ? (styles['font-size'] ?? '') : ''],
      ['font-weight', text ? (styles['font-weight'] ?? '') : ''],
      ['spacing', styles.gap ?? ''],
      ['spacing', styles.padding ?? ''],
      ['spacing', styles.margin ?? ''],
      ['radius', styles['border-radius'] ?? ''],
      ['shadow', styles['box-shadow'] ?? ''],
    ];
    for (const [category, raw] of values) {
      const trimmed = raw.trim();
      // Long font stacks end in system fallbacks; keep the leading families instead of
      // dropping the whole stack (and with it the site's main font).
      const value =
        category === 'font-family' && trimmed.length > 160
          ? trimmed.slice(0, trimmed.lastIndexOf(',', 160))
          : trimmed;
      if (
        !value ||
        value === 'none' ||
        value === 'normal' ||
        value === '0px' ||
        value === 'rgba(0, 0, 0, 0)' ||
        value === 'transparent' ||
        value.length > 160 ||
        /url\s*\(/i.test(value)
      )
        continue;
      yield { category, value, selector: element.locator.slice(0, 200) };
    }
  }
}

function scopedTokenOrder(a: ScopedMeasuredToken, b: ScopedMeasuredToken): number {
  return (
    a.targetId.localeCompare(b.targetId) ||
    a.routeId.localeCompare(b.routeId) ||
    a.stateId.localeCompare(b.stateId) ||
    a.captureProfileHash.localeCompare(b.captureProfileHash) ||
    tokenOrder(a, b)
  );
}

function tokenOrder(a: MeasuredToken, b: MeasuredToken): number {
  return (
    a.category.localeCompare(b.category) ||
    b.occurrenceCount - a.occurrenceCount ||
    a.value.localeCompare(b.value)
  );
}

function title(value: string): string {
  return value.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function escapeMarkdown(value: string): string {
  return value.replace(/[\r\n`]/g, ' ').slice(0, 180);
}
