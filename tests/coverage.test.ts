import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { browserCapabilities } from '../src/server/browser.ts';
import { specCoverage, verificationCoverage } from '../src/server/coverage.ts';
import { publication } from '../src/server/delivery.ts';

test('traces the bundled build and distinguishes a missing plan from a gap', () => {
  const example = (skill: string, file: string) =>
    readFileSync(
      'plugins/sidecut-solo/skills/solo-' + skill + '/references/' + file + '-example.md',
      'utf8',
    );
  const spec = example('design-spec', 'spec');
  const report = specCoverage(spec, example('plan', 'plan'));
  expect(report.architecture).toBe(true);
  expect(report.requirements.length).toBeGreaterThanOrEqual(4);
  for (const row of report.requirements)
    expect(row).toMatchObject({
      planned: true,
      unplannedTests: [],
      missingAcceptance: false,
      missingDecisions: [],
    });
  const missing = specCoverage('#### R-3.1 · Retry D-7');
  expect(missing.requirements[0]).toMatchObject({
    planned: null,
    missingAcceptance: true,
    missingDecisions: ['D-7'],
  });
  expect(specCoverage(spec, 'R-42').unknownIds).toContain('R-42');
});
test('blocked, duplicate and missing checks never cover a target', () => {
  const targets = ['device', 'backend', 'journey', 'state'].map((kind, i) => ({
    name: kind,
    kind,
    checks: [String(i)],
  }));
  const result = verificationCoverage(
    [
      { id: '0', status: 'pass' },
      { id: '1', status: 'blocked' },
      { id: '2', status: 'pass' },
      { id: '2', status: 'pass' },
    ],
    targets,
  );
  expect(result.coverage.map((c) => c.covered)).toEqual([true, false, false, false]);
});
test('a different tag commit cannot confirm a release and a marketplace is independent', async () => {
  const sha = 'a'.repeat(40);
  const repo = 'demo/plugin';
  const market = { repository: 'demo/catalog', plugin: 'demo' };
  const content = Buffer.from(JSON.stringify({ demo: { repo, ref: 'v1', commit: sha } })).toString(
    'base64',
  );
  const read = async (path: string) =>
    path.includes('/contents/')
      ? { content }
      : path.includes('/commits/')
        ? { sha: 'b'.repeat(40) }
        : { published_at: 'today', draft: false, tag_name: 'v1' };
  expect(await publication(repo, sha, 'v1', market, read)).toEqual({
    release: 'different commit',
    marketplace: 'matched',
  });
  expect(await publication(repo, undefined, 'v1', market, read)).toEqual({
    release: 'unknown',
    marketplace: 'unknown',
  });
});
test('relative driver paths are ignored', () => {
  expect(browserCapabilities('.').drivers.every((d) => !d.available)).toBe(true);
});

test('architecture decisions linked in the body apply to the named requirement', () => {
  const report = specCoverage(
    '#### R-1.1: Recover\n## Architecture\nR-1.1 uses D-1.\n## Decisions\n- D-1: Retry once.',
  );
  expect(report.requirements[0]).toMatchObject({ decisionLinked: true, missingDecisions: [] });
});

test('custom tables and headings need manual outcome checks even with a matching plan', () => {
  for (const spec of ['| Target | Goal |\n| --- | --- |\n| X1 | Save |', '### X2 Restore']) {
    expect(specCoverage(spec, spec)).toMatchObject({
      recognized: false,
      requirements: [],
      manualMapping: {
        completion: 'unknown',
        fields: ['target', 'check', 'revision', 'observed outcome', 'delivery status'],
      },
    });
  }
  expect(specCoverage('#### R-1 Save', 'R-1')).toMatchObject({
    recognized: true,
    manualMapping: null,
    requirements: [{ id: 'R-1', planned: true }],
  });
});
