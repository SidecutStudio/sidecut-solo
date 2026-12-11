import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parse } from 'smol-toml';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { KEYS, load, TEMPLATE_VERSION } from '../../src/helper/settings/config.ts';
import { renameInComment, templatePath } from '../../src/helper/settings/settings-file.ts';
import { stubHome } from '../env.ts';
import { cli, makeRepo, scratch } from './fixture.ts';

const FLEET = join(import.meta.dirname, '..', 'fixtures', 'settings');

function write(repo: string, files: Record<string, string>) {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, name)), { recursive: true });
    writeFileSync(join(repo, name), content);
  }
}

function config(repo: string, ...args: string[]) {
  const run = cli(['--repo', repo, 'config', ...args]);
  if (run.code) throw new Error(run.stderr || run.stdout);
  return JSON.parse(run.stdout);
}

const commented = (text: string) =>
  text
    .split('\n')
    .filter((line) => line.trim().startsWith('#'))
    .map((line) => line.trim());

describe('.solo/config.toml', () => {
  beforeEach(() => stubHome(scratch()));
  afterEach(() => vi.unstubAllEnvs());

  test('a fresh write has every key commented with its default, and ignores the local file', () => {
    const { repo } = makeRepo();
    const shown = config(repo, '--init');
    expect(shown.written).toBe(false);
    expect(existsSync(join(repo, '.solo/config.toml'))).toBe(false);
    expect(shown.diff).toContain('+++ .solo/config.toml');
    config(repo, '--init', '--write');
    const text = readFileSync(join(repo, '.solo/config.toml'), 'utf8');
    expect(text.split('\n')[0]).toBe(`# solo-template-version: ${TEMPLATE_VERSION}`);
    expect(parse(text)).toEqual({});
    for (const key of Object.keys(KEYS)) {
      expect(text).toMatch(new RegExp(`^# (${key} = |\\[${key}\\]$|\\[\\[${key}\\]\\]$)`, 'm'));
    }
    expect(text).toMatch(/^# merge = "ask" +# ask \| when-green \| never/m);
    expect(readFileSync(join(repo, '.gitignore'), 'utf8')).toContain('.solo/*.local.toml');
    expect(load(repo).files).toEqual(['.solo/config.toml']);
    expect(load(repo).setup_needed).toBe(false);
  });

  test('setup answers are uncommented in place', () => {
    const { repo } = makeRepo();
    config(
      repo,
      '--init',
      '--set',
      'merge="when-green"',
      '--set',
      'required_checks=["test"]',
      '--set',
      'checks.test="npm test"',
      '--write',
    );
    const text = readFileSync(join(repo, '.solo/config.toml'), 'utf8');
    expect(parse(text)).toEqual({
      merge: 'when-green',
      required_checks: ['test'],
      checks: { test: 'npm test' },
    });
    const lines = text.split('\n');
    expect(lines.indexOf('merge = "when-green"')).toBeGreaterThan(
      lines.indexOf('# --- Delivery ---'),
    );
    expect(lines.indexOf('merge = "when-green"')).toBeLessThan(lines.indexOf('# --- Checks ---'));
    expect(text).not.toContain('# merge = ');
    expect(() => config(repo, '--init')).toThrow(/already exists/);
  });

  test('a bad answer is refused', () => {
    const { repo } = makeRepo();
    expect(() => config(repo, '--init', '--set', 'merge=when-green')).toThrow(/isn't TOML.*key=""/);
    expect(() => config(repo, '--init', '--set', 'colour="red"')).toThrow(/unknown key/);
  });

  for (const file of readdirSync(FLEET).filter((name) => name.endsWith('.toml'))) {
    test(`migrating ${file} keeps every value and comment`, () => {
      const { repo } = makeRepo();
      const source = readFileSync(join(FLEET, file), 'utf8');
      write(repo, { 'solo-workflow.toml': source });
      execFileSync('git', ['-C', repo, 'add', 'solo-workflow.toml']);
      execFileSync('git', ['-C', repo, 'commit', '-qm', 'settings']);
      expect(load(repo).move_needed).toBe(true);
      // The settings the old file held, read as .solo/config.toml would read them.
      const { repo: moved } = makeRepo();
      write(moved, { '.solo/config.toml': source });
      const before = load(moved);
      const shown = config(repo, '--migrate');
      expect(shown.written).toBe(false);
      expect(existsSync(join(repo, 'solo-workflow.toml'))).toBe(true);
      config(repo, '--migrate', '--write');
      expect(existsSync(join(repo, 'solo-workflow.toml'))).toBe(false);
      const text = readFileSync(join(repo, '.solo/config.toml'), 'utf8');
      expect(parse(text)).toEqual(parse(source));
      const have = new Set(commented(text));
      for (const line of commented(renameInComment(source))) expect(have).toContain(line);
      // The moved file reads as the old one's values would have.
      const after = load(repo);
      expect(after.config).toEqual(before.config);
      expect(after.defaults).toEqual(before.defaults);
      expect(after.move_needed).toBeUndefined();
      // git mv, so history follows.
      const status = execFileSync('git', ['-C', repo, 'status', '--porcelain'], {
        encoding: 'utf8',
      });
      expect(status).toMatch(/^R[ M] solo-workflow\.toml -> \.solo\/config\.toml$/m);
      // A rebuilt file is already current.
      expect(config(repo, '--refresh').changes).toEqual([]);
    });
  }

  test('migrate moves the local file and rewrites the ignore rule and the instruction block', () => {
    const { repo } = makeRepo();
    write(repo, {
      'solo-workflow.toml': 'merge = "ask"\n',
      'solo-workflow.local.toml': '# Mine: see solo-workflow.toml.\nreview = "light"\n',
      '.gitignore': 'node_modules\nsolo-workflow.local.toml\n',
      'AGENTS.md':
        'Intro names solo-workflow.toml.\n\n<!-- solo-workflow:start -->\n## Sidecut Solo\n\nFollow `solo-workflow.toml`. Use the relevant Solo skill, or `solo` to route the request.\n<!-- solo-workflow:end -->\n',
    });
    config(repo, '--migrate', '--write');
    expect(existsSync(join(repo, 'solo-workflow.local.toml'))).toBe(false);
    expect(readFileSync(join(repo, '.solo/config.local.toml'), 'utf8')).toBe(
      '# Mine: see .solo/config.toml.\nreview = "light"\n',
    );
    expect(readFileSync(join(repo, '.gitignore'), 'utf8')).toBe(
      'node_modules\nsolo-workflow.local.toml\n.solo/*.local.toml\n',
    );
    const agents = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
    expect(agents).toContain('Intro names solo-workflow.toml.');
    expect(agents).toContain('Follow `.solo/config.toml`.');
    expect(load(repo).config).toEqual({ merge: 'ask', review: 'light' });
  });

  test("a key this Solo doesn't read is kept as written and reported", () => {
    const { repo } = makeRepo();
    write(repo, {
      'solo-workflow.toml': '# kept\nmerge = "ask"\n# about the old key\nold_key = 1\n',
    });
    const shown = config(repo, '--migrate', '--write');
    expect(shown.unread).toEqual(['old_key']);
    expect(shown.notes.join(' ')).toContain('old_key');
    const text = readFileSync(join(repo, '.solo/config.toml'), 'utf8');
    expect(parse(text)).toEqual({ merge: 'ask', old_key: 1 });
    expect(text).toContain('# kept');
    expect(text).toContain('# about the old key');
    expect(text).toMatch(/doesn't read the keys below/);
  });

  test('known tables and packs given inline become their blocks, comments kept', () => {
    const { repo } = makeRepo();
    write(repo, {
      'solo-workflow.toml': [
        'merge = "ask"',
        'checks = { test = "npm test" } # the one check',
        'integrations = { ci = "Buildkite" }',
        'packs = [{ source = "docs/context-packs", pack = "api" }]',
        '',
      ].join('\n'),
    });
    const shown = config(repo, '--migrate', '--write');
    expect(shown.unread).toEqual([]);
    const text = readFileSync(join(repo, '.solo/config.toml'), 'utf8');
    expect(parse(text)).toEqual({
      merge: 'ask',
      checks: { test: 'npm test' },
      integrations: { ci: 'Buildkite' },
      packs: [{ source: 'docs/context-packs', pack: 'api' }],
    });
    expect(text).toMatch(/^\[checks\]$/m);
    expect(text).toMatch(/^\[\[packs\]\]$/m);
    expect(text).toContain('# the one check');
  });

  test('refresh keeps a commented key line someone wrote, in place of the template line', () => {
    const { repo } = makeRepo();
    config(repo, '--init', '--write');
    const path = join(repo, '.solo/config.toml');
    const mine = '# merge_method = "rebase"   # switch to rebase once the release bot handles it';
    const own = '# ci = "Buildkite"   # once the runners move';
    const text = readFileSync(path, 'utf8')
      .replace(/^# merge_method = .*$/m, mine)
      .replace(/^# ci = .*$/m, own);
    writeFileSync(path, text);
    const shown = config(repo, '--refresh', '--write');
    expect(shown.changes).toEqual([]);
    const after = readFileSync(path, 'utf8');
    expect(after).toContain(mine);
    expect(after).toContain(own);
    expect(after).not.toMatch(/^# merge_method = "squash"/m);
    expect(after).not.toMatch(/^# ci = "Your CI/m);
  });

  test('migrate then refresh changes nothing, with keys Solo does not read', () => {
    const { repo } = makeRepo();
    write(repo, {
      'solo-workflow.toml': 'merge = "ask"\nmystery = 42\n\n[extra]\nx = 1\n',
    });
    config(repo, '--migrate', '--write');
    const path = join(repo, '.solo/config.toml');
    const before = readFileSync(path, 'utf8');
    const shown = config(repo, '--refresh', '--write');
    expect(shown.changes).toEqual([]);
    const after = readFileSync(path, 'utf8');
    expect(after).toBe(before);
    expect(after.match(/doesn't read the keys below/g)?.length).toBe(2);
  });

  test('a note above a commented key stays with that key on refresh', () => {
    const { repo } = makeRepo();
    config(repo, '--init', '--set', 'merge="never"', '--write');
    const path = join(repo, '.solo/config.toml');
    const note = '# Our trunk is develop, but leave unset';
    const mine = '# base_branch = "develop"';
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replace(/^# base_branch = .*$/m, `${note}\n${mine}`),
    );
    config(repo, '--refresh', '--write');
    const lines = readFileSync(path, 'utf8').split('\n');
    expect(lines[lines.indexOf(mine) - 1]).toBe(note);
  });

  test('--init takes no packs, and migrate never overwrites a local file', () => {
    const { repo } = makeRepo();
    const run = cli(['--repo', repo, 'config', '--init', '--set', 'packs=[]']);
    expect(run.code).not.toBe(0);
    expect(run.stderr + run.stdout).toMatch(/takes no packs/);
    write(repo, {
      'solo-workflow.toml': 'merge = "ask"\n',
      'solo-workflow.local.toml': 'review = "deep"\n',
      '.solo/config.local.toml': 'review = "light"\n',
    });
    expect(() => config(repo, '--migrate')).toThrow(/already exists beside/);
  });

  test("a lone local override never hides the team's solo-workflow.toml", () => {
    const { repo } = makeRepo();
    write(repo, {
      'solo-workflow.toml': 'merge = "never"\nrequired_checks = ["ci"]\n',
      '.solo/config.local.toml': '# my overrides\nreview = "deep"\n',
    });
    const result = load(repo);
    expect(result.move_needed).toBe(true);
    expect(result.config).toEqual({ review: 'deep' });
    expect(result.files).toEqual(['.solo/config.local.toml']);
    expect(result.stale_files).toEqual(['solo-workflow.toml']);
  });

  test('both layouts present: .solo/ wins and the old files are reported stale', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml': 'merge = "never"\n',
      'solo-workflow.toml': 'merge = "when-green"\n',
    });
    const result = load(repo);
    expect(result.config.merge).toBe('never');
    expect(result.files).toEqual(['.solo/config.toml']);
    expect(result.stale_files).toEqual(['solo-workflow.toml']);
    expect(result.move_needed).toBeUndefined();
    expect(result.hint).toContain('no longer read');
    expect(() => config(repo, '--migrate')).toThrow(/already exists/);
  });

  test('refresh rebuilds a file with no template version, keeping values and comments', () => {
    const { repo } = makeRepo();
    const source =
      '# Our merge rule.\nmerge = "when-green"  # agreed\n\n[checks]\ntest = "npm test"\n';
    write(repo, { '.solo/config.toml': source });
    const shown = config(repo, '--refresh');
    expect(shown.changes.map((c: { path: string }) => c.path)).toContain('.solo/config.toml');
    // The dry run writes nothing and says the write waits for the user's yes to this diff.
    expect(shown.written).toBe(false);
    expect(readFileSync(join(repo, '.solo/config.toml'), 'utf8')).toBe(source);
    expect(shown.next).toMatch(/stop: rerun with --write only after their yes/);
    expect(shown.next).toMatch(/refresh the settings isn't that yes/);
    expect(config(repo, '--refresh', '--write').next).toBeUndefined();
    // An answer dry run needs no second yes: the user's reply to the question was it.
    const answered = config(repo, '--answer', 'review_effort="high"');
    expect(answered.written).toBe(false);
    expect(answered.next).toMatch(/their reply to the setting's question is the yes/);
    const text = readFileSync(join(repo, '.solo/config.toml'), 'utf8');
    // No version line counts as 1, and a rebuild leaves it there until the new keys are answered.
    expect(text.split('\n')[0]).toBe('# solo-template-version: 1');
    expect(parse(text)).toEqual(parse(source));
    expect(text).toContain('# Our merge rule.\nmerge = "when-green"  # agreed');
    expect(config(repo, '--refresh').notes.join(' ')).toContain('is current');
  });

  test('refresh keeps [[packs]] entries and their comments, and a rebuilt file is current', () => {
    const { repo } = makeRepo();
    const source = [
      'merge = "when-green"',
      '',
      '[checks]',
      'test = "npm test"',
      '',
      '# Our own rules.',
      '[[packs]]',
      'source = "docs/context-packs"',
      'pack = ["api", "ui"]',
      '',
      '# The team pack, pinned.',
      '[[packs]]',
      'source = "ssh://git@example.com/your-org/house-rules.git"',
      'ref = "v1.2.0"  # bump on purpose',
      'path = "packs"',
      '',
    ].join('\n');
    write(repo, { '.solo/config.toml': source });
    config(repo, '--refresh', '--write');
    const text = readFileSync(join(repo, '.solo/config.toml'), 'utf8');
    expect(parse(text)).toEqual(parse(source));
    for (const line of [
      '# Our own rules.',
      '# The team pack, pinned.',
      'ref = "v1.2.0"  # bump on purpose',
    ])
      expect(text).toContain(line);
    expect(text).not.toContain('# source = "docs/context-packs"');
    expect(config(repo, '--refresh').changes).toEqual([]);
  });

  test('a template version newer than the helper is refused', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml': `# solo-template-version: ${TEMPLATE_VERSION + 1}\nmerge = "ask"\n`,
    });
    expect(() => config(repo, '--refresh')).toThrow(/newer than this Solo/);
  });

  test('the template keeps required_checks on one line for the house-style checker', () => {
    const template = readFileSync(templatePath(), 'utf8');
    expect(template).toMatch(/^# required_checks = \[\]/m);
    const { repo } = makeRepo();
    config(repo, '--init', '--set', 'required_checks=["gate", "check"]', '--write');
    const text = readFileSync(join(repo, '.solo/config.toml'), 'utf8');
    // The checker's own reading: the first uncommented required_checks line.
    const body = /^required_checks\s*=\s*\[([^\]]*)\]/m.exec(
      text
        .split('\n')
        .map((line) => line.replace(/\s#.*$/, ''))
        .join('\n'),
    )?.[1];
    expect([...(body ?? '').matchAll(/"([^"]*)"/g)].map((m) => m[1])).toEqual(['gate', 'check']);
  });

  test('--write and --set need a mode', () => {
    const { repo } = makeRepo();
    expect(() => config(repo, '--write')).toThrow(/go with --init/);
    expect(() => config(repo, '--migrate', '--set', 'merge="ask"')).toThrow(
      /--set goes with --init/,
    );
    expect(() => config(repo, '--migrate', '--refresh')).toThrow(/pick one/);
  });
});
