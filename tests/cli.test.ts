import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { fakeGh, makeRepo, settingsPath } from './helpers/fixture.ts';
import { NO_STATUSES, PR, restPr, runs } from './helpers/gh-replies.ts';

const home = realpathSync(mkdtempSync(join(tmpdir(), 'solo isolated ')));
const repo = join(home, 'project A');
const stage = join(home, 'cli install');
const cli = join(stage, process.platform === 'win32' ? 'solo.cmd' : 'solo');
const env = { ...process.env, HOME: home, USERPROFILE: home };

const quoteCmd = (arg: string) => `"${arg.replaceAll('"', '""')}"`;

function run(args: string[], extra: Record<string, string> = {}, cwd = home) {
  const result =
    process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', `"${[cli, ...args].map(quoteCmd).join(' ')}"`], {
          cwd,
          env: { ...env, ...extra },
          encoding: 'utf8',
          windowsVerbatimArguments: true,
        })
      : spawnSync(cli, args, { cwd, env: { ...env, ...extra }, encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

function read(args: string[], extra: Record<string, string> = {}, cwd = home) {
  const result = run(args, extra, cwd);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
}

beforeAll(() => {
  execFileSync(process.execPath, ['scripts/stage-cli.ts', stage]);
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  mkdirSync(join(repo, '.solo'));
  writeFileSync(join(repo, '.solo/config.toml'), 'base_branch = "main"\n');
  execFileSync('git', ['-C', repo, 'add', '.']);
  execFileSync('git', [
    '-C',
    repo,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '-qm',
    'start',
  ]);
  for (let i = 0; i < 55; i++) writeFileSync(join(repo, `change ${i}`), 'test');
}, 30000);

afterAll(() => rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }));

for (const cmd of ['push', 'merge', 'review', 'automerge', 'fetch', 'clean', 'delete']) {
  test(`reject ${cmd}`, () => {
    const out = run([cmd, '--repo', repo]);
    expect(out.status).toBe(2);
    expect(out.stderr).toContain('Unsupported command');
  });
}

test('version and help print cleanly', () => {
  const v = read(['version', '--json']);
  expect(v.edition).toBe('sidecut-solo');
  expect(v.version).toMatch(/^\d+\.\d+\.\d+$/);
  const h = run(['help']);
  expect(h.status).toBe(0);
  expect(h.stdout).toContain('solo COMMAND');
});

test('status bounds changedFiles to 50 and reports full count', () => {
  const s = read(['status', '--repo', repo, '--json']);
  expect(s.repo).toBe(repo);
  expect(s.branch).toBe('main');
  expect(s.changes).toBe(55);
  expect(s.changedFiles).toHaveLength(50);
  expect(s.runtime).toMatch(/^Node /);
});

test('inventory, config, and doctor work on staged install', () => {
  const inv = read(['inventory', '--repo', repo, '--json']);
  expect(inv.status).toHaveLength(55);
  const cfg = read(['config', '--repo', repo, '--json']);
  expect(cfg.config.base_branch).toBe('main');
  const doc = read(['doctor', '--repo', repo, '--json']);
  expect(doc.git).toBe(true);
  expect(doc.problems).toBe(0);
});

test('checks reads required checks with gh without authorizing merge', () => {
  const { repo: prRepo } = makeRepo();
  writeFileSync(settingsPath(prRepo), 'base_branch = "main"\nrequired_checks = ["check"]\n');
  const calls = fakeGh([
    { args: ['api', PR], replies: [{ stdout: restPr('abc123def456') }] },
    { args: ['api', '--paginate', '--slurp'], replies: [{ stdout: runs(['check', 'success']) }] },
    NO_STATUSES,
  ]);
  const out = read(['checks', '1', '--repo', prRepo, '--json'], {
    PATH: process.env.PATH ?? '',
    FAKE_GH_STATE: process.env.FAKE_GH_STATE ?? '',
  });
  expect(calls().length).toBeGreaterThan(0);
  expect(out.required_checks[0]?.name).toBe('check');
  expect(out.required_checks[0]?.bucket).toBe('pass');
});
