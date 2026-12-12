import { type ChildProcess, execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lutimesSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { frontmatter, githubHttps, packsCommand } from '../../src/helper/settings/packs.ts';
import { fakeCommand, pathWith, stubHome } from '../env.ts';
import { cli, makeRepo, scratch } from './fixture.ts';

function write(root: string, files: Record<string, string>) {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
}

function git(cwd: string, ...args: string[]) {
  return execFileSync(
    'git',
    ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args],
    {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        // Git variables from a hook would point these commands at the hook's own repo.
        ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
        GIT_AUTHOR_NAME: 'Fixture',
        GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
        GIT_COMMITTER_NAME: 'Fixture',
        GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
      },
    },
  ).trim();
}

const RULE = (title: string, when: string[], tags: string[] = []) =>
  `---\ntitle: ${title}\napplies_when:\n${when.map((w) => `  - ${w}`).join('\n')}\n${tags.length ? `tags: [${tags.join(', ')}]\n` : ''}---\n# ${title}\n\nBody.\n`;

/** A bare repo holding packs/house/ with one rule, tagged v1.0.0; returns its path. */
function houseRepo(tmp: string, title = 'Code lives in its feature folder'): string {
  const work = join(tmp, 'house-work');
  mkdirSync(work, { recursive: true });
  git(work, 'init', '-q', '-b', 'main');
  write(work, {
    'packs/house/README.md': '# House\n',
    'packs/house/feature-folders.md': RULE(title, ['adding a helper or a module'], ['utils']),
  });
  git(work, 'add', '-A');
  git(work, 'commit', '-q', '-m', 'House rules');
  git(work, 'tag', 'v1.0.0');
  const bare = join(tmp, 'house.git');
  git(tmp, 'clone', '-q', '--bare', work, bare);
  return bare;
}

function packs(repo: string, ...args: string[]) {
  const run = cli(['--repo', repo, 'packs', ...args]);
  return { code: run.code, out: JSON.parse(run.stdout || '{}'), stderr: run.stderr };
}

describe('packs', () => {
  beforeEach(() => stubHome(scratch()));
  afterEach(() => vi.unstubAllEnvs());

  test('frontmatter reads key values, inline lists and dash lists', () => {
    expect(
      frontmatter('---\ntitle: "A rule"\napplies_when:\n  - one\n  - two\ntags: [a, b]\n---\nbody'),
    ).toEqual({
      title: 'A rule',
      applies_when: ['one', 'two'],
      tags: ['a', 'b'],
    });
    expect(frontmatter('# No frontmatter')).toBeUndefined();
  });

  test('a repo still on solo-workflow.toml is an error, not an empty list', () => {
    const { repo } = makeRepo();
    write(repo, {
      'solo-workflow.toml': '[[packs]]\nsource = "packs"\n',
      'packs/house/README.md': '# House\n',
    });
    const { code, out } = packs(repo);
    expect(code).toBe(1);
    expect(out.errors.join(' ')).toContain('solo-workflow.toml: no longer read');
  });

  test('with no [[packs]], docs/context-packs/ reads as before, old-layout rules included', () => {
    const { repo } = makeRepo();
    write(repo, {
      'docs/context-packs/README.md': '# Packs\n',
      'docs/context-packs/api/README.md':
        '# API\n\n| Rule | Applies when |\n| --- | --- |\n| [Owner](owner-check.md) | A new route |\n',
      'docs/context-packs/api/owner-check.md':
        '# Check the owner on every route\n\n## When it applies\n\nAdding a route.\n\n## What to do\n\nCheck.\n',
      'docs/context-packs/api/dates.md': RULE('Dates at the edge', ['comparing dates'], ['dates']),
    });
    const { code, out } = packs(repo);
    expect(code).toBe(0);
    expect(out.declared).toBe(false);
    expect(out.packs.map((p: { id: string }) => p.id)).toEqual(['api']);
    const rules = out.packs[0].rules;
    expect(rules.map((r: { path: string }) => r.path)).toEqual([
      'docs/context-packs/api/dates.md',
      'docs/context-packs/api/owner-check.md',
    ]);
    expect(rules[1]).toMatchObject({
      title: 'Check the owner on every route',
      applies_when: ['Adding a route.'],
      frontmatter: false,
    });
    expect(out.warnings).toEqual([]);
  });

  test('a rule with frontmatter but no applies_when is skipped with one warning naming it', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml': '[[packs]]\nsource = "rules"\n',
      'rules/one.md': '---\ntitle: Only a title\n---\nBody\n',
      'rules/two.md': RULE('Two', ['always']),
    });
    const { code, out } = packs(repo);
    expect(code).toBe(0);
    expect(out.packs[0].rules.map((r: { title: string }) => r.title)).toEqual(['Two']);
    expect(out.warnings).toEqual([expect.stringMatching(/^rules\/one\.md: no applies_when/)]);
  });

  test('a git source resolves its tag, reads from the cache, and refetches when the cache is gone', () => {
    const { repo, tmp } = makeRepo();
    const bare = houseRepo(tmp);
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${bare}'\nref = "v1.0.0"\npath = "packs"\npack = "house"\n`,
    });
    const first = packs(repo);
    expect(first.code).toBe(0);
    expect(first.out.packs[0]).toMatchObject({ id: 'house', ref: 'v1.0.0' });
    expect(first.out.packs[0].commit).toMatch(/^[0-9a-f]{40}$/);
    expect(first.out.packs[0].rules[0].path).toBe(`${bare}@v1.0.0/packs/house/feature-folders.md`);
    const cache = join(repo, '.git', 'solo-packs');
    expect(readdirSync(cache)).toHaveLength(1);
    // Offline once fetched: the source can go away and the pinned tree still reads.
    rmSync(bare, { recursive: true, force: true });
    expect(packs(repo).out.packs[0].rules).toHaveLength(1);
    // A missing cache with a missing source is one warning, and the run goes on.
    rmSync(cache, { recursive: true, force: true });
    const gone = packs(repo);
    expect(gone.code).toBe(0);
    expect(gone.out.packs).toEqual([]);
    expect(gone.out.warnings).toEqual([expect.stringContaining("can't fetch it")]);
  });

  test('a tag that moved upstream is reported, and the pinned commit is still read', () => {
    const { repo, tmp } = makeRepo();
    const bare = houseRepo(tmp);
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${bare}'\nref = "v1.0.0"\npath = "packs"\n`,
    });
    const pinned = packs(repo).out.packs[0].commit;
    const work = join(tmp, 'house-work');
    write(work, { 'packs/house/feature-folders.md': RULE('Moved', ['anything']) });
    git(work, 'commit', '-q', '-am', 'Change the rule');
    git(work, 'tag', '-f', 'v1.0.0');
    git(work, 'push', '-q', '--force', bare, 'refs/tags/v1.0.0');
    const again = packs(repo);
    expect(again.out.packs[0].commit).toBe(pinned);
    expect(again.out.packs[0].rules[0].title).toBe('Code lives in its feature folder');
    expect(again.out.warnings).toEqual([
      expect.stringMatching(/tag v1\.0\.0 now points at [0-9a-f]{12} upstream/),
    ]);
  });

  test('bad entries are errors naming the entry, and the good ones still load', () => {
    const { repo, tmp } = makeRepo();
    const bare = houseRepo(tmp);
    write(repo, {
      '.solo/config.toml': [
        '[[packs]]\nsource = "rules"\nref = "v1"\n',
        `[[packs]]\nsource = '${bare}'\n`,
        `[[packs]]\nsource = '${bare}'\nref = "main"\npath = "packs"\n`,
        '[[packs]]\nsource = "good"\n',
      ].join('\n'),
      'good/rule.md': RULE('Good', ['always']),
    });
    const { code, out } = packs(repo);
    expect(code).toBe(1);
    expect(out.errors).toEqual([
      expect.stringContaining(".solo/config.toml: packs[0] 'ref' is only for a git source"),
      expect.stringContaining(".solo/config.toml: packs[1] a git source needs a 'ref'"),
      expect.stringMatching(/packs\[2\]: ref 'main' is neither a tag nor a full commit sha/),
    ]);
    expect(out.packs.map((p: { id: string }) => p.id)).toEqual(['good']);
  });

  test('a duplicate id is an error naming both entries; the local file adds packs and never removes', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml': '[[packs]]\nsource = "team/rules"\n',
      '.solo/config.local.toml':
        '[[packs]]\nsource = "mine/rules"\n\n[[packs]]\nsource = "extra"\n',
      'team/rules/a.md': RULE('A', ['always']),
      'mine/rules/b.md': RULE('B', ['always']),
      'extra/c.md': RULE('C', ['always']),
    });
    const { code, out } = packs(repo);
    expect(code).toBe(1);
    expect(out.errors).toEqual([
      "pack 'rules' is declared twice: .solo/config.toml packs[0] and .solo/config.local.toml packs[0]; give one another id or drop it",
    ]);
    expect(
      out.packs.map((p: { id: string; declared_in: string }) => `${p.id} ${p.declared_in}`),
    ).toEqual(['rules .solo/config.toml packs[0]', 'extra .solo/config.local.toml packs[1]']);
  });

  test('a rule naming paths matches only a change to them; other words need half to match', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml': '[[packs]]\nsource = "docs/context-packs"\n',
      'docs/context-packs/api/hooks.md': RULE(
        'Hooks never block',
        [
          'Editing plugins/demo/hooks/*.mjs or plugins/demo/hooks/lib/',
          'Changing hooks/hooks.json',
        ],
        ['hooks', 'helper'],
      ),
      'docs/context-packs/api/readme.md': RULE('README claims', ['README.md', 'usage.md']),
      'docs/context-packs/api/keys.md': RULE('Settings keys', [
        'Adding or renaming a key in KEYS in src/config.ts',
      ]),
    });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'Packs');
    // Words from the paths a rule names, and its tags, no longer match a change that mentions them.
    write(repo, { 'src/helper/run.ts': '// a hook helper for the plugin session, see usage\n' });
    expect(packsCommand(repo, undefined, 'HEAD').matches).toEqual([]);
    const titles = (files: string[]) => packsCommand(repo, files).matches?.map((m) => m.title);
    expect(titles(['plugins/demo/hooks/stop.mjs'])).toEqual(['Hooks never block']);
    expect(titles(['plugins/demo/hooks/lib/state.mjs'])).toEqual(['Hooks never block']);
    expect(titles(['plugins/demo/hooks/hooks.json'])).toEqual(['Hooks never block']);
    expect(titles(['docs/usage.md', 'src/config.ts'])).toEqual(['Settings keys', 'README claims']);
    expect(packsCommand(repo, ['src/config.ts']).matches?.[0]?.why).toEqual(['src/config.ts']);
  });

  test('multi-dot names, ** globs and backslashes match; prose with a slash or a dot stays words', () => {
    const { repo } = makeRepo();
    write(repo, {
      'docs/context-packs/api/settings.md': RULE('Settings files', [
        'Editing config.template.toml or config.local.toml',
      ]),
      'docs/context-packs/api/deep.md': RULE('Deep glob', ['Any src/**/*.ts file']),
      'docs/context-packs/api/prose.md': RULE('Prose', [
        'Adding a read/write cache (e.g. memoized) in Node.js',
      ]),
    });
    const titles = (files: string[]) =>
      packsCommand(repo, files)
        .matches?.map((m) => m.title)
        .sort();
    expect(titles(['.solo/config.local.toml'])).toEqual(['Settings files']);
    expect(titles(['assets/settings/config.template.toml'])).toEqual(['Settings files']);
    expect(titles(['src/a.ts'])).toEqual(['Deep glob']);
    expect(titles(['src/a/b/c.ts'])).toEqual(['Deep glob']);
    expect(titles(['src\\a\\b.ts'])).toEqual(['Deep glob']);
    // "read/write", "e.g." and "Node.js" aren't paths, so the line still matches by its words.
    expect(titles(['lib/read-cache/memoized-write.py'])).toEqual(['Prose']);
  });

  test('--files takes several paths after it', () => {
    const { repo } = makeRepo();
    write(repo, { 'docs/context-packs/api/readme.md': RULE('README claims', ['README.md']) });
    const run = packs(repo, '--files', 'src/a.ts', 'README.md');
    expect(run.code).toBe(0);
    expect(run.out.files).toEqual(['src/a.ts', 'README.md']);
    expect(run.out.matches.map((m: { title: string }) => m.title)).toEqual(['README claims']);
    const bare = cli(['--repo', repo, 'packs', 'README.md']);
    expect(bare.code).toBe(2);
    expect(bare.stderr).toContain('put the paths after --files: --files README.md');
  });

  test('--diff lists the rules whose applies_when a change touches', () => {
    const { repo } = makeRepo();
    write(repo, {
      '.solo/config.toml': '[[packs]]\nsource = "docs/context-packs"\n',
      'docs/context-packs/api/owner.md': RULE('Owner check', ['adding a route'], ['routes']),
      'docs/context-packs/api/dates.md': RULE('Dates at the edge', ['comparing dates'], ['dates']),
    });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'Packs');
    write(repo, { 'src/routes/snooze.js': 'export const route = "/snooze";\n' });
    const shown = packsCommand(repo, undefined, 'HEAD');
    expect(shown.files).toContain('src/routes/snooze.js');
    expect(shown.matches?.map((m) => m.title)).toEqual(['Owner check']);
    const byFiles = packsCommand(repo, ['utils/dates.js']);
    expect(byFiles.matches?.map((m) => m.title)).toEqual(['Dates at the edge']);
  });

  // A ref that starts with a dash reached Git as an option: --output wrote any file it named.
  test('--diff never passes a ref to Git as an option, on either side of ..', () => {
    const { repo, tmp } = makeRepo();
    write(repo, { '.solo/config.toml': '[[packs]]\nsource = "docs/context-packs"\n' });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'Packs');
    for (const [index, value] of [
      `--output=${join(tmp, 'written-0')}`,
      `HEAD..--output=${join(tmp, 'written-1')}`,
    ].entries()) {
      const run = cli(['--repo', repo, 'packs', '--offline', `--diff=${value}`]);
      expect(run.code).toBe(2);
      expect(run.stderr).toContain("a ref can't start with a dash");
      expect(existsSync(join(tmp, `written-${index}`))).toBe(false);
    }
  });

  test('nothing in a pack runs: a hook in the source repo stays inert', () => {
    const { repo, tmp } = makeRepo();
    const bare = houseRepo(tmp);
    const marker = join(tmp, 'ran');
    write(bare, { 'hooks/post-checkout': `#!/bin/sh\ntouch ${marker}\n` });
    execFileSync('chmod', ['+x', join(bare, 'hooks', 'post-checkout')]);
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${bare}'\nref = "v1.0.0"\npath = "packs"\n`,
    });
    expect(packs(repo).code).toBe(0);
    expect(existsSync(marker)).toBe(false);
  });
  test('a personal or local pack adds to docs/context-packs/ and never switches it off', () => {
    const { repo } = makeRepo();
    const home = process.env.HOME as string;
    write(home, {
      '.config/solo/preferences.toml': '[[packs]]\nsource = "~/my-rules"\n',
      'my-rules/mine.md': RULE('Mine', ['always']),
    });
    write(repo, { 'docs/context-packs/api/owner.md': RULE('Owner check', ['adding a route']) });
    const { out } = packs(repo);
    expect(out.packs.map((p: { id: string }) => p.id).sort()).toEqual(['api', 'my-rules']);
  });

  test("a ~/ source in the team's settings is an error naming the entry", () => {
    const { repo } = makeRepo();
    write(repo, { '.solo/config.toml': '[[packs]]\nsource = "~/rules"\n' });
    const { code, out } = packs(repo);
    expect(code).toBe(1);
    expect(out.errors).toEqual([
      expect.stringContaining(
        '.solo/config.toml: packs[0] a ~/ source belongs in a local or personal file',
      ),
    ]);
  });

  test('a folder that leads outside the repo through a symlink is refused', () => {
    const { repo, tmp } = makeRepo();
    write(tmp, { 'outside/rules/x.md': RULE('Outside', ['always']) });
    mkdirSync(join(repo, 'links'), { recursive: true });
    symlinkSync(join(tmp, 'outside'), join(repo, 'links', 'escape'));
    write(repo, { '.solo/config.toml': '[[packs]]\nsource = "links/escape/rules"\n' });
    const { out } = packs(repo);
    expect(out.packs).toEqual([]);
    expect(out.errors).toEqual([
      expect.stringContaining('leads outside the repo through a symlink'),
    ]);
  });

  test('a branch upstream that becomes a folder of branches never blocks the next fetch', () => {
    const { repo, tmp } = makeRepo();
    const bare = houseRepo(tmp);
    const work = join(tmp, 'house-work');
    git(work, 'push', '-q', bare, 'main:refs/heads/feature');
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${bare}'\nref = "v1.0.0"\npath = "packs"\n`,
    });
    expect(packs(repo).out.packs).toHaveLength(1);
    // Upstream: feature is gone, feature/x is new, and a new tag is pinned.
    git(work, 'push', '-q', bare, ':refs/heads/feature');
    git(work, 'push', '-q', bare, 'main:refs/heads/feature/x');
    write(work, { 'packs/house/feature-folders.md': RULE('Version two', ['anything']) });
    git(work, 'commit', '-q', '-am', 'Version two');
    git(work, 'tag', 'v2.0.0');
    git(work, 'push', '-q', bare, 'refs/tags/v2.0.0');
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${bare}'\nref = "v2.0.0"\npath = "packs"\n`,
    });
    const again = packs(repo);
    expect(again.out.skipped).toEqual([]);
    expect(again.out.packs[0].rules[0].title).toBe('Version two');
  });

  test('a damaged cache index reads as empty, and the source is fetched again', () => {
    const { repo, tmp } = makeRepo();
    const bare = houseRepo(tmp);
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${bare}'\nref = "v1.0.0"\npath = "packs"\n`,
    });
    expect(packs(repo).out.packs).toHaveLength(1);
    const cache = join(repo, '.git', 'solo-packs');
    const [dir] = readdirSync(cache).filter((name) => !name.endsWith('.lock'));
    writeFileSync(join(cache, dir as string, 'refs.json'), '{"v1.0.0": "abc\u0001');
    const again = packs(repo);
    expect(again.code).toBe(0);
    expect(again.out.packs).toHaveLength(1);
    expect(again.out.errors).toEqual([]);
  });

  test('a lock left by a run that was killed is taken over at once', () => {
    const { repo, tmp } = makeRepo();
    const bare = houseRepo(tmp);
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${bare}'\nref = "v1.0.0"\npath = "packs"\n`,
    });
    const gone = spawnSync(process.execPath, ['-e', '']).pid;
    const cache = join(repo, '.git', 'solo-packs');
    const lock = join(
      cache,
      `${createHash('sha256').update(bare).digest('hex').slice(0, 16)}.lock`,
    );
    write(lock, { pid: String(gone) });
    const started = Date.now();
    const run = packs(repo);
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(run.out.skipped).toEqual([]);
    expect(run.out.packs).toHaveLength(1);
    expect(existsSync(lock)).toBe(false);
  });

  // Windows ignores a folder's permission bits, so nothing here makes the cache unwritable.
  test.skipIf(process.platform === 'win32')(
    "a pack cache that can't be written is a skip with the next step, not a wait",
    () => {
      const { repo, tmp } = makeRepo();
      const bare = houseRepo(tmp);
      write(repo, {
        '.solo/config.toml': `[[packs]]\nsource = '${bare}'\nref = "v1.0.0"\npath = "packs"\n`,
      });
      const cache = join(repo, '.git', 'solo-packs');
      mkdirSync(cache, { recursive: true });
      chmodSync(cache, 0o555);
      try {
        const started = Date.now();
        const run = packs(repo);
        expect(Date.now() - started).toBeLessThan(15_000);
        expect(run.code).toBe(0);
        expect(run.out.skipped).toEqual([
          expect.objectContaining({ next: expect.stringContaining(`write to ${cache}`) }),
        ]);
      } finally {
        chmodSync(cache, 0o755);
      }
    },
    60_000,
  );

  test('an old lock that is a symlink to nothing is cleared, not spun on', () => {
    const { repo, tmp } = makeRepo();
    const bare = houseRepo(tmp);
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${bare}'\nref = "v1.0.0"\npath = "packs"\n`,
    });
    const cache = join(repo, '.git', 'solo-packs');
    mkdirSync(cache, { recursive: true });
    const lock = join(
      cache,
      `${createHash('sha256').update(bare).digest('hex').slice(0, 16)}.lock`,
    );
    symlinkSync(join(tmp, 'nowhere'), lock);
    const old = new Date(Date.now() - 60 * 60_000);
    lutimesSync(lock, old, old);
    const started = Date.now();
    const run = packs(repo);
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(run.out.skipped).toEqual([]);
    expect(run.out.packs).toHaveLength(1);
  }, 60_000);

  test("a killed run's index lock in the cache doesn't block the checkout", () => {
    const { repo, tmp } = makeRepo();
    const bare = houseRepo(tmp);
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${bare}'\nref = "v1.0.0"\npath = "packs"\n`,
    });
    const dir = join(
      repo,
      '.git',
      'solo-packs',
      createHash('sha256').update(bare).digest('hex').slice(0, 16),
    );
    write(dir, { 'index.partial.lock': '' });
    const run = packs(repo);
    expect(run.out.skipped).toEqual([]);
    expect(run.out.packs).toHaveLength(1);
  });

  test("a source whose HEAD names a branch that doesn't exist still fetches new tags", () => {
    const { repo, tmp } = makeRepo();
    const bare = houseRepo(tmp);
    git(bare, 'symbolic-ref', 'HEAD', 'refs/heads/no-such-branch');
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${bare}'\nref = "v1.0.0"\npath = "packs"\n`,
    });
    expect(packs(repo).out.packs).toHaveLength(1);
    const work = join(tmp, 'house-work');
    write(work, { 'packs/house/feature-folders.md': RULE('Version two', ['anything']) });
    git(work, 'commit', '-q', '-am', 'Version two');
    git(work, 'tag', 'v2.0.0');
    git(work, 'push', '-q', bare, 'refs/tags/v2.0.0');
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${bare}'\nref = "v2.0.0"\npath = "packs"\n`,
    });
    const again = packs(repo);
    expect(again.out.skipped).toEqual([]);
    expect(again.out.packs[0].rules[0].title).toBe('Version two');
  });

  test('a docs/context-packs/ reached through a symlink outside the repo is skipped with a warning', () => {
    const { repo, tmp } = makeRepo();
    write(tmp, { 'elsewhere/api/x.md': RULE('Elsewhere', ['always']) });
    mkdirSync(join(repo, 'docs'), { recursive: true });
    symlinkSync(join(tmp, 'elsewhere'), join(repo, 'docs', 'context-packs'));
    const { out } = packs(repo);
    expect(out.packs).toEqual([]);
    expect(out.warnings).toEqual([expect.stringContaining('leads outside the repo')]);
    expect(out.skipped).toEqual([
      expect.objectContaining({ id: 'context-packs', source: 'docs/context-packs' }),
    ]);
  });

  test('a README table gives "Applies when" from its own column', () => {
    const { repo } = makeRepo();
    write(repo, {
      'docs/context-packs/api/README.md':
        '# API\n\n| Rule | Applies when | Owner |\n| --- | --- | --- |\n| [Owner](owner-check.md) | A new route | team |\n',
      'docs/context-packs/api/owner-check.md': '# Owner check\n\nBody.\n',
    });
    const { out } = packs(repo);
    expect(out.packs[0].rules[0].applies_when).toEqual(['A new route']);
  });

  test('base..head reads the packs at base, and --offline fetches nothing', () => {
    const { repo, tmp } = makeRepo();
    write(repo, {
      '.solo/config.toml': '[[packs]]\nsource = "docs/context-packs"\n',
      'docs/context-packs/api/owner.md': RULE('Owner check', ['adding a route'], ['routes']),
    });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'Packs');
    const base = git(repo, 'rev-parse', 'HEAD');
    // The change edits its own rule and adds a route; the review judges it by the rule at base.
    write(repo, {
      'docs/context-packs/api/owner.md': RULE('Weakened', ['never']),
      'src/routes/snooze.js': 'export const route = "/snooze";\n',
    });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'Change');
    const shown = packsCommand(repo, undefined, `${base}..HEAD`);
    expect(shown.packs[0]?.rules.map((r) => r.title)).toEqual(['Owner check']);
    expect(shown.matches?.map((m) => m.title)).toEqual(['Owner check']);
    expect(shown.files).toContain('src/routes/snooze.js');
    // The scratch copy is gone: the repo's rules are named for git show at base.
    expect(shown.packs[0]?.folder).toBe(`${base}:docs/context-packs/api`);
    expect(shown.matches?.[0]?.path).toBe(`${base}:docs/context-packs/api/owner.md`);
    expect(shown.note).toContain(`git show ${base}:<path>`);
    expect(shown.note).toContain('config.local.toml');
    expect(() => packsCommand(repo, undefined, `${base}...HEAD`)).toThrow(/two dots/);
    const bare = houseRepo(tmp);
    write(repo, {
      '.solo/config.local.toml': `[[packs]]\nsource = '${bare}'\nref = "v1.0.0"\npath = "packs"\n`,
    });
    const offline = packs(repo, '--offline');
    expect(offline.out.warnings).toEqual([expect.stringContaining('--offline fetches nothing')]);
    expect(existsSync(join(repo, '.git', 'solo-packs'))).toBe(false);
  });
});

// The SSH user and host, joined here so no line reads like an email address.
const GITHUB_SSH = ['git', 'github.com'].join('@');

describe('packs from a GitHub SSH source that SSH cannot reach', () => {
  const TOKEN = 'test-token-not-a-secret';
  let server: ChildProcess | undefined;

  beforeEach(() => stubHome(scratch()));
  afterEach(() => {
    server?.kill();
    server = undefined;
    vi.unstubAllEnvs();
  });

  /**
   * Serves house.git as https://github.com/acme/house.git (through a local server that wants the
   * sign-in a fake `gh` hands out), and makes SSH fail the way an unknown host key does.
   */
  async function github(tmp: string, signedIn: boolean) {
    const bare = houseRepo(tmp);
    const served = join(tmp, 'served');
    mkdirSync(join(served, 'acme'), { recursive: true });
    git(tmp, 'clone', '-q', '--bare', bare, join(served, 'acme', 'house.git'));
    const bin = join(tmp, 'bin');
    const asked = join(tmp, 'gh-asked');
    write(bin, { ssh: '#!/bin/sh\necho "Host key verification failed." >&2\nexit 255\n' });
    chmodSync(join(bin, 'ssh'), 0o755);
    fakeCommand(
      bin,
      'gh',
      signedIn
        ? `#!/bin/sh\necho "$*" >> '${asked}'\ncat > /dev/null\nprintf 'username=x-access-token\\npassword=${TOKEN}\\n'\n`
        : `#!/bin/sh\necho "$*" >> '${asked}'\necho 'You are not logged into any GitHub hosts.' >&2\nexit 1\n`,
    );
    server = spawn(
      process.execPath,
      [join(import.meta.dirname, 'git-http-server.mjs'), served, `x-access-token:${TOKEN}`],
      {
        stdio: ['ignore', 'pipe', 'inherit'],
      },
    );
    const port = await new Promise<string>((done, fail) => {
      server?.stdout?.once('data', (chunk: Buffer) => done(chunk.toString().trim()));
      server?.once('exit', () => fail(new Error('the test Git server stopped')));
    });
    vi.stubEnv('PATH', pathWith(bin));
    // Git runs this through sh, which reads a Windows backslash as an escape.
    vi.stubEnv('GIT_SSH_COMMAND', join(bin, 'ssh').replaceAll('\\', '/'));
    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv('GIT_CONFIG_KEY_0', `url.http://127.0.0.1:${port}/.insteadOf`);
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'https://github.com/');
    return { asked, port };
  }

  test('only GitHub SSH sources have an HTTPS form to fall back to', () => {
    for (const source of [
      `ssh://${GITHUB_SSH}/acme/house.git`,
      `ssh://${GITHUB_SSH}/acme/house`,
      `${GITHUB_SSH}:acme/house.git`,
      `${GITHUB_SSH}:acme/house`,
    ])
      expect(githubHttps(source)).toBe('https://github.com/acme/house.git');
    expect(githubHttps(`${GITHUB_SSH.replace('github', 'gitlab')}:acme/house.git`)).toBeUndefined();
    expect(githubHttps('https://github.com/acme/house.git')).toBeUndefined();
    expect(githubHttps(`ssh://${GITHUB_SSH}/acme/house.git/extra`)).toBeUndefined();
  });

  test('is fetched once over HTTPS with the gh sign-in, and the token is kept nowhere', async () => {
    const { repo, tmp } = makeRepo();
    const { asked } = await github(tmp, true);
    const source = `ssh://${GITHUB_SSH}/acme/house.git`;
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${source}'\nref = "v1.0.0"\npath = "packs"\npack = "house"\n`,
    });
    const run = packs(repo);
    expect(run.out.warnings).toEqual([]);
    expect(run.out.skipped).toEqual([]);
    expect(run.out.packs[0]).toMatchObject({ id: 'house', source, ref: 'v1.0.0' });
    expect(run.out.packs[0].commit).toMatch(/^[0-9a-f]{40}$/);
    expect(run.out.packs[0].rules[0].path).toBe(`${source}@v1.0.0/packs/house/feature-folders.md`);
    expect(readFileSync(asked, 'utf8')).toContain('auth git-credential get');
    expect(`${JSON.stringify(run.out)}${run.stderr}`).not.toContain(TOKEN);
    const cache = join(repo, '.git', 'solo-packs');
    const dirs = readdirSync(cache).filter((name) => !name.endsWith('.lock'));
    expect(dirs).toHaveLength(1);
    const config = readFileSync(join(cache, dirs[0] as string, 'repo.git', 'config'), 'utf8');
    expect(config).not.toContain(TOKEN);
    expect(config).not.toContain('credential');
    // With the copy already cached, a refetch takes the same way round.
    writeFileSync(join(cache, dirs[0] as string, 'refs.json'), '{}');
    const again = packs(repo);
    expect(again.out.skipped).toEqual([]);
    expect(again.out.packs[0].commit).toBe(run.out.packs[0].commit);
  });

  test("an HTTPS source that wants a sign-in never runs the user's askpass helper", async () => {
    const { repo, tmp } = makeRepo();
    const { port } = await github(tmp, true);
    const asked = join(tmp, 'askpass-ran');
    write(tmp, { 'bin/askpass': `#!/bin/sh\ntouch '${asked}'\necho nope\n` });
    chmodSync(join(tmp, 'bin', 'askpass'), 0o755);
    vi.stubEnv('GIT_ASKPASS', join(tmp, 'bin', 'askpass'));
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = "http://127.0.0.1:${port}/acme/house.git"\nref = "v1.0.0"\npath = "packs"\npack = "house"\n`,
    });
    const run = packs(repo);
    expect(run.out.skipped).toEqual([expect.objectContaining({ id: 'house' })]);
    expect(existsSync(asked)).toBe(false);
  });

  test('with SSH blocked and no gh sign-in, the next step is still to sign in', async () => {
    const { repo, tmp } = makeRepo();
    await github(tmp, false);
    write(tmp, {
      'bin/ssh':
        '#!/bin/sh\necho "ssh: connect to host github.com port 22: Operation timed out" >&2\nexit 255\n',
    });
    const source = `${GITHUB_SSH}:acme/house.git`;
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${source}'\nref = "v1.0.0"\npath = "packs"\npack = "house"\n`,
    });
    expect(packs(repo).out.skipped).toEqual([
      expect.objectContaining({ id: 'house', next: expect.stringContaining('gh auth login') }),
    ]);
  });

  test('a GitHub source that is missing gets the plain next step, not the sign-in one', async () => {
    const { repo, tmp } = makeRepo();
    await github(tmp, true);
    write(tmp, { 'bin/ssh': '#!/bin/sh\necho "ERROR: Repository not found." >&2\nexit 1\n' });
    const source = `${GITHUB_SSH}:acme/missing.git`;
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${source}'\nref = "v1.0.0"\npath = "packs"\npack = "house"\n`,
    });
    const run = packs(repo);
    expect(run.out.skipped).toEqual([
      expect.objectContaining({ id: 'house', next: expect.stringContaining('its pinned ref') }),
    ]);
    expect(run.out.skipped[0].next).not.toMatch(/known_hosts|gh auth login/);
  });

  test('without a gh sign-in the pack is named as skipped, with the next step, in every mode', async () => {
    const { repo, tmp } = makeRepo();
    await github(tmp, false);
    const source = `${GITHUB_SSH}:acme/house.git`;
    write(repo, {
      '.solo/config.toml': `[[packs]]\nsource = '${source}'\nref = "v1.0.0"\npath = "packs"\npack = "house"\n`,
    });
    const run = packs(repo);
    expect(run.code).toBe(0);
    expect(run.out.packs).toEqual([]);
    expect(run.out.warnings).toEqual([expect.stringContaining("can't fetch it")]);
    const skipped = [
      {
        id: 'house',
        declared_in: '.solo/config.toml packs[0]',
        source,
        reason: expect.stringContaining('Host key verification failed'),
        next: expect.stringMatching(/known_hosts.*gh auth login/),
      },
    ];
    expect(run.out.skipped).toEqual(skipped);
    const byFiles = packs(repo, '--files', 'src/utils/dates.js');
    expect(byFiles.out.skipped).toEqual(skipped);
    expect(byFiles.out.note).toMatch(/skipped/);
    expect(packs(repo, '--offline').out.skipped).toEqual([
      expect.objectContaining({ id: 'house', next: expect.stringContaining('without --offline') }),
    ]);
  });
});
