import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { PLUGIN } from './package-rules.ts';

const skill = (name: string, file = 'SKILL.md') =>
  readFileSync(join(PLUGIN, 'skills', 'solo-' + name, file), 'utf8');

test('existing products still get research and comparable working examples', () => {
  expect(skill('build')).toMatch(/repeated feedback.*solo-decide/);
  expect(skill('decide')).toMatch(/repeated feedback.*research comparable controls/);
  const directions = skill('decide', 'references/directions.md');
  expect(directions).not.toContain('skip the outside research');
  expect(directions).toContain('same data');
  expect(skill('decide')).toContain('working example');
  expect(skill('research')).toContain('measured');
});

test('a domain decision is not a migration or approval to act', () => {
  expect(skill('shape-domain')).toContain('relationship before the name');
  expect(skill('design-spec')).toContain('stale approval');
  expect(skill('test-product')).toContain('genuinely repeated');
});
