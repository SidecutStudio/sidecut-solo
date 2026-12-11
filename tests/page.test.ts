import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// Solo's `--serve` view for Sidecut Desk: each section from a fixture checkout, the route's
// refusals, and the bundle answering over HTTP from an unrelated folder.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { commonDir, git } from '../src/helper/git/git.ts';
import { answer, workOf } from '../src/server/page.ts';
import { stubHome } from './env.ts';
import { commit, makeRepo, scratch } from './helpers/fixture.ts';

// A fixture without settings must not inherit the developer's personal preferences.
beforeEach(() => stubHome(scratch()));
afterEach(() => vi.unstubAllEnvs());

/** A checkout with one of each thing Desk shows, and its pushed remote. */
function fixture() {
  const { repo, tmp } = makeRepo();
  const remote = join(tmp, 'remote.git');
  git(tmp, ['init', '-q', '--bare', '-b', 'main', remote]);
  git(repo, ['remote', 'add', 'origin', remote]);
  git(repo, ['push', '-q', '-u', 'origin', 'main']);
  // Merged: its tip is on main.
  git(repo, ['branch', 'done', 'main']);
  // Unpushed: two commits past its upstream.
  git(repo, ['checkout', '-q', '-b', 'feat/x']);
  commit(repo, 'x.txt', 'x\n', 'x one');
  git(repo, ['push', '-q', '-u', 'origin', 'feat/x']);
  commit(repo, 'x.txt', 'x2\n', 'x two');
  const reviewed = git(repo, ['rev-parse', 'HEAD']);
  commit(repo, 'x.txt', 'x3\n', 'x three');
  // No upstream.
  git(repo, ['checkout', '-q', '-b', 'spike', 'main']);
  commit(repo, 'spike.txt', 's\n', 'spike');
  git(repo, ['checkout', '-q', 'main']);
  // A saved review on feat/x whose branch moved on by one commit.
  const reviews = join(commonDir(repo), 'solo-reviews');
  mkdirSync(reviews, { recursive: true });
  writeFileSync(
    join(reviews, `${reviewed}.json`),
    JSON.stringify({
      head: reviewed,
      branch: 'feat/x',
      level: 'standard',
      blocking_findings: 0,
      reviewer: 'same-agent',
      notes: 'ok',
      at: new Date().toISOString(),
    }),
  );
  // An unfinished task record touched today, and a finished one.
  const tasks = join(commonDir(repo), 'solo-workflow');
  const record = (id: string, extra: object) => {
    mkdirSync(join(tasks, id), { recursive: true });
    writeFileSync(
      join(tasks, id, 'task.json'),
      JSON.stringify({
        goal: `Goal ${id}`,
        phase: 'build',
        next_action: 'test it',
        updated_at: new Date().toISOString(),
        snapshot: { branch: 'feat/x' },
        actions: {},
        increments: [],
        evidence: [],
        owned_worktrees: [],
        reconciliations: [],
        end_state: 'in_progress',
        ...extra,
      }),
    );
  };
  record('open', { merge_intent: { pr: '96', status: 'started' } });
  record('closed', { end_state: 'merged' });
  // An old skill name in the instructions.
  writeFileSync(join(repo, 'AGENTS.md'), 'Use `solo-qa` to test the product.\n');
  // Unsaved work in the main checkout.
  writeFileSync(join(repo, 'notes.txt'), 'draft\n');
  return { repo, reviewed, tmp };
}

test('workOf answers every section from local Git and Solo records', () => {
  const { repo, reviewed } = fixture();
  const work = workOf(repo);
  expect(work.version).toBe(1);
  expect(work.couldBeLost).toEqual(
    expect.arrayContaining([
      { kind: 'unpushed', branch: 'feat/x', commits: 2 },
      { kind: 'no-upstream', branch: 'spike' },
      expect.objectContaining({ kind: 'dirty-worktree', worktree: repo, files: 2 }),
    ]),
  );
  expect(work.reviews).toEqual([
    expect.objectContaining({
      branch: 'feat/x',
      reviewedHead: reviewed,
      moved: true,
      commitsAfter: 1,
      level: 'standard',
      blocking: 0,
    }),
  ]);
  expect(work.tasks).toEqual([
    expect.objectContaining({ id: 'open', pr: 96, branch: 'feat/x', phase: 'build' }),
  ]);
  expect(work.retiredNames).toEqual([
    expect.objectContaining({ file: 'AGENTS.md', old: 'solo-qa', now: 'solo-test-product' }),
  ]);
  const cleanup = work.cleanup as {
    base: string;
    branches: string[];
    command: string;
    skill: string;
  };
  expect(cleanup.base).toBe('origin/main');
  expect(cleanup.branches).toEqual(['done']);
  expect(cleanup.command).toContain('delete-merged --into origin/main done');
  expect(cleanup.skill).toBe('solo-ship');
  expect(work.setup).toEqual(expect.objectContaining({ needed: true }));
});

test('a section whose read fails says why, and the others still answer', () => {
  const { repo } = fixture();
  const tasks = join(commonDir(repo), 'solo-workflow');
  // A record folder that isn't a folder makes the task read throw.
  writeFileSync(join(tasks, 'broken'), 'x');
  mkdirSync(join(tasks, 'unreadable'));
  writeFileSync(join(tasks, 'unreadable', 'task.json'), '{not json');
  const work = workOf(repo);
  expect(work.tasks).toEqual(
    expect.arrayContaining([{ id: 'unreadable', unknown: "the record couldn't be read" }]),
  );
  git(repo, ['remote', 'remove', 'origin']);
  git(repo, ['branch', '-m', 'main', 'trunk']);
  const noBase = workOf(repo);
  expect(noBase.cleanup).toEqual({ unknown: expect.stringContaining('to compare against') });
  expect(Array.isArray(noBase.couldBeLost)).toBe(true);
});

test('the route refuses another host, a change, and a path outside the checkout folder', () => {
  const { repo, tmp } = fixture();
  const port = 8780;
  const host = `127.0.0.1:${port}`;
  const get = (url: string, h = host, method = 'GET') => answer(method, url, h, port, tmp);
  expect(get('/health').status).toBe(200);
  expect(get('/health', 'evil.example:8780').status).toBe(403);
  const post = get('/api/work', host, 'POST');
  expect(post.status).toBe(405);
  expect(post.headers.Allow).toBe('GET, HEAD');
  expect(get(`/api/work?repo=${encodeURIComponent(scratch())}`).status).toBe(400);
  expect(get('/api/work?repo=relative/path').status).toBe(400);
  const ok = get(`/api/work?repo=${encodeURIComponent(repo)}`);
  expect(ok.status, ok.body).toBe(200);
  expect(ok.headers['Cache-Control']).toBe('no-store');
  expect(JSON.parse(ok.body).repo).toBe(repo);
});

test('the bundle serves the page with --serve, from an unrelated folder, and refuses a browser origin', async () => {
  const { repo, tmp } = fixture();
  const bundle = join(
    import.meta.dirname,
    '..',
    'plugins',
    'sidecut-solo',
    'scripts',
    'server.mjs',
  );
  const port = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn(process.execPath, [bundle, '--serve'], {
    cwd: scratch(),
    env: { ...process.env, SOLO_PAGE_PORT: String(port), SIDECUT_DEVELOPER_DIR: tmp },
  });
  try {
    await new Promise<void>((done, fail) => {
      proc.stdout.on('data', (d) => String(d).includes('127.0.0.1') && done());
      proc.on('exit', (code) => fail(new Error(`exited ${code}`)));
    });
    const base = `http://127.0.0.1:${port}`;
    const work = await fetch(`${base}/api/work?repo=${encodeURIComponent(repo)}`);
    expect(work.status).toBe(200);
    expect(((await work.json()) as { version: number }).version).toBe(1);
    const browser = await fetch(`${base}/health`, { headers: { Origin: 'https://evil.example' } });
    expect(browser.status).toBe(403);
  } finally {
    proc.kill();
  }
});
