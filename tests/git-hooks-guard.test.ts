// The Git hooks guard: in a Solo repo a shell command that would skip Git hooks is refused. It is a
// word check, so these tests cover what it catches, what it leaves alone, where it applies and how
// each host is answered.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { PLUGIN } from './package-rules.ts';

const HOOK = join(PLUGIN, 'hooks', 'pre-tool-use-git-hooks-guard.mjs');

let dir = '';
let solo = '';
let other = '';

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'solo-hooks-guard-'));
  solo = join(dir, 'solo');
  other = join(dir, 'other');
  for (const repo of [solo, other]) {
    await mkdir(join(repo, '.solo'), { recursive: true });
    execFileSync('git', ['-C', repo, 'init', '-q']);
  }
  await writeFile(join(solo, '.solo', 'config.toml'), 'merge = "when-green"\n');
});
afterAll(() => rm(dir, { recursive: true, force: true }));

function guard(command: string, cwd: string, antigravity = false) {
  const input = antigravity
    ? JSON.stringify({
        toolCall: { name: 'run_command', args: { CommandLine: command, Cwd: cwd } },
      })
    : JSON.stringify({
        hook_event_name: 'PreToolUse',
        cwd,
        tool_name: 'Bash',
        tool_input: { command },
      });
  const proc = spawnSync(process.execPath, [HOOK], { cwd: dir, input, encoding: 'utf8' });
  return proc.stdout;
}

const denied = (out: string) =>
  out ? (JSON.parse(out).hookSpecificOutput?.permissionDecision ?? JSON.parse(out).decision) : '';

describe('git hooks guard', () => {
  test('refuses every way of skipping hooks', () => {
    for (const command of [
      'git commit --no-verify -m "wip"',
      // Quoting split across a word still reaches git whole.
      "git commit --no-'verify' -m wip",
      'git commit "--no-verify" -m wip',
      'git commit -nm wip',
      'git commit -am wip -n',
      'git push --no-verify origin HEAD',
      'cd sub && git merge --no-verify main',
      'LEFTHOOK=0 git commit -m wip',
      'HUSKY=0 git push',
      'git config core.hooksPath /dev/null',
      'git config --local core.hooksPath .nohooks',
      'git config --unset core.hooksPath',
      'git -c core.hooksPath=/dev/null commit -m wip',
      'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=x git commit -m wip',
      'git \\\ncommit -n -m wip',
      'git commit --no-veri -m wip',
      'git push --no-verif',
      'git -C sub commit -n -m wip',
      'SKIP=lint git commit -m wip',
      'export HUSKY=0; git commit -m wip',
      'npx lefthook uninstall',
      'git config --unset-all core.hooksPath',
    ])
      expect(denied(guard(command, solo)), command).toBe('deny');
  });

  test('leaves ordinary git and reading the setting alone', () => {
    for (const command of [
      'git commit -m "wip"',
      'git commit --amend --no-edit',
      'git push -n origin HEAD',
      'git log -n 5',
      'git config core.hooksPath',
      'git config --get core.hooksPath',
      'git -C ../app config --show-origin core.hooksPath',
      'rg -n core.hooksPath src',
      'grep -rn "core.hooksPath" docs',
      'git merge --no-verify-signatures main',
      'git log --grep commit -n 5',
      'git commit-tree -n HEAD^{tree}',
      'npm run check',
    ])
      expect(guard(command, solo), command).toBe('');
  });

  test('applies only in a repo with Solo settings', () => {
    expect(guard('git commit --no-verify -m wip', other)).toBe('');
  });

  test('answers Antigravity in its own shape', () => {
    expect(JSON.parse(guard('git commit --no-verify -m wip', solo, true))).toMatchObject({
      decision: 'deny',
    });
  });

  test('is registered for every host', async () => {
    for (const file of ['hooks/hooks.json', 'hooks/codex-hooks.json']) {
      const hooks = JSON.parse(await readFile(join(PLUGIN, file), 'utf8'));
      expect(
        hooks.hooks.PreToolUse[0].hooks.map((hook: { command: string }) => hook.command),
      ).toContain(
        // biome-ignore lint/suspicious/noTemplateCurlyInString: the host fills this in, not JavaScript.
        'node "${CLAUDE_PLUGIN_ROOT}/hooks/pre-tool-use-git-hooks-guard.mjs"',
      );
    }
    const antigravity = JSON.parse(await readFile(join(PLUGIN, 'hooks.json'), 'utf8'));
    expect(antigravity['git-hooks-guard'].PreToolUse[0]).toMatchObject({ matcher: 'run_command' });
    expect(antigravity['git-hooks-guard'].PreToolUse[0].hooks[0].command).toBe(
      'node ./hooks/pre-tool-use-git-hooks-guard.mjs',
    );
  });
});
