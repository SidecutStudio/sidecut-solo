import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { homeEnv, linkNode, pathWith, SH, SYSTEM_PATH } from '../env.ts';
import { runCommand } from '../process.ts';
import { cli, makeRepo, scratch } from './fixture.ts';

const LAUNCHER = join(
  import.meta.dirname,
  '..',
  '..',
  'plugins',
  'sidecut-solo',
  'scripts',
  'solo',
);
const launch = (env: Record<string, string>, args: string[], launcher = LAUNCHER) =>
  runCommand([SH, launcher, ...args], { env });

/** A PATH with only Node and the basic tools, and its home folder. */
function nodeOnly() {
  const home = scratch();
  mkdirSync(join(home, 'bin'));
  linkNode(join(home, 'bin'));
  return { PATH: pathWith(join(home, 'bin'), SYSTEM_PATH), ...homeEnv(home) };
}

test('the launcher runs without Bun or installed dependencies', () => {
  const result = launch(nodeOnly(), ['--help']);
  expect(result.status).toBe(0);
  expect(result.stdout.toString()).toContain('usage: sh scripts/solo');
});

test.runIf(process.platform === 'win32')(
  'the launcher runs when a Windows host starts it from a backslash path',
  () => {
    const result = launch(nodeOnly(), ['--help'], LAUNCHER.replaceAll('/', '\\'));
    expect(result.stderr.toString()).toBe('');
    expect(result.status).toBe(0);
  },
);

test('the brief names the launcher with forward slashes, as sh reads it in every shell', () => {
  const { repo } = makeRepo();
  const brief = cli(['--repo', repo, 'brief']);
  expect(brief.code).toBe(0);
  const named = /Sidecut Solo helper, `sh "([^"]+)"`/.exec(brief.stdout)?.[1];
  expect(named).toBe(LAUNCHER.replaceAll('\\', '/'));
});

test('the launcher reports missing Node on PATH', () => {
  const result = launch({ PATH: pathWith(scratch(), SYSTEM_PATH), ...homeEnv(scratch()) }, [
    '--help',
  ]);
  expect(result.status).toBe(127);
  expect(result.stderr.toString()).toContain('needs Node.js 24');
});

const EXAMPLES = join(LAUNCHER, '..', '..', 'assets', 'qa');
test('the packaged helper runs QA with only Node.js installed', () => {
  const node = process.execPath;
  const env = nodeOnly();
  const home = env.HOME;
  const scenario = join(EXAMPLES, 'known-bad-cli.scenario.json');
  const record = join(EXAMPLES, 'known-bad-cli.run.json');
  const checked = launch(env, ['qa-check', scenario, record]);
  expect(checked.stderr.toString()).toBe('');
  expect(checked.status).toBe(0);
  expect(checked.stdout.toString()).toContain('not a behavioral pass');
  const direct = runCommand([node, join(LAUNCHER, '..', 'solo.mjs'), 'qa-check', scenario, record]);
  expect(direct.status).toBe(0);
  expect(direct.stdout.toString()).toBe(cli(['qa-check', scenario, record]).stdout);

  // A finding written with `type` instead of `kind`, as an agent's first session record was.
  const broken = JSON.parse(readFileSync(record, 'utf8'));
  broken.findings[0].type = broken.findings[0].kind;
  delete broken.findings[0].kind;
  writeFileSync(join(home, 'broken.json'), JSON.stringify(broken));
  const rejected = launch(env, ['qa-check', scenario, join(home, 'broken.json')]);
  expect(rejected.status).toBe(1);
  expect(rejected.stderr.toString()).toContain('run $.findings[0].kind: required');

  const compared = launch(env, ['--repo', home, 'qa-compare', scenario, record, record]);
  expect(compared.status).toBe(1);
  expect(compared.stderr.toString()).toContain('comparison block');
});
