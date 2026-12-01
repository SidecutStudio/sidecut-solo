import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { PLUGIN } from './package-rules.ts';

// A free, offline stand-in for "does the right skill fire?". Each skill is a TF-IDF vector over its
// name and description, each request in tests/fixtures/routing.json is scored against every skill by
// cosine similarity, and the right skill has to rank first. A model reads more than words, so this
// can't prove routing works; it catches a description that stops saying what its skill is for.
const ACCURACY = 0.9;
const STOP = new Set(
  'a an and are as at be by can do does for from get i in into is it its me my of on or our so the this that to up use used uses we what when where which why with without not user users here there now'.split(
    ' ',
  ),
);

type Case = { request: string; skill: string };
type NearMiss = { request: string; not: string };
type Fixture = {
  skills: Record<string, { requests: string[]; near_misses: NearMiss[] }>;
};

function stem(word: string): string {
  return word
    .replace(/'s$/, '')
    .replace(/(?<=..)(ies)$/, 'y')
    .replace(/(?<=...)(ing|ed|es|s)$/, '')
    .replace(/(?<=...)e$/, '');
}

function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z']*/g) ?? []).filter((w) => !STOP.has(w)).map(stem);
}

async function skillTexts(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const skill of await readdir(join(PLUGIN, 'skills'))) {
    const text = await readFile(join(PLUGIN, 'skills', skill, 'SKILL.md'), 'utf8');
    const description = text.match(/^description: *"(.+)"$/m)?.[1] ?? '';
    // Only the description's own sentences: its "Not for ... (use x)" clause names other skills.
    const own = description.replace(/Not for [^.]*\./g, '');
    out.set(skill, `${skill.replace(/^solo-?/, '').replace(/-/g, ' ')} ${own}`);
  }
  return out;
}

/** Ranks skills for each request; returns the top skill name per request. */
function rank(texts: Map<string, string>, requests: string[]): string[] {
  const tokens = new Map([...texts].map(([k, v]) => [k, words(v)]));
  const df = new Map<string, number>();
  for (const list of tokens.values())
    for (const w of new Set(list)) df.set(w, (df.get(w) ?? 0) + 1);
  const n = tokens.size;
  const idf = (w: string) => Math.log((1 + n) / (1 + (df.get(w) ?? 0))) + 1;
  const vector = (list: string[]) => {
    const v = new Map<string, number>();
    for (const w of list) if (df.has(w)) v.set(w, (v.get(w) ?? 0) + 1);
    for (const [w, tf] of v) v.set(w, tf * idf(w));
    return v;
  };
  const norm = (v: Map<string, number>) =>
    Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0)) || 1;
  const skills = [...tokens].map(([k, list]) => [k, vector(list)] as const);
  return requests.map((request) => {
    const q = vector(words(request));
    let best = '';
    let top = -1;
    for (const [name, v] of skills) {
      let dot = 0;
      for (const [w, x] of q) dot += x * (v.get(w) ?? 0);
      const score = dot / (norm(q) * norm(v));
      if (score > top) [best, top] = [name, score];
    }
    return best;
  });
}

async function fixture() {
  const data = JSON.parse(
    await readFile(join(import.meta.dirname, 'fixtures/routing.json'), 'utf8'),
  ) as Fixture;
  const cases: Case[] = Object.entries(data.skills).flatMap(([skill, s]) =>
    s.requests.map((request) => ({ request, skill })),
  );
  const nearMisses = Object.values(data.skills).flatMap((s) => s.near_misses);
  return { data, cases, nearMisses };
}

function accuracy(texts: Map<string, string>, cases: Case[]) {
  const got = rank(
    texts,
    cases.map((c) => c.request),
  );
  const wrong = cases
    .map((c, i) => ({ ...c, got: got[i] }))
    .filter((c) => c.got !== c.skill)
    .map((c) => `${c.skill} <- "${c.request}" (ranked ${c.got} first)`);
  return { rate: 1 - wrong.length / cases.length, wrong };
}

test('every skill has 3 requests and 1 or 2 near misses', async () => {
  const { data } = await fixture();
  const skills = (await readdir(join(PLUGIN, 'skills'))).sort();
  expect(Object.keys(data.skills).sort()).toEqual(skills);
  for (const [skill, s] of Object.entries(data.skills)) {
    expect(s.requests.length, skill).toBe(3);
    expect(s.near_misses.length, skill).toBeGreaterThanOrEqual(1);
    expect(s.near_misses.length, skill).toBeLessThanOrEqual(2);
    for (const miss of s.near_misses) expect(skills, skill).toContain(miss.not);
  }
});

test(`the right skill ranks first for at least ${ACCURACY * 100}% of requests`, async () => {
  const { cases } = await fixture();
  const { rate, wrong } = accuracy(await skillTexts(), cases);
  expect(rate, wrong.join('\n')).toBeGreaterThanOrEqual(ACCURACY);
});

test('no near miss ranks the skill it must not reach first', async () => {
  const { nearMisses } = await fixture();
  const got = rank(
    await skillTexts(),
    nearMisses.map((m) => m.request),
  );
  const hit = nearMisses
    .filter((m, i) => got[i] === m.not)
    .map((m) => `"${m.request}" ranked ${m.not} first`);
  expect(hit).toEqual([]);
});

test('swapping two descriptions fails the check, so it measures the descriptions', async () => {
  const { cases } = await fixture();
  const texts = await skillTexts();
  const build = texts.get('solo-build') ?? '';
  const debug = texts.get('solo-debug') ?? '';
  const swapped = new Map(texts).set('solo-build', debug).set('solo-debug', build);
  expect(accuracy(swapped, cases).rate).toBeLessThan(ACCURACY);
});
