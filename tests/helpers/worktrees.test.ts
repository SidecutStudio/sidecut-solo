import {
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { cleanupWorktree, createWorktree } from '../../src/helper/delivery/delivery.ts';
import { git, shellQuote } from '../../src/helper/git/git.ts';
import { run } from '../../src/helper/task/execution.ts';
import {
  defaultTask,
  type OwnedWorktree,
  ownerMarker,
  owns,
  Store,
  type Task,
} from '../../src/helper/task/state.ts';
import { runCommand } from '../process.ts';
import { breakGitLink, cli, makeRepo } from './fixture.ts';

describe('task worktrees', () => {
  test('a task continues from its own worktree and cleans up only preserved work', async () => {
    const { repo, tmp } = makeRepo();
    const origin = new Store(repo, 'isolated');
    origin.start('Fix addition in isolation', []);
    const path = join(tmp, 'isolated');
    createWorktree(origin, path, 'HEAD');
    const task = new Store(path, 'isolated');
    task.checkpoint('build', 'Fix add', 'addition works');
    const fix = "require('fs').writeFileSync('calc.py', 'def add(a, b):\\n    return a + b\\n')";
    expect((await run(task, 'fix', [process.execPath, '-e', fix])).status).toBe('passed');
    expect(readFileSync(join(path, 'calc.py'), 'utf8')).toContain('a + b');
    expect(readFileSync(join(repo, 'calc.py'), 'utf8')).toContain('a - b');
    git(path, ['commit', '-am', 'fix addition']);
    task.resume();
    task.reconcile('Committed the fix in the task worktree');
    task.checkpoint('review', 'Review the fix', 'diff read');
    // The original checkout no longer matches the task's snapshot and must reconcile first.
    expect(() => origin.checkpoint('finish', 'Wrap up', 'fix archived')).toThrow(
      'Working state changed',
    );
    git(repo, ['branch', 'archive/isolated', git(path, ['rev-parse', 'HEAD'])]);
    expect(cleanupWorktree(origin, path, 'archive/isolated').status).toBe('removed');
  });

  test('an unowned worktree cannot use the task', () => {
    const { repo, tmp } = makeRepo();
    new Store(repo, 'owned-only').start('Stay in recorded checkouts', []);
    const other = join(tmp, 'other');
    git(repo, ['worktree', 'add', '--detach', other, 'HEAD']);
    expect(() => new Store(other, 'owned-only').resume()).toThrow('another worktree');
  });

  test('a replaced task worktree loses access and is never cleaned up', () => {
    const { repo, tmp } = makeRepo();
    const origin = new Store(repo, 'replaced');
    origin.start('Do not adopt replacements', []);
    const path = join(tmp, 'reused');
    createWorktree(origin, path, 'HEAD');
    git(repo, ['worktree', 'remove', path]);
    git(repo, ['worktree', 'add', '--detach', path, 'HEAD']);
    expect(() => new Store(path, 'replaced').resume()).toThrow('another worktree');
    expect(() => cleanupWorktree(origin, path, 'main')).toThrow('creation identity');
    expect(existsSync(path)).toBe(true);
  });

  test('cleanup keeps dirty work, unique commits and other worktrees', () => {
    const { repo, tmp } = makeRepo();
    const store = new Store(repo, 'cleanup');
    store.start('Clean task work only', []);
    const path = join(tmp, 'owned');
    createWorktree(store, path, 'HEAD');
    writeFileSync(join(path, 'untracked'), 'valuable');
    expect(() => cleanupWorktree(store, path, 'main')).toThrow('preserve first');
    unlinkSync(join(path, 'untracked'));
    writeFileSync(join(path, 'valuable.txt'), 'unique commit\n');
    git(path, ['add', '.']);
    git(path, ['commit', '-m', 'unique work']);
    const unique = git(path, ['rev-parse', 'HEAD']);
    expect(() => cleanupWorktree(store, path, unique)).toThrow('named local branch');
    expect(() => cleanupWorktree(store, path, 'main')).toThrow('not contained');
    expect(git(path, ['rev-parse', 'HEAD'])).toBe(unique);
    git(repo, ['branch', 'archive/task-cleanup', unique]);
    expect(cleanupWorktree(store, path, 'archive/task-cleanup').status).toBe('removed');
    expect(existsSync(path)).toBe(false);
    expect(git(repo, ['rev-parse', 'archive/task-cleanup'])).toBe(unique);
    expect(() => cleanupWorktree(store, repo, 'main')).toThrow('recorded worktrees');
  });

  test('package installs and build output never block cleanup; other ignored files name the clean command', () => {
    const { repo, tmp } = makeRepo();
    const store = new Store(repo, 'rebuildable');
    store.start('Drop rebuildable files', []);
    const path = join(tmp, 'owned');
    createWorktree(store, path, 'HEAD');
    writeFileSync(join(path, '.gitignore'), 'node_modules/\ndist/\n.output/\nnotes/\n');
    git(path, ['add', '.gitignore']);
    git(path, ['commit', '-m', 'ignore installs and output']);
    git(repo, ['branch', 'archive/rebuildable', git(path, ['rev-parse', 'HEAD'])]);
    for (const dir of ['node_modules/pkg', 'dist', '.output/server', 'notes'])
      mkdirSync(join(path, dir), { recursive: true });
    writeFileSync(join(path, 'node_modules/pkg/index.js'), '');
    writeFileSync(join(path, 'node_modules/pkg/fixture.db'), '');
    writeFileSync(join(path, 'dist/app.js'), '');
    writeFileSync(join(path, 'dist/.env.local'), 'SECRET=1');
    writeFileSync(join(path, '.output/server/index.mjs'), '');
    writeFileSync(join(path, 'notes/todo.md'), 'keep me');
    expect(() => cleanupWorktree(store, path, 'archive/rebuildable')).toThrow(
      `preserve first (!! dist/.env.local, !! notes/todo.md). They're all ignored files: if none is worth keeping, \`git -C ${shellQuote(path)} clean -fdX\` deletes them`,
    );
    unlinkSync(join(path, 'notes/todo.md'));
    unlinkSync(join(path, 'dist/.env.local'));
    expect(cleanupWorktree(store, path, 'archive/rebuildable').status).toBe('removed');
    expect(existsSync(path)).toBe(false);
  });

  test('ignored files block cleanup', () => {
    const { repo, tmp } = makeRepo();
    const store = new Store(repo, 'ignored');
    store.start('Preserve ignored work', []);
    const path = join(tmp, 'owned');
    createWorktree(store, path, 'HEAD');
    writeFileSync(join(path, '.gitignore'), 'cache/\n');
    git(path, ['add', '.gitignore']);
    git(path, ['commit', '-m', 'ignore cache']);
    git(repo, ['branch', 'archive/ignored', git(path, ['rev-parse', 'HEAD'])]);
    mkdirSync(join(path, 'cache'));
    writeFileSync(join(path, 'cache/private'), 'valuable ignored work');
    expect(() => cleanupWorktree(store, path, 'archive/ignored')).toThrow(
      /preserve first \(!! cache\/private\)/,
    );
    unlinkSync(join(path, 'cache/private'));
    expect(() => cleanupWorktree(store, path, 'HEAD')).toThrow(/not HEAD or a SHA/);
    git(repo, ['update-ref', 'refs/remotes/origin/main', git(repo, ['rev-parse', 'HEAD'])]);
    expect(() => cleanupWorktree(store, path, 'origin/main')).toThrow(
      /remote-tracking ref origin\/main; pass a local branch such as main/,
    );
  });

  test('new worktrees get a Solo marker; older markers still prove ownership', () => {
    const { repo, tmp } = makeRepo();
    const store = new Store(repo, 'marker');
    store.start('preserve ownership', []);
    const path = join(tmp, 'worktree');
    createWorktree(store, path, 'HEAD');
    const record = store.load().owned_worktrees[0];
    if (!record) throw new Error('no record');
    const admin = git(path, ['rev-parse', '--path-format=absolute', '--git-dir']);
    const marker = join(admin, 'solo-workflow-owner');
    expect(readFileSync(marker, 'utf8')).toBe(record.creation_token);
    expect(owns(record)).toBe(true);
    writeFileSync(marker, 'wrong owner');
    expect(owns(record)).toBe(false); // A bad current marker must not fall back to an old token.
  });
});

test('cleanup succeeds while a sibling worktree with a longer path remains', () => {
  const { repo, tmp } = makeRepo();
  const store = new Store(repo, 'sibling');
  store.start('Remove only mine', []);
  const path = join(tmp, 'wt');
  createWorktree(store, path, 'HEAD');
  git(repo, ['worktree', 'add', '--detach', join(tmp, 'wt-2'), 'HEAD']);
  git(repo, ['branch', 'archive/sibling', 'HEAD']);
  expect(cleanupWorktree(store, path, 'archive/sibling').status).toBe('removed');
  expect(existsSync(join(tmp, 'wt-2'))).toBe(true);
});

test('cleanup accepts a detached worktree whose commits were squash-merged into main', () => {
  const { repo, tmp } = makeRepo();
  const store = new Store(repo, 'squash');
  store.start('Clean up after squash merge', []);
  const path = join(tmp, 'wt-squash');
  createWorktree(store, path, 'HEAD');
  writeFileSync(join(path, 'feature.txt'), 'shipped\n');
  git(path, ['add', 'feature.txt']);
  git(path, ['commit', '-m', 'add feature']);
  const wtHead = git(path, ['rev-parse', 'HEAD']);
  git(repo, ['merge', '--squash', wtHead]);
  git(repo, ['commit', '-m', 'add feature (#1)']);
  expect(cleanupWorktree(store, path, 'main').status).toBe('removed');
  expect(existsSync(path)).toBe(false);
});

/** A linked worktree on its own branch with one commit, made with plain Git (no Solo marker). */
function plainWorktree(repo: string, path: string, branch: string): string {
  git(repo, ['worktree', 'add', '-b', branch, path]);
  writeFileSync(join(path, 'plain.txt'), 'work\n');
  git(path, ['add', 'plain.txt']);
  git(path, ['commit', '-m', 'plain work']);
  return git(path, ['rev-parse', 'HEAD']);
}

/** The record a command run without --task uses in `repo`. */
const defaultRecord = (repo: string): Task =>
  JSON.parse(readFileSync(new Store(repo, defaultTask(repo)).path, 'utf8'));

describe('broken sibling worktrees', () => {
  /** A sibling whose .git file points at a Git folder that no longer exists. */
  function brokenSibling(repo: string, tmp: string): string {
    const sibling = join(tmp, 'broken-wt');
    git(repo, ['worktree', 'add', '-b', 'broken-branch', sibling]);
    breakGitLink(sibling);
    return sibling;
  }

  test('inventory lists a warning with a repair command and prints it', () => {
    const { repo, tmp } = makeRepo();
    const sibling = brokenSibling(repo, tmp);
    const result = cli(['--repo', repo, 'inventory']);
    expect(result.code).toBe(0);
    const [warning, ...more] = JSON.parse(result.stdout).warnings as string[];
    expect(more).toEqual([]);
    expect(warning).toContain(sibling);
    expect(warning).toContain(`git worktree repair ${shellQuote(sibling)}`);
    expect(warning).toContain('git worktree prune');
    expect(warning).not.toContain('--force');
    expect(result.stderr).toContain(warning);
  });

  test('commands that read worktrees warn and carry on', () => {
    const { repo, tmp } = makeRepo();
    const sibling = brokenSibling(repo, tmp);
    const started = cli(['--repo', repo, 'start', 'Work beside a broken sibling']);
    expect(started.code).toBe(0);
    expect(started.stderr).toContain(`git worktree repair ${shellQuote(sibling)}`);
    const created = cli(['--repo', repo, 'worktree', join(tmp, 'fresh')]);
    expect(created.code).toBe(0);
    expect(created.stderr).toContain(`git worktree repair ${shellQuote(sibling)}`);
    git(repo, ['branch', 'old-merged']);
    const deleted = cli(['--repo', repo, 'delete-merged', '--into', 'main', 'old-merged']);
    expect(deleted.code).toBe(0);
    expect(deleted.stderr).toContain(`git worktree repair ${shellQuote(sibling)}`);
  });

  test('a clean repository has no warnings', () => {
    const { repo } = makeRepo();
    const result = cli(['--repo', repo, 'inventory']);
    expect(JSON.parse(result.stdout).warnings).toEqual([]);
    expect(result.stderr).toBe('');
  });
});

describe('solo worktree without a task record', () => {
  test('starts a record for the worktree and says so', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'fresh');
    const result = cli(['--repo', repo, 'worktree', path]);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain('Started task record');
    expect(existsSync(path)).toBe(true);
    const data = defaultRecord(repo);
    expect(data.goal).toBe(`Work in ${path}`);
    expect(data.owned_worktrees.map((item) => item.status)).toEqual(['created']);
  });

  test('says which task holds it, and cleanup under another task names that one', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'fresh');
    const created = cli(['--repo', repo, 'worktree', path]);
    expect(JSON.parse(created.stdout).task).toBe(defaultTask(repo));
    new Store(repo, 'other').start('Other work', []);
    const refused = cli([
      '--repo',
      repo,
      '--task',
      'other',
      'cleanup',
      path,
      '--preserved-ref',
      'main',
    ]);
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain(
      `task '${defaultTask(repo)}' holds it. Run \`solo cleanup ${shellQuote(path)} --preserved-ref main --task ${defaultTask(repo)}\` instead.`,
    );
    expect(existsSync(path)).toBe(true);
  });

  test('cleanup with no --task uses the task that holds the worktree', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'fresh');
    expect(cli(['--repo', repo, '--task', 'named', 'worktree', path]).code).toBe(0);
    const done = cli(['--repo', repo, 'cleanup', path, '--preserved-ref', 'main']);
    expect(done.stderr).toBe('');
    expect(JSON.parse(done.stdout).status).toBe('removed');
    expect(existsSync(path)).toBe(false);
  });

  test('takes the goal from --goal, else from --ref', () => {
    const named = makeRepo();
    const path = join(named.tmp, 'fresh');
    expect(cli(['--repo', named.repo, 'worktree', path, '--goal', 'Fix the login page']).code).toBe(
      0,
    );
    expect(defaultRecord(named.repo).goal).toBe('Fix the login page');
    const fromRef = makeRepo();
    git(fromRef.repo, ['branch', 'feature']);
    const other = join(fromRef.tmp, 'fresh');
    expect(cli(['--repo', fromRef.repo, 'worktree', other, '--ref', 'feature']).code).toBe(0);
    expect(defaultRecord(fromRef.repo).goal).toBe(`Work on feature in ${other}`);
  });

  test("a ref that isn't a commit names origin's default branch, and starts no record", () => {
    const { repo, tmp } = makeRepo();
    const tip = git(repo, ['rev-parse', 'HEAD']);
    git(repo, ['update-ref', 'refs/remotes/origin/trunk', tip]);
    git(repo, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk']);
    const path = join(tmp, 'fresh');
    const result = cli(['--repo', repo, 'worktree', path, '--ref', 'origin/main']);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(
      "--ref origin/main isn't a commit in this repository; origin's default branch is origin/trunk: pass --ref origin/trunk",
    );
    expect(result.stderr).not.toContain('Started task record');
    expect(existsSync(path)).toBe(false);
  });

  test('says to install packages when the worktree has a lockfile', () => {
    const { repo, tmp } = makeRepo();
    writeFileSync(join(repo, 'package-lock.json'), '{}\n');
    git(repo, ['add', 'package-lock.json']);
    git(repo, ['commit', '-q', '-m', 'lockfile']);
    const path = join(tmp, 'fresh');
    const result = cli(['--repo', repo, 'worktree', path]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout).next).toContain('`npm ci`');
    const bare = makeRepo();
    const plain = cli(['--repo', bare.repo, 'worktree', join(bare.tmp, 'fresh')]);
    expect(JSON.parse(plain.stdout).next).toBeUndefined();
  });

  test('refuses while another task record has uncertain work', () => {
    const { repo, tmp } = makeRepo();
    const other = new Store(repo, 'unsettled');
    const data = other.start('Half done', []);
    other.save({ ...data, end_state: 'needs_reconciliation' });
    const path = join(tmp, 'fresh');
    const result = cli(['--repo', repo, 'worktree', path]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("'unsettled' still has uncertain work");
    expect(existsSync(path)).toBe(false);
  });
});

describe('adopting a worktree Solo did not create', () => {
  test('cleanup names the adopt command, and works once the worktree is adopted', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'plain');
    const head = plainWorktree(repo, path, 'plain-work');
    cli(['--repo', repo, 'start', 'Clean up after a host worktree']);
    const refused = cli(['--repo', repo, 'cleanup', path, '--preserved-ref', 'plain-work']);
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain(`worktree --adopt ${shellQuote(path)}`);
    expect(existsSync(path)).toBe(true);

    const adopted = cli(['--repo', repo, 'worktree', '--adopt', path]);
    expect(adopted.code).toBe(0);
    const record = JSON.parse(adopted.stdout) as OwnedWorktree;
    expect(record).toMatchObject({ path, status: 'created', created_from: head });
    const admin = git(path, ['rev-parse', '--path-format=absolute', '--git-dir']);
    expect(readFileSync(join(admin, 'solo-workflow-owner'), 'ascii')).toBe(record.creation_token);
    // Adopting again changes nothing.
    expect(JSON.parse(cli(['--repo', repo, 'worktree', '--adopt', path]).stdout)).toEqual(record);
    expect(defaultRecord(repo).owned_worktrees).toHaveLength(1);

    // Every cleanup proof still holds for an adopted worktree.
    writeFileSync(join(path, 'notes.txt'), 'valuable');
    expect(cli(['--repo', repo, 'cleanup', path, '--preserved-ref', 'main']).stderr).toContain(
      'preserve first',
    );
    unlinkSync(join(path, 'notes.txt'));
    expect(cli(['--repo', repo, 'cleanup', path, '--preserved-ref', 'main']).stderr).toContain(
      'not contained',
    );
    const done = cli(['--repo', repo, 'cleanup', path, '--preserved-ref', 'plain-work']);
    expect(done.code).toBe(0);
    expect(JSON.parse(done.stdout).status).toBe('removed');
    expect(existsSync(path)).toBe(false);
    expect(git(repo, ['rev-parse', 'plain-work'])).toBe(head);
  });

  test('only the last successful cleanup finishes an adoption-only task', () => {
    const { repo, tmp } = makeRepo();
    const store = new Store(repo, 'cleanup-only');
    const invoke = (...args: string[]) => cli(['--repo', repo, '--task', 'cleanup-only', ...args]);
    const first = join(tmp, 'first');
    const last = join(tmp, 'last');
    for (const path of [first, last]) {
      plainWorktree(repo, path, path === first ? 'one' : 'two');
      expect(invoke('worktree', '--adopt', path).code).toBe(0);
    }
    expect(invoke('cleanup', first, '--preserved-ref', 'one').code).toBe(0);
    expect(store.load().end_state).toBe('in_progress');
    expect(invoke('cleanup', last, '--preserved-ref', 'HEAD').code).toBe(2);
    expect(store.load().end_state).toBe('in_progress');
    expect(invoke('cleanup', last, '--preserved-ref', 'two').code).toBe(0);
    expect(store.load()).toMatchObject({ phase: 'finish', end_state: 'cleaned_up' });
    writeFileSync(join(repo, 'unrelated.txt'), 'keep');
    expect(store.resume().task.end_state).toBe('needs_reconciliation');
    expect(store.start('Continue development', [])).toMatchObject({
      phase: 'investigate',
      end_state: 'in_progress',
    });
  });

  test('cleanup leaves an explicitly started investigation open', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    const store = new Store(repo, 'ongoing');
    store.start('Investigate', []);
    const args = ['--repo', repo, '--task', 'ongoing'];
    expect(cli([...args, 'worktree', '--adopt', path]).code).toBe(0);
    expect(cli([...args, 'cleanup', path, '--preserved-ref', 'plain-work']).code).toBe(0);
    expect(store.load()).toMatchObject({ phase: 'investigate', end_state: 'in_progress' });
  });

  test('retry after an interrupted marker write retires the pending adoption', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    const adopt = ['--repo', repo, 'worktree', '--adopt', path];
    expect(cli(adopt).code).toBe(0);
    const store = new Store(repo, defaultTask(repo));
    const pending = store.load();
    for (const item of pending.owned_worktrees) item.status = 'adopting';
    store.save(pending);
    unlinkSync(ownerMarker(path).path);
    expect(cli(adopt).code).toBe(0);
    expect(cli(['--repo', repo, 'cleanup', path, '--preserved-ref', 'plain-work']).code).toBe(0);
    expect(store.load().end_state).toBe('cleaned_up');
  });

  test('adopt starts a task record when there is none', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    const result = cli(['--repo', repo, 'worktree', '--adopt', path]);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain('Started task record');
    expect(defaultRecord(repo).owned_worktrees.map((item) => item.path)).toEqual([path]);
  });

  test('cleanup from inside the worktree points back to the original checkout', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    cli(['--repo', path, 'start', 'Work done in the host worktree']);
    const result = cli(['--repo', path, 'cleanup', path, '--preserved-ref', 'plain-work']);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('original checkout');
    expect(result.stderr).toContain(`worktree --adopt ${shellQuote(path)}`);
  });

  test('a record from inside the worktree points cleanup from the main checkout at adopt', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    cli(['--repo', path, '--task', 'host', 'start', 'Work done in the host worktree']);
    const result = cli([
      '--repo',
      repo,
      '--task',
      'host',
      'cleanup',
      path,
      '--preserved-ref',
      'plain-work',
    ]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('belongs to another worktree');
    expect(result.stderr).toContain('worktree --adopt');
    expect(result.stderr).toContain('solo cleanup PATH --preserved-ref');
  });

  test('refuses the main checkout, the current checkout, symlinks and non-worktrees', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    const link = join(tmp, 'link');
    symlinkSync(path, link);
    const folder = join(tmp, 'folder');
    mkdirSync(folder);
    const adopt = (from: string, target: string) =>
      cli(['--repo', from, 'worktree', '--adopt', target]);
    expect(adopt(path, repo).stderr).toContain('main checkout');
    expect(adopt(path, path).stderr).toContain('from inside');
    expect(adopt(repo, link).stderr).toContain('symlink');
    expect(adopt(repo, folder).stderr).toContain("isn't a worktree of this repository");
    expect(adopt(repo, join(tmp, 'missing')).stderr).toContain('No worktree at');
    const admin = git(path, ['rev-parse', '--path-format=absolute', '--git-dir']);
    expect(existsSync(join(admin, 'solo-workflow-owner'))).toBe(false);
  });

  test('refuses a worktree another task owns or another marker claims', () => {
    const { repo, tmp } = makeRepo();
    const owner = new Store(repo, 'owner');
    owner.start('Own a worktree', []);
    const owned = join(tmp, 'owned');
    createWorktree(owner, owned, 'HEAD');
    const taken = cli(['--repo', repo, 'worktree', '--adopt', owned]);
    expect(taken.code).toBe(2);
    expect(taken.stderr).toContain("task 'owner'");

    const marked = join(tmp, 'marked');
    plainWorktree(repo, marked, 'marked-work');
    const admin = git(marked, ['rev-parse', '--path-format=absolute', '--git-dir']);
    writeFileSync(join(admin, 'solo-workflow-owner'), 'someone-else', 'ascii');
    const claimed = cli(['--repo', repo, 'worktree', '--adopt', marked]);
    expect(claimed.code).toBe(2);
    expect(claimed.stderr).toContain('ownership marker');
    expect(readFileSync(join(admin, 'solo-workflow-owner'), 'ascii')).toBe('someone-else');
  });

  test('refuses a worktree with a broken .git link', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'broken');
    plainWorktree(repo, path, 'broken-work');
    breakGitLink(path);
    const result = cli(['--repo', repo, 'worktree', '--adopt', path]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`git worktree repair ${shellQuote(path)}`);
  });

  test('--adopt and --ref do not go together', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    const result = cli(['--repo', repo, 'worktree', '--adopt', path, '--ref', 'main']);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('--ref');
  });

  test('refuses a worktree another task is still working in', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    cli(['--repo', path, '--task', 'inside', 'start', 'Work in the host worktree']);
    const refused = cli(['--repo', repo, 'worktree', '--adopt', path]);
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain(`'inside' is still working in ${path}`);
    const admin = git(path, ['rev-parse', '--path-format=absolute', '--git-dir']);
    expect(existsSync(join(admin, 'solo-workflow-owner'))).toBe(false);
    // Once that task reaches its finish checkpoint, the worktree can be adopted.
    const finish = ['checkpoint', 'finish', '--next', 'clean up', '--acceptance', 'merged'];
    expect(cli(['--repo', path, '--task', 'inside', ...finish]).code).toBe(0);
    expect(cli(['--repo', repo, 'worktree', '--adopt', path]).code).toBe(0);
  });

  test("adopting into a legacy default record leaves the worktree's own default task alone", () => {
    const { repo, tmp } = makeRepo();
    new Store(repo, 'default').start('Older default record', []);
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    const before = defaultTask(path);
    expect(before).not.toBe('default');
    expect(cli(['--repo', repo, '--task', 'default', 'worktree', '--adopt', path]).code).toBe(0);
    expect(defaultTask(path)).toBe(before);
  });

  test('refuses a locked worktree and names the lock', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    git(repo, ['worktree', 'lock', '--reason', 'agent session 42', path]);
    const result = cli(['--repo', repo, 'worktree', '--adopt', path]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('locked');
    expect(result.stderr).toContain('agent session 42');
  });

  test('re-adopting a replaced worktree lets cleanup remove it', () => {
    const { repo, tmp } = makeRepo();
    const store = new Store(repo, 'replaced');
    store.start('Replace a worktree', []);
    const path = join(tmp, 'wt');
    createWorktree(store, path, 'HEAD');
    git(repo, ['worktree', 'remove', path]);
    plainWorktree(repo, path, 'replacement');
    expect(cli(['--repo', repo, '--task', 'replaced', 'worktree', '--adopt', path]).code).toBe(0);
    const cleaned = cli([
      '--repo',
      repo,
      '--task',
      'replaced',
      'cleanup',
      path,
      '--preserved-ref',
      'replacement',
    ]);
    expect(cleaned.stderr).not.toContain('creation identity');
    expect(cleaned.code).toBe(0);
    expect(existsSync(path)).toBe(false);
  });

  test('the record adopt starts does not hold up a later merge from the same checkout', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    expect(cli(['--repo', repo, 'worktree', '--adopt', path]).code).toBe(0);
    const preserve = ['--preserved-ref', 'plain-work'];
    expect(cli(['--repo', repo, 'cleanup', path, ...preserve]).code).toBe(0);
    git(repo, ['switch', '-c', 'feature']);
    writeFileSync(join(repo, 'feature.txt'), 'new\n');
    git(repo, ['add', 'feature.txt']);
    git(repo, ['commit', '-m', 'feature']);
    const head = git(repo, ['rev-parse', 'HEAD']);
    const review = ['--reviewed-head', head, '--reviewer', 'same-agent'];
    const notes = ['--review-notes', 'read it', '--blocking-findings', '0'];
    const result = cli(['--repo', repo, 'merge', '1', ...review, ...notes]);
    expect(result.stderr).not.toContain('Working state changed');
    expect(result.stderr).not.toContain('Reconcile uncertain work');
    expect(result.stderr).toContain('not allowed this merge');
  });
});

describe('adopt and cleanup, second review', () => {
  test('adopt and cleanup run from a subfolder never remove the checkout they run in', () => {
    const { repo, tmp } = makeRepo();
    mkdirSync(join(repo, 'src'));
    writeFileSync(join(repo, 'src', 'app.txt'), 'app\n');
    git(repo, ['add', 'src']);
    git(repo, ['commit', '-m', 'add src']);
    const plain = join(tmp, 'plain');
    plainWorktree(repo, plain, 'plain-work');
    const adopted = cli(['--repo', join(plain, 'src'), 'worktree', '--adopt', plain]);
    expect(adopted.code).toBe(2);
    expect(adopted.stderr).toContain('from inside');

    const store = new Store(repo, 'owner');
    store.start('Own a worktree', []);
    const owned = join(tmp, 'owned');
    createWorktree(store, owned, 'HEAD');
    const inside = join(owned, 'src');
    const cleaned = cli([
      '--repo',
      inside,
      '--task',
      'owner',
      'cleanup',
      owned,
      '--preserved-ref',
      'main',
    ]);
    expect(cleaned.code).toBe(2);
    expect(cleaned.stderr).toContain('original checkout');
    expect(existsSync(owned)).toBe(true);
  });

  test('adopt refuses a worktree whose session holds a worktree it created', () => {
    const { repo, tmp } = makeRepo();
    const host = join(tmp, 'host');
    plainWorktree(repo, host, 'host-work');
    expect(cli(['--repo', host, 'worktree', join(tmp, 'sub')]).code).toBe(0);
    const result = cli(['--repo', repo, '--task', 'main-task', 'worktree', '--adopt', host]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`is still working in ${host}`);
  });

  test('solo start takes over a record a worktree command started on its own', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'fresh');
    expect(cli(['--repo', repo, 'worktree', path]).code).toBe(0);
    const started = cli(['--repo', repo, 'start', 'Ship the real change']);
    expect(started.stderr).not.toContain('Task exists');
    expect(started.code).toBe(0);
    const data = defaultRecord(repo);
    expect(data.goal).toBe('Ship the real change');
    expect(data.owned_worktrees.map((item) => item.path)).toEqual([path]);
    // A real record is never taken over.
    expect(cli(['--repo', repo, 'start', 'Another goal']).stderr).toContain('Task exists');
  });

  test("cleanup's no-record refusal keeps the --task it was given", () => {
    const { repo, tmp } = makeRepo();
    new Store(repo, 'named').start('Named task', []);
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    const result = cli([
      '--repo',
      repo,
      '--task',
      'named',
      'cleanup',
      path,
      '--preserved-ref',
      'plain-work',
    ]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`solo worktree --adopt ${shellQuote(path)} --task named`);
  });

  test('the still-working refusal gives a checkpoint command that runs', () => {
    const { repo, tmp } = makeRepo();
    const path = join(tmp, 'plain');
    plainWorktree(repo, path, 'plain-work');
    cli(['--repo', path, '--task', 'inside', 'start', 'Work in the host worktree']);
    const refused = cli(['--repo', repo, 'worktree', '--adopt', path]);
    expect(refused.code).toBe(2);
    const command = /`solo ([^`]*checkpoint finish[^`]*)`/.exec(refused.stderr)?.[1];
    expect(command).toBeDefined();
    const argv = runCommand(['sh', '-c', `printf '%s\\0' ${command}`])
      .stdout.toString()
      .split('\0')
      .filter(Boolean);
    expect(cli(argv).code).toBe(0);
    expect(cli(['--repo', repo, 'worktree', '--adopt', path]).code).toBe(0);
  });

  test('a stale owner entry points to re-adopting under that task', () => {
    const { repo, tmp } = makeRepo();
    const owner = new Store(repo, 'owner');
    owner.start('Own a worktree', []);
    const path = join(tmp, 'wt');
    createWorktree(owner, path, 'HEAD');
    git(repo, ['worktree', 'remove', path]);
    plainWorktree(repo, path, 'replacement');
    const result = cli(['--repo', repo, 'worktree', '--adopt', path]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`solo worktree --adopt ${shellQuote(path)} --task owner`);
  });

  test('an owner whose checkout is gone points to a checked git worktree remove', () => {
    const { repo, tmp } = makeRepo();
    const gone = join(tmp, 'gone');
    plainWorktree(repo, gone, 'gone-work');
    cli(['--repo', gone, '--task', 'lost', 'start', 'Work from a checkout that goes away']);
    const path = join(tmp, 'wt');
    expect(cli(['--repo', gone, '--task', 'lost', 'worktree', path]).code).toBe(0);
    git(repo, ['worktree', 'remove', gone]);
    const result = cli(['--repo', repo, 'worktree', '--adopt', path]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`checkout ${gone} is gone`);
    expect(result.stderr).toContain(`git worktree remove ${shellQuote(path)}`);
  });
});
