import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  cachedLister,
  type HostList,
  models,
  parseAgyModels,
  parseCodexModels,
  stalePins,
  TIER_TABLE,
} from '../../src/helper/project/models.ts';
import { KEY_ARRIVALS, KEYS, load, TEMPLATE_VERSION } from '../../src/helper/settings/config.ts';
import { templatePath } from '../../src/helper/settings/settings-file.ts';
import { fakeCommand, pathWith, stubHome } from '../env.ts';
import { cli, commit, makeRepo, scratch } from './fixture.ts';

// Recorded host output: never the network.
const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'models');
const CODEX = readFileSync(join(FIXTURES, 'codex-debug-models.json'), 'utf8');
const AGY = readFileSync(join(FIXTURES, 'agy-models.txt'), 'utf8');
const lists: Record<string, HostList> = {
  codex: { models: parseCodexModels(CODEX) },
  agy: { models: parseAgyModels(AGY) },
};
const fixtureLister = (host: 'codex' | 'agy') => lists[host] as HostList;
const unreadable = () => ({ error: 'not installed' });

function write(root: string, files: Record<string, string>) {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
}

/** Puts fake `codex` and `agy` first on PATH, each printing its recorded list. */
function fakeHosts() {
  const bin = scratch();
  const hosts: [string, string][] = [
    ['codex', 'codex-debug-models.json'],
    ['agy', 'agy-models.txt'],
  ];
  for (const [name, file] of hosts)
    fakeCommand(bin, name, `#!/bin/sh\ncat ${JSON.stringify(join(FIXTURES, file))}\n`);
  vi.stubEnv('PATH', pathWith(bin));
}

function run(repo: string, ...args: string[]) {
  const result = cli(['--repo', repo, ...args]);
  if (result.code) throw new Error(result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

describe('reviewer models', () => {
  beforeEach(() => stubHome(scratch()));
  afterEach(() => vi.unstubAllEnvs());

  test('each tier resolves to the newest listed model of its family on every host', () => {
    const out = models({}, {}, fixtureLister) as Record<string, Record<string, unknown>>;
    expect(out.review).toEqual({
      tier: 'standard',
      claude: { model: 'sonnet', effort: 'medium', from: 'tier', check: 'alias' },
      codex: { model: 'gpt-6.2-sol', effort: 'medium', from: 'tier', check: 'listed' },
      agy: { model: 'gemini-4-neon-medium', effort: 'medium', from: 'tier', check: 'listed' },
    });
    expect(out.deep_review).toEqual({
      tier: 'deep',
      claude: { model: 'opus', effort: 'high', from: 'tier', check: 'alias' },
      codex: { model: 'gpt-6.2-astra', effort: 'high', from: 'tier', check: 'listed' },
      agy: { model: 'gemini-4-carbon-high', effort: 'high', from: 'tier', check: 'listed' },
    });
    const fast = models({}, { tier: 'fast' }, fixtureLister).fast as Record<string, unknown>;
    expect(fast.claude).toMatchObject({ model: 'haiku' });
    expect(fast.codex).toMatchObject({ model: 'gpt-6-luna', check: 'listed' });
    expect(fast.agy).toMatchObject({ model: 'gemini-4-hydrogen-medium', check: 'listed' });
  });

  test('settings choose the tiers and the effort; an effort a family lacks takes the nearest one', () => {
    const out = models(
      { review_tier: 'deep', review_effort: 'low', deep_review_tier: 'fast' },
      { host: 'agy' },
      fixtureLister,
    ) as Record<string, Record<string, unknown>>;
    expect(out.review?.agy).toMatchObject({ model: 'gemini-4-carbon-low', effort: 'low' });
    expect(out.review).not.toHaveProperty('codex');
    const lister = cachedLister(() => ({ models: [{ id: 'gemini-4-carbon-medium' }] }));
    const deep = models({}, { tier: 'deep', host: 'agy' }, lister).deep as Record<string, unknown>;
    expect(deep.agy).toMatchObject({
      model: 'gemini-4-carbon-medium',
      effort: 'medium',
      warning: "carbon doesn't offer high effort; using medium",
    });
  });

  test('an unreadable list falls back to the last known name, marked unverified', () => {
    const out = models({}, { tier: 'standard' }, unreadable).standard as Record<string, unknown>;
    expect(out.codex).toEqual({
      model: TIER_TABLE.standard.codex.known,
      effort: 'medium',
      from: 'last-known',
      check: 'unverified',
      warning:
        "couldn't read `codex debug models` (not installed); using the last known standard model, unverified",
    });
    expect(out.claude).toMatchObject({ check: 'alias' });
  });

  test('a listed pin wins; a stale pin is reported and the tier takes over', () => {
    const live = models(
      { codex_review_model: 'gpt-6.1-terra', agy_review_model: 'gemini-4-hydrogen-high' },
      {},
      fixtureLister,
    ).review as Record<string, unknown>;
    expect(live.codex).toEqual({
      model: 'gpt-6.1-terra',
      effort: 'medium',
      from: 'pin',
      check: 'listed',
    });
    expect(live.agy).toMatchObject({ model: 'gemini-4-hydrogen-high', effort: 'high' });

    const settings = { codex_review_model: 'gpt-5.3-codex', agy_review_model: 'flash' };
    const stale = models(settings, {}, fixtureLister).review as Record<string, unknown>;
    expect(stale.codex).toMatchObject({ model: 'gpt-6.2-sol', from: 'tier' });
    expect((stale.codex as { warning: string }).warning).toContain(
      'codex_review_model is stale: `codex debug models` no longer lists gpt-5.3-codex',
    );
    expect(stale.agy).toMatchObject({ model: 'gemini-4-neon-medium', from: 'tier' });
    expect(stalePins(settings, fixtureLister).map((pin) => [pin.key, pin.fix])).toEqual([
      [
        'codex_review_model',
        `drop the pin so the standard tier picks gpt-6.2-sol: solo config --answer 'codex_review_model=""' --write`,
      ],
      [
        'agy_review_model',
        `drop the pin so the standard tier picks gemini-4-neon-medium: solo config --answer 'agy_review_model=""' --write`,
      ],
    ]);
    // A pin that can't be checked is used, never called stale.
    expect(stalePins(settings, unreadable)).toEqual([]);
    expect(stalePins({ review_model: 'claude-sonnet-4-5' }, fixtureLister)).toEqual([]);
  });

  test("a stale pin's fix names the file that sets it, and hidden models are never picked", () => {
    const sources = {
      codex_review_model: '.solo/config.local.toml',
      agy_review_model: '~/.config/solo/preferences.toml',
    };
    const fixes = stalePins(
      { codex_review_model: 'gpt-4-old', agy_review_model: 'flash' },
      fixtureLister,
      sources,
    ).map((pin) => [pin.file, pin.fix.split(': ')[1]]);
    expect(fixes).toEqual([
      ['.solo/config.local.toml', 'remove codex_review_model from .solo/config.local.toml'],
      [
        '~/.config/solo/preferences.toml',
        `solo config --personal --answer 'agy_review_model=""' --write`,
      ],
    ]);
    // The fix names the model the tier picks at the team's review_effort.
    expect(
      stalePins({ agy_review_model: 'flash', review_effort: 'high' }, fixtureLister)[0]?.fix,
    ).toContain('picks gemini-4-neon-high');
    const hidden = cachedLister(() => ({
      models: parseCodexModels(
        JSON.stringify({
          models: [
            { slug: 'gpt-9-sol', visibility: 'hide' },
            { slug: 'gpt-6.2-sol', visibility: 'list' },
          ],
        }),
      ),
    }));
    const out = models({ codex_review_model: 'gpt-9-sol' }, { host: 'codex' }, hidden);
    expect(out.review?.codex).toMatchObject({ model: 'gpt-9-sol', from: 'pin' });
    expect(models({}, { host: 'codex' }, hidden).review?.codex).toMatchObject({
      model: 'gpt-6.2-sol',
    });
  });

  test('solo config reports a stale pin and solo models reads the hosts on PATH', () => {
    fakeHosts();
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml': `# solo-template-version: ${TEMPLATE_VERSION}\nagy_review_model = "flash"\n`,
    });
    const shown = run(repo, 'config');
    expect(shown.stale_settings).toEqual([
      expect.objectContaining({ key: 'agy_review_model', value: 'flash', host: 'agy' }),
    ]);
    const resolved = run(repo, 'models', '--host', 'agy');
    expect(resolved.review.agy).toMatchObject({ model: 'gemini-4-neon-medium', from: 'tier' });
    expect(resolved.deep_review.agy).toMatchObject({ model: 'gemini-4-carbon-high' });

    run(repo, 'config', '--answer', 'agy_review_model=""', '--write');
    expect(run(repo, 'config').stale_settings).toEqual([]);
    expect(load(repo).config).not.toHaveProperty('agy_review_model');
  });
});

describe('new settings', () => {
  beforeEach(() => stubHome(scratch()));
  afterEach(() => vi.unstubAllEnvs());

  test('every key records when it arrived, and the template names the newest version', () => {
    expect(Object.keys(KEY_ARRIVALS).sort()).toEqual(Object.keys(KEYS).sort());
    expect(readFileSync(templatePath(), 'utf8').split('\n')[0]).toBe(
      `# solo-template-version: ${TEMPLATE_VERSION}`,
    );
  });

  test('new_settings lists exactly the keys newer than the file, with defaults and choices', () => {
    const { repo } = makeRepo();
    write(repo, { '.solo/config.toml': 'merge = "when-green"\n' });
    const newer = Object.entries(KEY_ARRIVALS)
      .filter(([, { template }]) => template > 1)
      .map(([key]) => key);
    const listed = load(repo).new_settings ?? [];
    expect(listed.map((s) => s.key).sort()).toEqual(newer.sort());
    expect(listed.find((s) => s.key === 'review_tier')).toEqual({
      key: 'review_tier',
      file: '.solo/config.toml',
      since: '0.61.0',
      default: 'standard',
      choices: ['fast', 'standard', 'deep'],
    });
    expect(listed.find((s) => s.key === 'agy_review_model')?.default).toBe('');

    // A local override doesn't answer for the team file, which every clone shares.
    write(repo, { '.solo/config.local.toml': 'review_tier = "fast"\n' });
    expect(load(repo).new_settings?.map((s) => s.key)).toContain('review_tier');

    // A current file has none.
    write(repo, { '.solo/config.toml': `# solo-template-version: ${TEMPLATE_VERSION}\n` });
    expect(load(repo).new_settings).toBeUndefined();
  });

  test('answering keeps the version until every new key is answered, then raises it', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml': '# solo-template-version: 1\n# Ours.\nmerge = "when-green"\n',
    });
    commit(repo, 'settings.txt', 'x', 'settings');
    run(repo, 'config', '--answer', 'review_tier="fast"', '--write');
    let text = readFileSync(join(repo, '.solo/config.toml'), 'utf8');
    expect(text.split('\n')[0]).toBe('# solo-template-version: 1');
    expect(text).toMatch(/^review_tier = "fast" +# fast/m);
    expect(text).toContain('# Ours.\nmerge = "when-green"');
    expect(load(repo).new_settings?.map((s) => s.key)).toEqual([
      'deep_review_tier',
      'agy_review_model',
      'publication_effect',
      'specs_dir',
    ]);

    const shown = run(
      repo,
      'config',
      '--answer',
      'deep_review_tier="deep"',
      '--answer',
      'agy_review_model=""',
      '--answer',
      'publication_effect="unknown"',
      '--answer',
      'specs_dir=""',
    );
    expect(shown.written).toBe(false);
    expect(shown.diff).toContain(`+# solo-template-version: ${TEMPLATE_VERSION}`);
    run(
      repo,
      'config',
      '--answer',
      'deep_review_tier="deep"',
      '--answer',
      'agy_review_model=""',
      '--answer',
      'publication_effect="unknown"',
      '--answer',
      'specs_dir=""',
      '--write',
    );
    text = readFileSync(join(repo, '.solo/config.toml'), 'utf8');
    expect(text.split('\n')[0]).toBe(`# solo-template-version: ${TEMPLATE_VERSION}`);
    // Kept defaults raise the version line without being written.
    expect(text).not.toMatch(/^deep_review_tier =/m);
    expect(text).not.toMatch(/^agy_review_model =/m);
    expect(text).not.toMatch(/^publication_effect =/m);
    expect(text).not.toMatch(/^specs_dir =/m);
    const after = run(repo, 'config');
    expect(after.new_settings).toBeUndefined();
    expect(after.problems).toEqual([]);
    expect(after.config).toMatchObject({ review_tier: 'fast' });
  });

  test("a team's kept defaults leave the person's own tier in charge", () => {
    const { repo } = makeRepo();
    write(process.env.HOME as string, {
      '.config/solo/preferences.toml': `# solo-template-version: ${TEMPLATE_VERSION}\nreview_tier = "deep"\n`,
    });
    write(repo, { '.solo/config.toml': 'merge = "when-green"\n' });
    run(
      repo,
      'config',
      '--answer',
      'review_tier="standard"',
      '--answer',
      'deep_review_tier="deep"',
      '--answer',
      'agy_review_model=""',
      '--answer',
      'publication_effect="unknown"',
      '--answer',
      'specs_dir=""',
      '--write',
    );
    const after = load(repo);
    expect(after.new_settings).toBeUndefined();
    expect(after.config.review_tier).toBe('deep');
  });

  test("an answer changes a value and keeps the person's note on its line", () => {
    const { repo } = makeRepo();
    const home = process.env.HOME as string;
    write(repo, { '.solo/config.toml': 'review_tier = "fast"  # cheap, decided in #12\n' });
    write(home, { '.config/solo/preferences.toml': 'review_model = "opus"   # I like it\n' });
    run(repo, 'config', '--answer', 'review_tier="deep"', '--write');
    expect(readFileSync(join(repo, '.solo/config.toml'), 'utf8')).toContain(
      'review_tier = "deep"  # cheap, decided in #12',
    );
    run(repo, 'config', '--personal', '--answer', 'review_model="sonnet"', '--write');
    expect(readFileSync(join(home, '.config/solo/preferences.toml'), 'utf8')).toContain(
      'review_model = "sonnet"   # I like it',
    );
  });

  test('a personal file from a newer Solo is refused, never lowered', () => {
    const { repo } = makeRepo();
    write(process.env.HOME as string, {
      '.config/solo/preferences.toml': `# solo-template-version: ${TEMPLATE_VERSION + 1}\n`,
    });
    expect(() => run(repo, 'config', '--personal', '--answer', 'review_tier="fast"')).toThrow(
      /newer than this Solo/,
    );
  });

  test('an answer is checked like any setting', () => {
    const { repo } = makeRepo();
    write(repo, { '.solo/config.toml': 'merge = "when-green"\n' });
    expect(() => run(repo, 'config', '--answer', 'review_tier="huge"')).toThrow(
      /'review_tier' must be one of fast, standard, deep/,
    );
    expect(() => run(repo, 'config', '--answer', 'nonsense=1')).toThrow(/isn't a setting/);
  });

  test('personal preferences get the same version line and questions', () => {
    const { repo } = makeRepo();
    const home = process.env.HOME as string;
    write(home, { '.config/solo/preferences.toml': 'review = "light"\n' });
    write(repo, { '.solo/config.toml': `# solo-template-version: ${TEMPLATE_VERSION}\n` });
    const listed = load(repo).new_settings ?? [];
    expect(listed.every((s) => s.file === '~/.config/solo/preferences.toml')).toBe(true);
    expect(listed.map((s) => s.key).sort()).toEqual(
      ['agy_review_model', 'deep_review_tier', 'review_tier', 'specs_dir'].sort(),
    );
    run(
      repo,
      'config',
      '--personal',
      '--answer',
      'review_tier="fast"',
      '--answer',
      'deep_review_tier="deep"',
      '--answer',
      'agy_review_model=""',
      '--answer',
      'specs_dir=""',
      '--write',
    );
    const text = readFileSync(join(home, '.config/solo/preferences.toml'), 'utf8');
    expect(text.split('\n')[0]).toBe(`# solo-template-version: ${TEMPLATE_VERSION}`);
    expect(text).toContain('review = "light"');
    expect(load(repo).new_settings).toBeUndefined();
    expect(load(repo).config.review_tier).toBe('fast');
    expect(() => run(repo, 'config', '--personal', '--answer', 'merge="never"')).toThrow(
      /belongs in repository settings/,
    );
  });

  test('a review record names the model it ran on', () => {
    const { repo } = makeRepo();
    commit(repo, 'change.txt', 'x', 'change');
    const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
    const saved = run(
      repo,
      'review',
      '--reviewed-head',
      head,
      '--reviewer',
      'independent',
      '--level',
      'standard',
      '--review-notes',
      'read it',
      '--blocking-findings',
      '0',
      '--model',
      'codex gpt-6.2-sol medium',
    );
    expect(saved.review.model).toBe('codex gpt-6.2-sol medium');
  });
});
