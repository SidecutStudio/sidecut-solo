import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { PLUGIN } from './package-rules.ts';

// What one run of a skill can read: its SKILL.md and every plugin-level guide in references/ it names. Past 4,000
// words, detail the skill needs only sometimes belongs in a reference it opens when that case comes up.
const LIMIT = 4000;

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Words per skill: its SKILL.md plus each `references/<guide>.md` it names, counted once. */
function loadedWords(plugin: string, read = (p: string) => readFileSync(p, 'utf8')) {
  const out = new Map<string, number>();
  for (const skill of readdirSync(join(plugin, 'skills')).sort()) {
    const text = read(join(plugin, 'skills', skill, 'SKILL.md'));
    // A plugin-level guide is named in backticks from the plugin root; a skill's own references/
    // file is a relative link and isn't counted here.
    const guides = new Set(
      [...text.matchAll(/`(references\/[\w-]+\.md)`/g)]
        .map((m) => m[1] as string)
        .filter((g) => existsSync(join(plugin, g))),
    );
    let total = words(text);
    for (const g of guides) total += words(read(join(plugin, g)));
    out.set(skill, total);
  }
  return out;
}

test(`no skill loads more than ${LIMIT} words`, () => {
  const over = [...loadedWords(PLUGIN)]
    .filter(([, n]) => n > LIMIT)
    .map(([skill, n]) => `${skill}: ${n} words`);
  expect(over).toEqual([]);
});

test('a guide padded past the limit fails the check, so the check counts the guides', () => {
  const [skill, guide] = (() => {
    for (const s of readdirSync(join(PLUGIN, 'skills')).sort()) {
      const g = readFileSync(join(PLUGIN, 'skills', s, 'SKILL.md'), 'utf8').match(
        /`(references\/[\w-]+\.md)`/,
      )?.[1];
      if (g) return [s, g];
    }
    return ['', ''];
  })();
  expect(guide).not.toBe('');
  const padded = loadedWords(PLUGIN, (p) =>
    p.replaceAll('\\', '/').endsWith(guide)
      ? `${readFileSync(p, 'utf8')} ${'word '.repeat(LIMIT)}`
      : readFileSync(p, 'utf8'),
  );
  expect(padded.get(skill)).toBeGreaterThan(LIMIT);
});
