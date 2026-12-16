import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { git } from '../../src/helper/git/git.ts';
import { anchors } from '../../src/helper/project/docs.ts';
import { cli, makeRepo, scratch } from './fixture.ts';

type Problem = { file: string; line: number; kind: string; found: string };

function write(repo: string, path: string, text: string) {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
}

function check(repo: string, ...flags: string[]) {
  const run = cli(['--repo', repo, 'docs-check', ...flags]);
  return { code: run.code, ...JSON.parse(run.stdout) } as {
    code: number;
    ok: boolean;
    checked: string[];
    problems: Problem[];
  };
}

function project() {
  const { repo } = makeRepo();
  write(repo, 'package.json', JSON.stringify({ scripts: { test: 'vitest', 'e2e:local': 'x' } }));
  write(repo, 'actor/tests/capture.test.ts', '');
  write(repo, 'actor/package.json', JSON.stringify({ scripts: { build: 'x' } }));
  write(repo, 'src/lib/look.ts', '');
  write(repo, 'tests/look.test.ts', '');
  write(repo, 'scripts/build.sh', '');
  write(repo, '.gitignore', '.env.local\ndist-local/\n');
  write(
    repo,
    'docs/testing.md',
    '# Testing\n\n## Test IDs\n\n## Browser checks: e2e\n\n## Test IDs\n',
  );
  return repo;
}

describe('docs-check', () => {
  test('reports missing paths, broken links and anchors, unknown scripts and retired names', () => {
    const repo = project();
    write(
      repo,
      'AGENTS.md',
      [
        'Run `tests/capture.test.ts` and `actor/tests/capture.test.ts`.',
        'Read [testing](docs/testing.md#test-ids) and [gone](docs/gone.md).',
        'See [checks](docs/testing.md#browser-checks-e2e) and [nope](docs/testing.md#nothing-here).',
        'Then `bun run e2e:local` and `npm run lint`.',
        'Globs: `src/**/*.ts` and `scripts/*.ts`.',
        'Use the `dogfood` skill.',
        '```sh',
        'bun run not-a-script `missing/in/fence.ts`',
        '```',
        '',
      ].join('\n'),
    );
    const result = check(repo);
    expect(result.code).toBe(1);
    expect(result.ok).toBe(false);
    expect(result.problems.map((p) => [p.line, p.kind, p.found])).toEqual([
      [1, 'path', 'tests/capture.test.ts'],
      [2, 'link', 'docs/gone.md'],
      [3, 'anchor', 'docs/testing.md#nothing-here'],
      [4, 'script', 'run lint'],
      [5, 'path', 'scripts/*.ts'],
      [6, 'retired-name', 'dogfood'],
    ]);
  });

  test('reports a path into a top-level folder that a commit deleted', () => {
    const { repo } = makeRepo();
    write(repo, 'legacy/old.ts', '');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'add legacy']);
    git(repo, ['rm', '-rq', 'legacy']);
    git(repo, ['commit', '-m', 'remove legacy']);
    write(
      repo,
      'README.md',
      [
        '# X',
        '',
        'See `legacy/old.ts` and `elsewhere/thing.ts`.',
        // Only the exact path that was here counts; a same-named folder may be another repo's.
        'Edit `legacy/other.ts` in the shared repo.',
        // A line telling the history is history, wherever the wording sits.
        'We removed `legacy/` in v2.',
        'History: `legacy/old.ts` was moved.',
        '',
      ].join('\n'),
    );
    const result = check(repo);
    expect(result.problems.map((p) => [p.line, p.kind, p.found])).toEqual([
      [3, 'path', 'legacy/old.ts'],
    ]);
  });

  test('leaves existing, ignored, other-repo and historical paths alone', () => {
    const repo = project();
    write(
      repo,
      'docs/guide.md',
      [
        '# Guide',
        '',
        'Back to [AGENTS](../AGENTS.md), [here](#guide) and [IDs](testing.md#test-ids-1).',
        'Never commit `.env.local` or `actor/dist-local`; `src/lib/look.ts` is fine.',
        "other-repo's `scripts/github-settings.ts` applies it and `npm run e2e` checks it.",
        'Attach `ExampleOrg/other-repo` and read `src/other.ts` or run `npm run lint` there.',
        '`src/old.css` deleted.',
        'From `actor/` run `bun run build`, with `TASK` placeholders like `src/TASK/x.ts`.',
        'Saved plans go in `docs/plans/`, which the first one creates.',
        '',
      ].join('\n'),
    );
    write(repo, 'AGENTS.md', '# Agents\n');
    write(repo, 'CHANGELOG.md', 'Removed `src/never.ts`.\n');
    write(repo, 'node_modules/pkg/README.md', 'See `src/missing.ts`.\n');
    git(repo, ['add', '-A']);
    const result = check(repo);
    expect(result.problems).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.code).toBe(0);
    expect(result.checked).toEqual(['AGENTS.md', 'docs/guide.md', 'docs/testing.md']);
  });

  test('reports lines with more than one sentence only when asked', () => {
    const repo = project();
    write(
      repo,
      'README.md',
      [
        '# Readme',
        '',
        'One sentence here, e.g. with an abbreviation, version 1.2 and `a. B` code.',
        'Two sentences. Here is the second.',
        '| A table. With cells. |',
        '- A list item ends. Another starts.',
        '',
      ].join('\n'),
    );
    expect(check(repo).problems).toEqual([]);
    expect(check(repo, '--one-sentence-per-line').problems.map((p) => [p.line, p.kind])).toEqual([
      [4, 'sentences'],
      [6, 'sentences'],
    ]);
  });

  test('underlined headings, links shown as code, odd manifests and long lines', () => {
    const repo = project();
    write(
      repo,
      'README.md',
      [
        'Title',
        '=====',
        '',
        'Sub part',
        '--------',
        '',
        'See [t](#title), [s](#sub-part), and write `[text](missing.md)` for a link.',
        'Read/Write mode keeps `src/gone.ts` checked.',
        `${']('.repeat(50_000)}`,
        '',
      ].join('\n'),
    );
    const started = Date.now();
    const result = check(repo);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(result.problems.map((p) => [p.line, p.kind, p.found])).toEqual([
      [8, 'path', 'src/gone.ts'],
    ]);
    write(repo, 'package.json', '{bad');
    write(repo, 'AGENTS.md', 'Run `npm run anything`.\n');
    expect(check(repo).problems.filter((p) => p.kind === 'script')).toEqual([]);
  });

  test('checks every doc in a folder that is not a Git checkout', () => {
    const dir = scratch();
    write(dir, 'README.md', 'See [guide](docs/guide.md).\n');
    write(dir, 'docs/guide.md', 'Back to [missing](nowhere.md).\n');
    write(dir, 'node_modules/x/README.md', '[broken](no.md)\n');
    rmSync(join(dir, '.git'), { recursive: true, force: true });
    symlinkSync('..', join(dir, 'docs/loop'));
    const result = check(dir);
    expect(result.checked).toEqual(['README.md', 'docs/guide.md']);
    expect(result.problems.map((p) => [p.file, p.kind, p.found])).toEqual([
      ['docs/guide.md', 'link', 'nowhere.md'],
    ]);
  });

  test('builds heading anchors the way GitHub does', () => {
    const ids = anchors(
      '# Installing Sidecut Solo\n## What `solo` does?\n## Test IDs\n## Test IDs\n<a id="custom"></a>\n```\n# not a heading\n```\n',
    );
    expect([...ids]).toEqual([
      'installing-sidecut-solo',
      'what-solo-does',
      'test-ids',
      'test-ids-1',
      'custom',
    ]);
  });
});

test('Bun runtime flags leave script names visible, including typos and repeated commands', () => {
  const repo = project();
  write(
    repo,
    'README.md',
    [
      'The runner is `bun run --bun`. Run `bun run --bun test` and `bun run --bun e2e:local`.',
      'Run `bun run --bun gone` then `bun run --bun build` and `bun run --bun typo`.',
      'Run `bun --bun run missing` and `bun run -b --silent absent`.',
      'Run `npm run lint`, `pnpm run lint` and `yarn run lint`.',
    ].join('\n'),
  );
  const result = check(repo);
  expect(result.code).toBe(1);
  expect(result.problems.map((p) => [p.line, p.found])).toEqual([
    [2, 'run gone'],
    [2, 'run typo'],
    [3, 'run missing'],
    [3, 'run absent'],
    [4, 'run lint'],
    [4, 'run lint'],
    [4, 'run lint'],
  ]);
});

test('plugin paths and migration history cannot hide stale instructions', () => {
  const repo = project();
  write(repo, 'plugins/demo/scripts/solo', '');
  write(
    repo,
    'README.md',
    [
      'Use `plugins/demo/scripts/solo`.',
      'Before Solo 0.49.0, projects used `solo-workflow.toml`.',
      'Run `scripts/solo` or `plugins/demo/scripts/missing`.',
      'Configure `solo-workflow.toml`.',
    ].join('\n'),
  );
  expect(
    check(repo)
      .problems.map((p) => p.found)
      .sort(),
  ).toEqual(['plugins/demo/scripts/missing', 'scripts/solo', 'solo-workflow.toml']);
});
