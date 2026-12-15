import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { PLUGIN } from './package-rules.ts';

// Keep the descriptions within the total context budget: 3,645 characters through 0.47.x, raised in
// 0.48.0 for solo-shape-domain's description and the request words three others gained, and in 0.67.0
// for solo-design-spec and solo-delegate. Raise it only for a new skill.
const BUDGET = 4700;

test('all skill descriptions together stay within the budget', async () => {
  let total = 0;
  for (const skill of await readdir(join(PLUGIN, 'skills'))) {
    const text = await readFile(join(PLUGIN, 'skills', skill, 'SKILL.md'), 'utf8');
    const block =
      text.match(/^description: >-\n((?: {2}.*\n)+)/m)?.[1] ??
      text.match(/^description: *['"]?(.+?)['"]?$/m)?.[1] ??
      '';
    expect(block).not.toBe('');
    total += block.replace(/\s+/g, ' ').trim().length;
  }
  expect(total).toBeGreaterThan(0);
  expect(total).toBeLessThanOrEqual(BUDGET);
});
