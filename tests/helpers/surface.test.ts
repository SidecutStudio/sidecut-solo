// Visual changes must reach Design review: the helper that spots them, and the skills that act on it.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { git } from '../../src/helper/git/git.ts';
import { classify } from '../../src/helper/review/surface.ts';
import { cli, commit, makeRepo } from './fixture.ts';

type Case = {
  id: string;
  files: string[];
  expected: { design_review: string; includes?: string[]; excludes?: string[] };
};
const SCENARIOS = join(import.meta.dirname, '..', 'fixtures', 'design-review-scenarios.json');
const { cases } = JSON.parse(readFileSync(SCENARIOS, 'utf8')) as { cases: Case[] };
const PLUGIN = join(import.meta.dirname, '..', '..', 'plugins', 'sidecut-solo');
const read = (path: string) => readFileSync(join(PLUGIN, path), 'utf8');

describe('user-facing changes', () => {
  for (const c of cases) {
    test(`${c.id}: design review ${c.expected.design_review}`, () => {
      const result = classify(c.files);
      expect(result.design_review as string).toBe(c.expected.design_review);
      const paths = result.user_facing.map((f) => f.path);
      for (const path of c.expected.includes ?? []) expect(paths).toContain(path);
      for (const path of c.expected.excludes ?? []) expect(paths).not.toContain(path);
    });
  }

  test('the helper reads a committed range and the working tree', () => {
    const { repo } = makeRepo();
    const base = git(repo, ['rev-parse', 'HEAD']);
    git(repo, ['checkout', '-b', 'redesign']);
    commit(repo, 'server.ts', 'export {};\n', 'backend only');
    const backend = JSON.parse(
      cli(['--repo', repo, 'user-facing', '--base', base, '--head', 'HEAD']).stdout,
    );
    expect(backend.design_review).toBe('not needed');
    mkdirSync(join(repo, 'src'));
    commit(repo, 'src/hero.tsx', 'export const Hero = () => null;\n', 'new hero');
    const range = JSON.parse(
      cli(['--repo', repo, 'user-facing', '--base', base, '--head', 'HEAD']).stdout,
    );
    expect(range.design_review).toBe('needed');
    expect(range.user_facing).toEqual([{ path: 'src/hero.tsx', reason: 'markup or components' }]);
    writeFileSync(join(repo, 'site.css'), 'body {}\n');
    const tree = JSON.parse(cli(['--repo', repo, 'user-facing', '--base', base]).stdout);
    expect(tree.head).toBe('working tree');
    expect(tree.user_facing.map((f: { path: string }) => f.path)).toEqual([
      'site.css',
      'src/hero.tsx',
    ]);
  });
});

test("without --base it starts from the remote's base branch, not a stale local one", () => {
  const { repo } = makeRepo();
  mkdirSync(join(repo, '.solo'));
  writeFileSync(join(repo, '.solo', 'config.toml'), 'base_branch = "main"\n');
  const stale = git(repo, ['rev-parse', 'HEAD']);
  // Another pull request merged on the remote; this checkout's main never caught up.
  commit(repo, 'merged.tsx', 'export const Old = () => null;\n', 'merged elsewhere');
  git(repo, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  git(repo, ['checkout', '-q', '-b', 'feature']);
  git(repo, ['branch', '-f', 'main', stale]);
  commit(repo, 'feature.tsx', 'export const New = () => null;\n', 'this change');
  const out = JSON.parse(cli(['--repo', repo, 'user-facing', '--head', 'HEAD']).stdout);
  expect(out.user_facing.map((f: { path: string }) => f.path)).toEqual(['feature.tsx']);
  expect(out.changed).toBe(1);
});

test('from a subfolder, and with a component moved out of the UI', () => {
  const { repo } = makeRepo();
  const base = git(repo, ['rev-parse', 'HEAD']);
  mkdirSync(join(repo, 'src', 'components'), { recursive: true });
  mkdirSync(join(repo, 'lib'));
  commit(repo, 'src/components/My Button.tsx', 'export {};\n', 'button');
  const moved = git(repo, ['rev-parse', 'HEAD']);
  git(repo, ['mv', 'src/components/My Button.tsx', 'lib/button.ts']);
  git(repo, ['commit', '-m', 'move']);
  const rename = JSON.parse(
    cli(['--repo', repo, 'user-facing', '--base', moved, '--head', 'HEAD']).stdout,
  );
  expect(rename.user_facing.map((f: { path: string }) => f.path)).toEqual([
    'src/components/My Button.tsx',
  ]);
  writeFileSync(join(repo, 'src', 'new file.css'), 'a {}\n');
  const sub = JSON.parse(cli(['user-facing', '--base', base], join(repo, 'lib')).stdout);
  expect(sub.user_facing.map((f: { path: string }) => f.path)).toEqual(['src/new file.css']);
});

test('the deep-review workflow flags the same files as the helper', async () => {
  const source = readFileSync(join(PLUGIN, 'scripts', 'workflows', 'review-change.js'), 'utf8');
  const block = source.slice(
    source.indexOf('const NOT_SEEN_FILES'),
    source.indexOf('const seen ='),
  );
  const seen = new Function(`${block}; return f => !NOT_SEEN_FILES.some(re => re.test(f)) &&
    SEEN_FILES.some(([, res]) => res.some(re => re.test(f)))`)() as (f: string) => boolean;
  for (const c of cases)
    for (const path of c.files)
      expect([path, seen(path)]).toEqual([path, classify([path]).design_review === 'needed']);
});

describe('a visual change invoked through review gets the design pass', () => {
  test('design review is its own skill, and the method lives only there', () => {
    expect(read('skills/solo-review-screens/SKILL.md')).toContain('name: solo-review-screens');
    expect(existsSync(join(PLUGIN, 'skills/solo-review-code/references/design.md'))).toBe(false);
  });

  test('review checks for files people see and runs both reviews, or says design was skipped', () => {
    const review = read('skills/solo-review-code/SKILL.md');
    expect(review).toContain('solo user-facing');
    expect(review).toContain('solo-review-screens');
    expect(review).toMatch(
      /Design not reviewed|design (?:was |is )?(?:not reviewed|unavailable)|unavailable.*design/i,
    );
    expect(review).toContain('## Done when');
    expect(review).toMatch(/design.*(?:coverage|review)|(?:coverage|review).*design/i);
  });

  test("the router, build, finish and the reviewer's prompt all send visual changes there", () => {
    for (const path of [
      'skills/solo/SKILL.md',
      'skills/solo-build/SKILL.md',
      'skills/solo-ship/SKILL.md',
    ])
      expect(read(path)).toContain('solo-review-screens');
    const reviewer = read('skills/solo-review-code/references/reviewer-agent.md');
    expect(reviewer).toContain(
      'rendered design only for visible changes with an outstanding visual check',
    );
    expect(reviewer).toContain('Omit unrelated checks');
    expect(reviewer).toContain('reviewed head or fingerprint');
  });
});

test('a changed exclude on a secret scan step raises the suggested review to deep', () => {
  const { repo } = makeRepo();
  mkdirSync(join(repo, '.github', 'actions', 'check'), { recursive: true });
  const step = (exclude: string) =>
    [
      'runs:',
      '  using: composite',
      '  steps:',
      '    - name: Scan for secrets',
      '      shell: bash',
      `      run: trufflehog git file://. --fail --exclude-paths ${exclude}`,
      '',
    ].join('\n');
  commit(repo, '.github/actions/check/action.yml', step('.github/scan-skip.txt'), 'scan');
  const base = git(repo, ['rev-parse', 'HEAD']);
  const review = (args: string[]) =>
    JSON.parse(cli(['--repo', repo, 'user-facing', '--base', base, ...args]).stdout).review;
  writeFileSync(join(repo, '.github', 'actions', 'check', 'action.yml'), step('skip.txt'));
  expect(review([])).toMatchObject({ level: 'deep', reasons: ['what a secret scan skips'] });
  git(repo, ['commit', '-qam', 'narrow the exclude']);
  expect(review(['--head', 'HEAD'])).toMatchObject({
    level: 'deep',
    reasons: ['what a secret scan skips'],
  });
  writeFileSync(join(repo, '.github', 'trufflehog-exclude.txt'), '^fixtures/\n');
  expect(review([]).reasons).toEqual(['what a secret scan skips']);
});

test("a pack ref bump in Solo's settings isn't a guard change; a required check is", () => {
  const { repo } = makeRepo();
  mkdirSync(join(repo, '.solo'));
  const config = (ref: string, checks: string) =>
    [
      'base_branch = "main"',
      `required_checks = [${checks}]`,
      '',
      '[[packs]]',
      'source = "https://example.com/acme/rules.git"',
      `ref = "${ref}"`,
      'path = "packs"',
      '',
    ].join('\n');
  commit(repo, '.solo/config.toml', config('v0.30.5', '"check"'), 'settings');
  const base = git(repo, ['rev-parse', 'HEAD']);
  const review = () =>
    JSON.parse(cli(['--repo', repo, 'user-facing', '--base', base, '--head', 'HEAD']).stdout)
      .review;
  commit(repo, '.solo/config.toml', config('v0.30.6', '"check"'), 'move the pack');
  expect(review()).toMatchObject({
    level: 'light',
    reasons: ['a small change (2 lines in 1 file)'],
  });
  commit(repo, '.solo/config.toml', config('v0.30.6', ''), 'drop the check');
  expect(review()).toMatchObject({ level: 'deep', reasons: ['delivery and its guards'] });
});

test('a multi-line string that swallows guard keys is deep, in a commit and in the working tree', () => {
  const { repo } = makeRepo();
  mkdirSync(join(repo, '.solo'));
  commit(
    repo,
    '.solo/config.toml',
    'voice_guide = "VOICE.md"\nmerge = "never"\nreview = "deep"\n',
    'settings',
  );
  const base = git(repo, ['rev-parse', 'HEAD']);
  const review = (head?: string) =>
    JSON.parse(
      cli(['--repo', repo, 'user-facing', '--base', base, ...(head ? ['--head', head] : [])])
        .stdout,
    ).review;
  writeFileSync(
    join(repo, '.solo', 'config.toml'),
    "voice_guide = '''\nmerge = \"never\"\nreview = \"deep\"\n# '''\n",
  );
  expect(review()).toMatchObject({ level: 'deep', reasons: ['delivery and its guards'] });
  git(repo, ['commit', '-qam', 'hide the guards']);
  expect(review('HEAD')).toMatchObject({ level: 'deep', reasons: ['delivery and its guards'] });
});

test('a small binary change is never a small change', () => {
  const { repo } = makeRepo();
  const base = git(repo, ['rev-parse', 'HEAD']);
  writeFileSync(join(repo, 'data.bin'), Buffer.from([0, 1, 2, 0, 255]));
  git(repo, ['add', 'data.bin']);
  git(repo, ['commit', '-qm', 'data']);
  const out = JSON.parse(
    cli(['--repo', repo, 'user-facing', '--base', base, '--head', 'HEAD']).stdout,
  ).review;
  expect(out.level).toBe('standard');
});
