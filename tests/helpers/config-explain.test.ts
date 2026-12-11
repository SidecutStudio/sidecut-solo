import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { KEYS } from '../../src/helper/settings/config.ts';
import { meanings } from '../../src/helper/settings/explain.ts';
import { templatePath } from '../../src/helper/settings/settings-file.ts';
import { stubHome } from '../env.ts';
import { cli, makeRepo, scratch } from './fixture.ts';

function write(root: string, files: Record<string, string>) {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
}

type Row = {
  key: string;
  value?: unknown;
  source: string;
  file?: string;
  default?: unknown;
  meaning: string;
  overrides?: { source: string; file: string; value: unknown }[];
};

function explain(repo: string): Record<string, Row> {
  const run = cli(['--repo', repo, 'config', '--explain']);
  if (run.code) throw new Error(run.stderr || run.stdout);
  const rows = JSON.parse(run.stdout).settings as Row[];
  return Object.fromEntries(rows.map((row) => [row.key, row]));
}

describe('solo config --explain', () => {
  let home: string;
  beforeEach(() => {
    home = scratch();
    stubHome(home);
  });
  afterEach(() => vi.unstubAllEnvs());

  test('names every setting with its value, source, default and meaning', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml': 'merge = "when-green"\n[checks]\ntest = "npm test"\n',
      '.solo/config.local.toml': 'worktrees = "always"\n',
    });
    write(home, { '.config/solo/preferences.toml': 'detail = "full"\n' });
    const rows = explain(repo);
    expect(Object.keys(rows).sort()).toEqual(Object.keys(KEYS).sort());
    expect(rows.merge).toMatchObject({
      value: 'when-green',
      source: 'repo',
      file: '.solo/config.toml',
      default: 'ask',
    });
    expect(rows.merge?.meaning).toContain('whether Solo may merge a ready PR');
    expect(rows.worktrees).toMatchObject({ value: 'always', source: 'local' });
    expect(rows.detail).toMatchObject({ value: 'full', source: 'personal', default: 'short' });
    expect(rows.review_effort).toMatchObject({ value: 'medium', source: 'default' });
    expect(rows.checks).toMatchObject({ value: { test: 'npm test' }, source: 'repo' });
    expect(rows.checks?.meaning).toBe('Checks to run (name = command)');
    // No default and nothing set: base_branch is read from the repo.
    expect(rows.base_branch).toMatchObject({ source: 'unset' });
    expect(rows.base_branch?.value).toBeUndefined();
  });

  test('shows a personal value a repo value hides', () => {
    const { repo } = makeRepo();
    write(repo, { '.solo/config.toml': 'review_tier = "fast"\n' });
    write(home, { '.config/solo/preferences.toml': 'review_tier = "standard"\n' });
    expect(explain(repo).review_tier).toMatchObject({
      value: 'fast',
      source: 'repo',
      overrides: [
        { source: 'personal', file: '~/.config/solo/preferences.toml', value: 'standard' },
      ],
    });
  });

  test('an invalid higher value is not listed as hiding the one in use', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml': 'merge = "when-green"\n',
      '.solo/config.local.toml': 'merge = "sometimes"\n',
    });
    const row = explain(repo).merge;
    expect(row).toMatchObject({ value: 'when-green', source: 'repo' });
    expect(row?.overrides).toBeUndefined();
  });

  test('a lower value Solo rejected is not listed as hidden', () => {
    const { repo } = makeRepo();
    write(repo, { '.solo/config.toml': 'merge = "ask"\ndetail = "full"\n' });
    // A personal file can't set merge, and "bogus" isn't a detail level: neither was ever in use.
    write(home, { '.config/solo/preferences.toml': 'merge = "never"\ndetail = "bogus"\n' });
    const rows = explain(repo);
    expect(rows.merge).toMatchObject({ value: 'ask', source: 'repo' });
    expect(rows.merge?.overrides).toBeUndefined();
    expect(rows.detail).toMatchObject({ value: 'full', source: 'repo' });
    expect(rows.detail?.overrides).toBeUndefined();
  });

  test('a pack declared in the personal file names that file', () => {
    const { repo } = makeRepo();
    write(home, {
      '.config/solo/preferences.toml': '[[packs]]\nsource = "~/rules"\n',
    });
    expect(explain(repo).packs).toMatchObject({
      source: 'personal',
      file: '~/.config/solo/preferences.toml',
    });
  });

  test('every key has a meaning in the settings template', () => {
    const found = meanings(readFileSync(templatePath(), 'utf8'));
    for (const key of Object.keys(KEYS)) expect(found[key], key).toBeTruthy();
  });

  test('refuses to combine with a change', () => {
    const { repo } = makeRepo();
    const run = cli(['--repo', repo, 'config', '--explain', '--refresh']);
    expect(run.code).not.toBe(0);
    expect(run.stderr).toContain('--explain goes alone');
  });
});
