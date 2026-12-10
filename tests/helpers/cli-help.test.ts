import { expect, test } from 'vitest';
import { cli, makeRepo } from './fixture.ts';

test('each command has --help listing its options, and unknown options point to it', () => {
  const { repo } = makeRepo();
  for (const args of [
    ['merge', '--help'],
    ['help', 'merge'],
    ['merge', '1', '-h'],
  ]) {
    const result = cli(['--repo', repo, ...args]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('usage: sh scripts/solo');
    expect(result.stdout).toContain('merge <pr> [--repo <path>] [--task <id>] [options]');
    expect(result.stdout).toContain('--reviewed-head <value>');
    expect(result.stdout).toContain('--reviewer <same-agent|independent|user>');
    expect(result.stdout).toContain('--require-check <value>  may repeat');
  }
  expect(cli(['checkpoint', '--help']).stdout).toContain('--next <value>  required');
  expect(cli(['checks', '--help']).stdout).toContain(
    '--reviewed-head <value>  full SHA you reviewed; fails if the PR head has moved off it',
  );
  // After `--`, --help belongs to the command `run` starts.
  expect(cli(['--repo', repo, 'run', '--key', 'k', '--', 'echo', '--help']).stdout).not.toContain(
    'usage:',
  );
  // As an option's value, or argv for `run` without `--`, -h and --help are not a help request.
  expect(
    cli(['--repo', repo, 'checkpoint', 'build', '--next', '-h', '--acceptance', 'x']).stdout,
  ).not.toContain('usage:');
  expect(cli(['--repo', repo, 'run', '--key', 'k2', 'echo', '--help']).stdout).not.toContain(
    'usage:',
  );
  const bad = cli(['--repo', repo, 'merge', '1', '--head', 'x']);
  expect(bad.code).toBe(2);
  expect(bad.stderr).toContain('unknown option --head; `merge --help` lists its options');
  expect(bad.stderr).toContain('--reviewed-head');

  const missing = cli(['--repo', repo, 'review', '--reviewed-head', 'abc']);
  expect(missing.code).toBe(2);
  expect(missing.stderr).toContain('--reviewer is required');
  expect(missing.stderr).toContain('--review-notes is required');
  expect(missing.stderr).toContain('--level is required');
  expect(missing.stderr).toContain('--blocking-findings is required');

  const positionalList = cli([
    '--repo',
    repo,
    'remote-state',
    '--version-path',
    'a.json',
    'b.json',
  ]);
  expect(positionalList.code).toBe(2);
  expect(positionalList.stderr).toContain('repeat --version-path');
});
