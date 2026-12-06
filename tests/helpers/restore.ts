// Runs a delete's restore command the way a person would paste it, and builds the expected text.
import { join } from 'node:path';
import { git } from '../../src/helper/git/git.ts';
import { runCommand } from '../process.ts';

/** The restore line for an `in-merged-pr` branch: fetch the PR head only when `sha` isn't here. */
export function fetchFirst(sha: string, source: string, pr: number, recreate: string): string {
  return `{ git cat-file -e '${sha}^{commit}' 2>/dev/null || git fetch '${source}' pull/${pr}/head; } && ${recreate}`;
}

/** The local restore line for `name` at `sha`, with the name quoted as one shell word. */
export function branchLine(name: string, sha: string): string {
  return `git branch '${name}' ${sha}`;
}

/** The remote restore line for `branch` at `sha` on `remote`. */
export function pushLine(remote: string, branch: string, sha: string): string {
  return `git push '${remote}' '${sha}:refs/heads/${branch}'`;
}

/** Runs `command` with `shell` in `repo`, with no GIT_* variable that could point git elsewhere. */
export function runRestore(repo: string, command: string, shell = ['sh']) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
  );
  const result = runCommand([...shell, '-c', command], { cwd: repo, env });
  return { code: result.status, stderr: result.stderr.toString() };
}

/** Drops every object no ref keeps, as `git gc` eventually does. */
export function prune(repo: string): void {
  git(repo, ['reflog', 'expire', '--expire=now', '--all']);
  git(repo, ['gc', '--prune=now', '--quiet']);
}

/**
 * Adds remote `name` at `https://github.com/<slug>.git`, served by a bare repo under `tmp`
 * through `insteadOf`, the way a GitHub remote is configured. Returns the bare repo's path.
 */
export function githubRemote(repo: string, tmp: string, name: string, slug: string): string {
  const bare = join(tmp, `${name}.git`);
  git(tmp, ['init', '--bare', '-q', '-b', 'main', bare]);
  const url = `https://github.com/${slug}.git`;
  git(repo, ['remote', 'add', name, url]);
  git(repo, ['config', `url.${bare}.insteadOf`, url]);
  return bare;
}
