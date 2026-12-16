import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { PLUGIN } from './package-rules.ts';

for (const skill of ['solo-test-plugin', 'solo-test-product']) {
  test(skill + ' carries completed records beyond validation', () => {
    const text = readFileSync(join(PLUGIN, 'skills', skill, 'SKILL.md'), 'utf8');
    expect(text).toMatch(/## Done when[\s\S]+record-delivery\.md/);
  });
}

test('a local QA run grants no authority to publish evidence', () => {
  const guide = readFileSync(join(PLUGIN, 'references', 'record-delivery.md'), 'utf8');
  expect(guide).toMatch(/authorizes each step[\s\S]+solo-build/);
});
