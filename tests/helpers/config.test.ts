import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { git } from '../../src/helper/git/git.ts';
import { explainSettings } from '../../src/helper/project/explain.ts';
import { load } from '../../src/helper/settings/config.ts';
import { stubHome } from '../env.ts';
import { cli, makeRepo, scratch } from './fixture.ts';

function write(repo: string, files: Record<string, string>) {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, name)), { recursive: true });
    writeFileSync(join(repo, name), content);
  }
}

describe('settings', () => {
  beforeEach(() => stubHome(scratch()));
  afterEach(() => vi.unstubAllEnvs());

  test('a fresh repository offers setup and has neutral defaults', () => {
    const { repo } = makeRepo();
    const result = load(repo);
    expect(result.files).toEqual([]);
    expect(result.config).toEqual({});
    expect(result.problems).toEqual([]);
    expect(result.defaults).toEqual({
      merge: 'ask',
      merge_method: 'squash',
      publication_effect: 'unknown',
      worktrees: 'when-overlapping',
      review: 'auto',
      review_tier: 'standard',
      deep_review_tier: 'deep',
      review_effort: 'medium',
      deep_review_rounds: 3,
      detail: 'short',
      commit_style: 'match',
    });
    expect(result.setup_needed).toBe(true);
    expect(result.user_preferences).toBeUndefined();
    expect(result.hint).toContain('solo-setup');
  });

  test('the next run honours a saved choice to keep defaults', () => {
    const { repo } = makeRepo();
    write(repo, { '.solo/config.local.toml': '# Keep Solo defaults for this repository.\n' });
    const result = load(repo);
    expect(result.setup_needed).toBe(false);
    expect(result.files).toEqual(['.solo/config.local.toml']);
    expect(result.defaults.merge).toBe('ask');
    expect(result.config).toEqual({});
  });

  test('a folder outside Git does not offer project setup', () => {
    expect(load(scratch()).setup_needed).toBe(false);
  });

  test('personal preferences apply without a project file, and project values take precedence', () => {
    const { repo } = makeRepo();
    const preferences = join(process.env.HOME as string, '.config', 'solo');
    mkdirSync(preferences, { recursive: true });
    write(preferences, {
      'preferences.toml':
        'review = "light"\nworktrees = "never"\nvoice_guide = "/example/voice.md"\n',
    });
    const fresh = load(repo);
    expect(fresh.setup_needed).toBe(false);
    expect(fresh.files).toEqual([]);
    expect(fresh.user_preferences).toBe(join(preferences, 'preferences.toml'));
    expect(fresh.config).toEqual({
      review: 'light',
      worktrees: 'never',
      voice_guide: '/example/voice.md',
    });

    write(repo, {
      '.solo/config.toml':
        'review = "deep"\n[integrations]\nci = "Hosted CI"\nissue_tracker = "Team Tracker"\n',
      '.solo/config.local.toml': 'voice_guide = ""\n[integrations]\nissue_tracker = "off"\n',
    });
    expect(load(repo).config).toEqual({
      review: 'deep',
      worktrees: 'never',
      voice_guide: '',
      integrations: { ci: 'Hosted CI', issue_tracker: 'off' },
    });
  });

  test('user preferences cannot change merge policy or enable integrations across projects', () => {
    const { repo } = makeRepo();
    const preferences = join(process.env.HOME as string, '.config', 'solo');
    mkdirSync(preferences, { recursive: true });
    write(preferences, {
      'preferences.toml': 'merge = "when-green"\n[integrations]\nci = "Hosted CI"\n',
    });
    const result = load(repo);
    expect(result.config).toEqual({});
    expect(result.defaults.merge).toBe('ask');
    expect(result.problems).toHaveLength(2);
  });

  test('defaults list only keys the files leave unset; invalid values fall back', () => {
    const { repo } = makeRepo();
    write(repo, { '.solo/config.toml': 'merge = "never"\nmerge_method = "Rebase"\n' });
    const result = load(repo);
    expect(result.config).toEqual({ merge: 'never' });
    expect(result.defaults).toEqual({
      merge_method: 'squash',
      publication_effect: 'unknown',
      worktrees: 'when-overlapping',
      review: 'auto',
      review_tier: 'standard',
      deep_review_tier: 'deep',
      review_effort: 'medium',
      deep_review_rounds: 3,
      detail: 'short',
      commit_style: 'match',
    });
  });

  test('an old solo-workflow.toml is reported, never read', () => {
    const { repo, tmp } = makeRepo();
    write(repo, {
      'solo-workflow.toml': 'merge = "never"\nrequired_checks = ["ci"]\n',
      'solo-workflow.local.toml': 'review = "deep"\n',
    });
    const run = cli(['--repo', repo, 'config']);
    expect(run.code).toBe(0);
    const result = JSON.parse(run.stdout);
    expect(result.files).toEqual([]);
    expect(result.config).toEqual({});
    expect(result.move_needed).toBe(true);
    expect(result.stale_files).toEqual(['solo-workflow.toml', 'solo-workflow.local.toml']);
    expect(result.setup_needed).toBe(false);
    expect(result.problems).toEqual([
      'solo-workflow.toml and solo-workflow.local.toml: no longer read; settings now live in .solo/config.toml (move them with `solo config --migrate`)',
    ]);
    expect(result.hint).toMatch(
      /^Found solo-workflow\.toml and solo-workflow\.local\.toml, which Solo no longer reads/,
    );
    expect(result.hint).toContain('settings now live in .solo/config.toml');
    expect(result.hint).toContain('solo config --migrate');
    // Its merge = "never" isn't read, so merge refuses until the settings move.
    writeFileSync(join(tmp, 'review.json'), '{}');
    const blocked = cli([
      '--repo',
      repo,
      'merge',
      '1',
      '--authorized',
      '--review',
      join(tmp, 'review.json'),
    ]);
    expect(blocked.code).toBe(2);
    expect(blocked.stderr).toContain('no longer read; settings now live in .solo/config.toml');
    // brief would otherwise tell a sub-agent "merge policy: ask" over the unread merge = "never".
    const brief = cli(['--repo', repo, 'brief']);
    expect(brief.code).toBe(2);
    expect(brief.stdout).not.toContain('merge policy');
    expect(brief.stderr).toContain('no longer read; settings now live in .solo/config.toml');
  });

  test("a lone local override doesn't hide the old solo-workflow.toml", () => {
    const { repo } = makeRepo();
    write(repo, {
      'solo-workflow.toml': 'merge = "never"\n',
      '.solo/config.local.toml': 'review = "deep"\n',
    });
    const result = load(repo);
    expect(result.files).toEqual(['.solo/config.local.toml']);
    expect(result.config).toEqual({ review: 'deep' });
    expect(result.move_needed).toBe(true);
    expect(result.problems[0]).toContain('solo-workflow.toml: no longer read');
  });

  test('a repo that pins Agentskills below 2.28.0 is told to move the pin first', () => {
    const { repo } = makeRepo();
    write(repo, {
      'solo-workflow.toml': 'merge = "ask"\n',
      'package.json': JSON.stringify({
        devDependencies: { 'sidecut-agentskills': 'github:x/y#v2.27.0' },
      }),
    });
    const result = load(repo);
    expect(result.move_needed).toBe(true);
    expect(result.hint).toContain('move that pin to 2.28.0 or later');
  });

  test('config reads plans_dir from the repo, local and personal files', () => {
    const { repo } = makeRepo();
    write(repo, { '.solo/config.toml': 'plans_dir = "docs/plans"\n' });
    const shared = JSON.parse(cli(['--repo', repo, 'config']).stdout);
    expect(shared.config.plans_dir).toBe('docs/plans');
    expect(shared.problems).toEqual([]);
    // A folder outside the repo, for plans across several repos, comes from a local or personal file.
    write(repo, { '.solo/config.local.toml': 'plans_dir = "~/work/plans"\n' });
    expect(load(repo).config.plans_dir).toBe('~/work/plans');
    const preferences = join(process.env.HOME as string, '.config', 'solo');
    write(preferences, { 'preferences.toml': 'plans_dir = "/shared/plans"\n' });
    write(repo, { '.solo/config.local.toml': '' });
    const personal = load(scratch());
    expect(personal.config.plans_dir).toBe('/shared/plans');
    expect(personal.problems).toEqual([]);
    // The team's file names a folder in the repo; one outside it is refused there.
    write(repo, { '.solo/config.toml': 'plans_dir = "~/work/plans"\n' });
    const refused = load(repo);
    expect(refused.problems.join(' ')).toContain(
      "a 'plans_dir' outside the repo belongs in a local or personal file",
    );
    expect(refused.config.plans_dir).toBe('/shared/plans');
    for (const outside of [
      '../elsewhere',
      'docs/../../x',
      '/shared/plans',
      'C:\\plans',
      'C:/plans',
      '\\\\server\\plans',
      '..\\up',
    ]) {
      write(repo, { '.solo/config.toml': `plans_dir = ${JSON.stringify(outside)}\n` });
      expect(load(repo).problems.join(' '), outside).toContain(
        "a 'plans_dir' outside the repo belongs in a local or personal file",
      );
    }
    write(repo, { '.solo/config.toml': 'plans_dir = "docs/../plans"\n' });
    expect(load(repo).problems).toEqual([]);
    write(repo, { '.solo/config.toml': 'plans_dir = 3\n' });
    expect(load(repo).problems.join(' ')).toContain("'plans_dir' must be a string");
  });

  test('detail and commit_style take their choices and default to short and match', () => {
    const { repo } = makeRepo();
    const unset = load(repo);
    expect(unset.defaults.detail).toBe('short');
    expect(unset.defaults.commit_style).toBe('match');
    write(repo, { '.solo/config.toml': 'detail = "full"\ncommit_style = "conventional"\n' });
    expect(load(repo).config).toMatchObject({ detail: 'full', commit_style: 'conventional' });
    write(repo, { '.solo/config.toml': 'detail = "long"\ncommit_style = "angular"\n' });
    const bad = load(repo).problems.join(' ');
    expect(bad).toContain("'detail' must be one of short, full");
    expect(bad).toContain("'commit_style' must be one of match, conventional");
  });

  test('an empty plans_dir is unset and never hides a lower layer', () => {
    const { repo } = makeRepo();
    write(repo, { '.solo/config.toml': 'plans_dir = ""\n' });
    const empty = load(repo);
    expect(empty.problems).toEqual([]);
    expect(empty.config.plans_dir).toBeUndefined();
    const preferences = join(process.env.HOME as string, '.config', 'solo');
    write(preferences, { 'preferences.toml': 'plans_dir = "/shared/plans"\n' });
    write(repo, { '.solo/config.local.toml': 'plans_dir = " "\n' });
    expect(load(repo).config.plans_dir).toBe('/shared/plans');
  });

  test('config reads specs_dir from the repo, local and personal files and drops empty values', () => {
    const { repo } = makeRepo();
    write(repo, { '.solo/config.toml': 'specs_dir = "docs/specs"\n' });
    const shared = JSON.parse(cli(['--repo', repo, 'config']).stdout);
    expect(shared.config.specs_dir).toBe('docs/specs');
    expect(shared.problems).toEqual([]);
    write(repo, { '.solo/config.local.toml': 'specs_dir = "~/work/specs"\n' });
    expect(load(repo).config.specs_dir).toBe('~/work/specs');
    const preferences = join(process.env.HOME as string, '.config', 'solo');
    write(preferences, { 'preferences.toml': 'specs_dir = "/shared/specs"\n' });
    write(repo, { '.solo/config.local.toml': 'specs_dir = " "\n' });
    expect(load(repo).config.specs_dir).toBe('docs/specs');
    write(repo, { '.solo/config.toml': 'specs_dir = "~/work/specs"\n' });
    const refused = load(repo);
    expect(refused.problems.join(' ')).toContain(
      "a 'specs_dir' outside the repo belongs in a local or personal file",
    );
    expect(refused.config.specs_dir).toBe('/shared/specs');
    write(repo, { '.solo/config.toml': 'specs_dir = ""\n' });
    expect(load(repo).config.specs_dir).toBe('/shared/specs');
    write(preferences, { 'preferences.toml': '' });
    const empty = load(repo);
    expect(empty.problems).toEqual([]);
    expect(empty.config.specs_dir).toBeUndefined();
    write(repo, { '.solo/config.toml': 'specs_dir = 3\n' });
    expect(load(repo).problems.join(' ')).toContain("'specs_dir' must be a string");
  });

  test('review takes auto, deep or light', () => {
    const { repo } = makeRepo();
    write(repo, { '.solo/config.toml': 'review = "always"\nreview_model = "haiku"\n' });
    const result = load(repo);
    expect(result.config).toEqual({ review_model: 'haiku' });
    expect(result.problems.join(' ')).toContain("'review' must be one of auto, deep, light");
  });

  test('review settings cover both hosts and effort takes low, medium or high', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml': 'codex_review_model = "gpt-6-luna"\nreview_effort = "low"\n',
    });
    const ok = load(repo);
    expect(ok.problems).toEqual([]);
    expect(ok.config).toEqual({ codex_review_model: 'gpt-6-luna', review_effort: 'low' });
    expect(ok.defaults.review_tier).toBe('standard');
    expect(ok.defaults).not.toHaveProperty('review_model');
    expect(ok.defaults).not.toHaveProperty('codex_review_model');

    write(repo, { '.solo/config.toml': 'review_effort = "max"\n' });
    const bad = load(repo);
    expect(bad.config).toEqual({});
    expect(bad.defaults.review_effort).toBe('medium');
    expect(bad.problems.join(' ')).toContain("'review_effort' must be one of low, medium, high");
  });

  test('the local file wins and tables merge', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml':
        'base_branch = "main"\nmerge = "ask"\n[checks]\ntest = "npm test"\nlint = "biome check ."\n',
      '.solo/config.local.toml': 'merge = "when-green"\n[checks]\ntest = "npm test -- --bail=1"\n',
    });
    const result = load(repo);
    expect(result.files).toEqual(['.solo/config.toml', '.solo/config.local.toml']);
    expect(result.config.merge).toBe('when-green');
    expect(result.config.checks).toEqual({ test: 'npm test -- --bail=1', lint: 'biome check .' });
  });

  test('reads from the repo root in a subdirectory', () => {
    const { repo } = makeRepo();
    write(repo, { '.solo/config.toml': 'base_branch = "trunk"\n' });
    mkdirSync(join(repo, 'src'));
    expect(load(join(repo, 'src')).config).toEqual({ base_branch: 'trunk' });
  });

  test('bad values are reported and dropped', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml':
        'merge = "yolo"\ncolour = "red"\nrequired_checks = "ci"\nworktrees = "never"\nwhen = 1979-05-27\n[checks]\ntest = 1\n',
    });
    const result = load(repo);
    expect(result.config).toEqual({ worktrees: 'never' });
    expect(result.problems).toHaveLength(5);
  });

  for (const content of ['merge = \n', 'merge = [']) {
    test(`unreadable file is a problem, not a crash: ${JSON.stringify(content)}`, () => {
      const { repo } = makeRepo();
      write(repo, { '.solo/config.toml': content });
      const result = load(repo);
      expect(result.files).toEqual([]);
      expect(result.setup_needed).toBe(false);
      expect(result.problems.length).toBeGreaterThan(0);
    });
  }

  test('the local file overrides the committed one', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml': 'merge = "when-green"',
      '.solo/config.local.toml': 'merge = "never"',
    });
    const result = load(repo);
    expect(result.config.merge).toBe('never');
    expect(result.files).toEqual(['.solo/config.toml', '.solo/config.local.toml']);
    expect(result.problems).toEqual([]);
  });

  test('retired settings file names are ignored', () => {
    const { repo } = makeRepo();
    write(repo, {
      'sidecut-workflows.toml': 'merge = "never"',
      'ship-properly.local.toml': 'merge = "never"',
    });
    const result = load(repo);
    expect(result.files).toEqual([]);
    expect(result.config.merge).toBeUndefined();
  });

  test('a directory named like the settings file is an error', () => {
    const { repo } = makeRepo();
    mkdirSync(join(repo, '.solo/config.toml'), { recursive: true });
    expect(load(repo).problems.length).toBeGreaterThan(0);
  });

  test('broken settings block merge but not other commands', () => {
    const { repo, tmp } = makeRepo();
    write(repo, { '.solo/config.toml': 'merge = "Never"\n' });
    writeFileSync(join(tmp, 'review.json'), '{}');
    const blocked = cli([
      '--repo',
      repo,
      'merge',
      '1',
      '--authorized',
      '--review',
      join(tmp, 'review.json'),
    ]);
    expect(blocked.code).toBe(2);
    expect(blocked.stderr).toContain('fix Sidecut Solo settings first');
    expect(cli(['--repo', repo, 'inventory']).code).toBe(0);
  });

  for (const name of ['.solo/config.toml', '.solo/config.local.toml']) {
    test(`config command and merge = "never" veto from ${name}`, () => {
      const { repo, tmp } = makeRepo();
      write(repo, { [name]: 'merge = "never"\n' });
      expect(JSON.parse(cli(['--repo', repo, 'config']).stdout).config).toEqual({ merge: 'never' });
      writeFileSync(join(tmp, 'review.json'), '{}');
      const blocked = cli([
        '--repo',
        repo,
        'merge',
        '1',
        '--authorized',
        '--review',
        join(tmp, 'review.json'),
      ]);
      expect(blocked.code).toBe(2);
      expect(blocked.stderr).toContain('merge = "never"');
    });
  }

  test('linked checkouts inherit only reviewer choices, then apply their own overrides', () => {
    const { repo, tmp } = makeRepo();
    const linked = join(tmp, 'linked');
    git(repo, ['worktree', 'add', '--detach', linked]);
    write(repo, {
      '.solo/config.local.toml':
        'deep_review_tier = "standard"\nreview_effort = "low"\ndeep_review_rounds = 9\n',
    });
    write(linked, { '.solo/config.toml': 'deep_review_tier = "deep"\n' });
    expect(load(linked).config).toMatchObject({
      deep_review_tier: 'standard',
      review_effort: 'low',
    });
    expect(load(linked).config.deep_review_rounds).toBeUndefined();
    write(linked, { '.solo/config.local.toml': 'deep_review_tier = "deep"\n' });
    expect(load(linked).config.deep_review_tier).toBe('deep');
    expect(load(linked).sources?.review_effort).toContain('main worktree');
    const rows = explainSettings(load(linked)).settings;
    expect(rows.find((row) => row.key === 'review_effort')).toMatchObject({
      source: 'local',
      file: 'main worktree .solo/config.local.toml',
    });
    expect(rows.find((row) => row.key === 'deep_review_tier')?.overrides).toContainEqual({
      source: 'local',
      file: 'main worktree .solo/config.local.toml',
      value: 'standard',
    });
  });
});
