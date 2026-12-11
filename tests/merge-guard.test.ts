// The merge guard: in a Solo repo a shell command that names a gh merge is refused and sent to
// `solo merge` or `solo automerge`. It is a word check, so these tests cover what it catches, what
// it leaves alone, where it applies and how each host is answered; not shell forms.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { PLUGIN } from './package-rules.ts';

const HOOK = join(PLUGIN, 'hooks', 'pre-tool-use-merge-guard.mjs');

let dir = '';
let solo = '';
let other = '';

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'solo-guard-'));
  solo = join(dir, 'solo');
  other = join(dir, 'other');
  for (const repo of [solo, other]) {
    await mkdir(join(repo, 'nested'), { recursive: true });
    execFileSync('git', ['-C', repo, 'init', '-q']);
  }
  await writeFile(join(solo, 'solo-workflow.toml'), 'merge = "when-green"\n');
});
afterAll(() => rm(dir, { recursive: true, force: true }));

/** Runs the hook from `run` with Claude Code's PreToolUse input for a Bash command. */
function guard(command: string, cwd: string, run = dir, raw?: string, description = '') {
  const input =
    raw ??
    JSON.stringify({
      hook_event_name: 'PreToolUse',
      cwd,
      tool_name: 'Bash',
      tool_input: { command, description },
    });
  const proc = spawnSync(process.execPath, [HOOK], {
    cwd: run,
    env: process.env,
    input,
    encoding: 'utf8',
  });
  return { code: proc.status, out: proc.stdout };
}

const decision = (out: string) =>
  out ? JSON.parse(out).hookSpecificOutput.permissionDecision : 'none';

describe('merge guard hook', () => {
  test('applies in a repo whose settings are in .solo/', async () => {
    const moved = join(dir, 'moved');
    await mkdir(join(moved, '.solo'), { recursive: true });
    execFileSync('git', ['-C', moved, 'init', '-q']);
    await writeFile(join(moved, '.solo', 'config.toml'), 'merge = "when-green"\n');
    expect(decision(guard('gh pr merge 42 --squash', moved).out)).toBe('deny');
  });

  const merges = [
    'gh pr merge 42 --squash',
    'gh pr merge 42 --squash --admin',
    'gh pr merge --auto --squash',
    'gh pr merge 42 --squash --match-head-commit 0123456789abcdef0123456789abcdef01234567',
    'gh -R o/r pr merge 42',
    'gh pr --repo=o/r merge 42',
    'cd web && gh pr merge 42',
    "bash -lc 'gh pr merge 1 --squash'",
    'docker exec c sh -c "gh pr merge 1"',
    'gh api -X PUT repos/o/r/pulls/42/merge -f merge_method=squash',
    "gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'",
    "gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {}) { clientMutationId } }'",
    // The shell joins what quoting and backslashes split, and skips an alias for `\gh`.
    '\\gh pr merge 5',
    "g''h pr merge 5",
    "gh pr mer''ge 5",
    'gh pr "merge" 5',
    'gh "pr" merge 5',
    "gh pr $'merge' 5",
    'gh api -X PUT repos/o/r/pulls/{5..5}/merge',
    "gh api -X PUT repos/o/r/pulls/5/'merge'",
    // Any flags may come between `pr` and `merge`.
    'gh pr -ROwner/Repo merge 5',
    'gh pr -R=Owner/Repo merge 5',
    'gh pr -R a/b -R Owner/Repo merge 5',
    "gh pr -b 'a b' merge 5",
    `gh pr ${'-R a/b '.repeat(20)}merge 5`,
    'gh pr --subject "two words" merge 5',
  ];
  for (const command of merges) {
    test(`refuses and points at the helper: ${command}`, () => {
      const { code, out } = guard(command, solo);
      expect(code).toBe(0);
      expect(decision(out)).toBe('deny');
      const reason = JSON.parse(out).hookSpecificOutput.permissionDecisionReason;
      expect(reason).toContain('solo merge <pr>');
      expect(reason).toContain('solo automerge <pr>');
    });
  }

  const allowed = [
    'gh pr view 42 --json mergeable,mergedAt',
    'gh pr checks 42',
    'git merge origin/main',
    'git fetch && git merge --ff-only origin/main',
    'sh plugins/sidecut-solo/scripts/solo merge 42 --authorized',
    'solo automerge 42 --label automerge',
    'gh pr merge 42 --disable-auto',
    'gh pr edit 42 --add-label automerge',
    'gh pr create --title "merge the docs" --body-file body.md',
    "gh pr list --search 'merge'",
  ];
  for (const command of allowed) {
    test(`stays silent for: ${command}`, () => {
      expect(guard(command, solo)).toEqual({ code: 0, out: '' });
    });
  }

  // Codex may send the command as an argument list: an argument's spaces stay inside it.
  test('reads an argument list word by word', () => {
    const raw = (command: string[]) =>
      JSON.stringify({ hook_event_name: 'PreToolUse', cwd: solo, tool_input: { command } });
    for (const command of [
      ['gh', 'pr', 'merge', '5', '--body', 'x -R other/x'],
      ['bash', '-lc', 'gh pr merge 5'],
    ])
      expect(decision(guard('', solo, dir, raw(command)).out)).toBe('deny');
  });

  // A hook that times out lets the command run, so a long command must still be read quickly.
  test('reads a long command quickly', async () => {
    const { refusal } = await import(HOOK);
    const started = Date.now();
    expect(refusal(`echo ${'pr -a '.repeat(40_000)}; gh pr merge 5`, ['o/r'])).not.toBe('');
    expect(refusal(`gh pr -b 'a b' merge 5 -t ${'\\"'.repeat(100_000)}`, ['o/r'])).not.toBe('');
    expect(refusal(`gh ${'pr -R o/r '.repeat(20_000)}merge 5`, ['o/r'])).not.toBe('');
    expect(refusal(`"'${' '.repeat(100_000)} gh pr merge 5`, ['o/r'])).not.toBe('');
    expect(Date.now() - started).toBeLessThan(1000);
  });

  test('turning auto-merge off excuses only its own command, not one chained after it', () => {
    for (const command of [
      'gh pr merge 5 --disable-auto && gh pr merge 5 --squash --admin',
      'gh pr merge 5 --disable-auto; gh api -X PUT repos/o/r/pulls/5/merge',
    ])
      expect(decision(guard(command, solo).out)).toBe('deny');
  });

  // A merge in another repository isn't this one's to guard; one in this repo, by any spelling, is.
  test('lets a merge that names another repository through, and only that', async () => {
    const shop = join(dir, 'shop');
    await mkdir(join(shop, '.solo'), { recursive: true });
    execFileSync('git', ['-C', shop, 'init', '-q']);
    execFileSync('git', [
      '-C',
      shop,
      'remote',
      'add',
      'origin',
      'https://github.com/Acme/Shop.git',
    ]);
    execFileSync('git', ['-C', shop, 'remote', 'add', 'fork', 'https://github.com/me/shop-fork']);
    await writeFile(join(shop, '.solo', 'config.toml'), 'merge = "when-green"\n');
    for (const command of [
      'gh pr merge 7 --squash --repo acme/elsewhere',
      'gh pr merge 7 -R github.com/other/tool',
      'gh pr merge https://github.com/other/tool/pull/7 --squash -R other/tool',
      'gh pr merge 7 -dR other/tool',
      'gh pr merge 7 -R "other/tool" --squash --delete-branch',
      'gh api --method PUT /repos/other/tool/pulls/7/merge -f merge_method=squash',
      'gh api -X PUT repos/other/tool/pulls/7/merge',
    ])
      expect(guard(command, shop)).toEqual({ code: 0, out: '' });
    for (const command of [
      'gh pr merge 7',
      'gh pr merge 7 --repo Acme/Shop',
      'gh pr merge 7 --repo=me/shop-fork',
      'gh pr merge https://github.com/acme/shop/pull/7',
      'gh api -X PUT repos/acme/shop/pulls/7/merge',
      // Each merge in the command must name another repository.
      'gh pr merge 7 --repo other/tool && gh pr merge 8',
      // Text in quotes, such as a body, never names the target.
      'gh pr merge 7 --body "see https://github.com/other/tool/pull/1"',
      'gh pr merge 7 --auto --body "not --disable-auto"',
      // Every repository a merge names counts, not only the first.
      'gh pr merge 7 -R other/tool -R acme/shop',
      'gh pr merge https://github.com/acme/shop/pull/7 -R other/tool',
      // A `pr merge` needs its own -R, and gh takes a PR URL over -R wherever it sits.
      'gh pr merge 7 -b https://github.com/other/tool/pull/3',
      'gh pr merge https://github.com/other/tool/pull/7',
      'gh pr merge --squash https://github.com/acme/shop/pull/7 -R other/x',
      'gh pr merge "https://github.com/acme/shop/pull/7" -R other/x',
      // gh reads -R inside a group of short flags, and the last one wins.
      'gh pr merge 7 -R other/x -dRacme/shop',
      // Every REST merge path counts, quoted or not.
      'gh api -X PUT repos/acme/shop/pulls/7/merge -F note=https://github.com/other/tool/pull/1',
      'gh api -X PUT "repos/acme/shop/pulls/7/merge" -f title=repos/other/x/pulls/1/merge',
      // A merge only inside quotes is a command in a command, whatever follows it.
      'bash -c "gh pr merge 7" -R other/x',
      'gh pr \\\nmerge 7',
      // Only what gh would receive counts: not a comment, here-string or substitution.
      'gh pr merge 7 # -R other/x',
      'gh pr merge 7 <<< -Rother/x',
      'echo $(gh pr merge 7) -R other/x',
      // A value flag takes the next word, whatever it starts with.
      'gh pr merge 7 --subject -Rother/x',
      'gh pr merge 7 -t -Rother/x',
      // A PR URL on any host, in any case, is the PR.
      'gh pr merge https://GitHub.com/acme/shop/pull/7 -R other/x',
      'gh pr merge http://github.com:443/acme/shop/pull/7 -R other/x',
      // A REST merge only by repository name, on the default host.
      'gh api -X PUT repositories/123/pulls/7/merge -p -Rother/x',
      'gh api --hostname ghe.example -X PUT repos/other/tool/pulls/7/merge',
      'gh -R other/tool pr merge 7',
      // Quoting or flags before `merge` never make a merge of this repository pass.
      '\\gh pr merge 7 -R acme/shop',
      'gh pr -RAcme/Shop merge 7',
      'gh pr -R other/x -R acme/shop merge 7',
      "gh pr mer''ge 7",
      'gh pr merge 7 -R other/x --unknown',
      // Only a merge that is the whole command, run as plain gh, with no backslash or carriage return.
      'gh pr merge 5 -R other/x --body=a\\\n-t --repo=acme/shop',
      'gh pr merge 5 -R acme/shop -b x\\\r\n-R other/x',
      'gh() { command gh "$@" -R acme/shop; }; gh pr merge 5 -R other/x',
      'export PATH=/tmp/fakebin:$PATH; gh pr merge 5 -R other/x',
      'cd .. && gh pr merge 5 -R other/x',
      './gh pr merge 5 -R other/x',
      '/usr/local/bin/gh pr merge 5 -R other/x',
      // Turning auto-merge off is exempt only on its own, too.
      'gh() { command gh "$@" --disable-auto=false -s; }; gh pr merge 5 --disable-auto',
      'export PATH=/tmp/fake:$PATH; gh pr merge 5 --disable-auto',
      'gh pr merge 5 --disable-auto; gh pr merge 5 -R other/x',
      // A zsh glob or equals expansion can change the words gh gets.
      'gh pr merge -s -t ^zz -R other/x',
      'gh pr merge 5 -R =other/x',
      // The shell splits words only on spaces and tabs.
      'gh pr merge 7 -t x\r-R\rother/x',
      'gh pr merge 7 -t x\u00a0-R\u00a0other/x',
      // Turning auto-merge off is read the way gh reads it.
      'gh pr merge 7 --squash --disable-auto=false',
      'gh pr merge 7 --squash -t --disable-auto',
      "gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'",
    ])
      expect(decision(guard(command, shop).out)).toBe('deny');
    // A remote URL with a port names this repo too.
    const ported = join(dir, 'ported');
    await mkdir(join(ported, '.solo'), { recursive: true });
    execFileSync('git', ['-C', ported, 'init', '-q']);
    execFileSync('git', [
      '-C',
      ported,
      'remote',
      'add',
      'origin',
      'ssh://ssh.github.com:443/acme/port.git',
    ]);
    execFileSync('git', ['-C', ported, 'remote', 'add', 'fork', 'https://github.com/me/port-fork']);
    await writeFile(join(ported, '.solo', 'config.toml'), 'merge = "when-green"\n');
    expect(decision(guard('gh pr merge 7 -R acme/port', ported).out)).toBe('deny');
    // So does an scp-style remote with no user, such as an ssh alias.
    const aliased = join(dir, 'aliased');
    await mkdir(join(aliased, '.solo'), { recursive: true });
    execFileSync('git', ['-C', aliased, 'init', '-q']);
    execFileSync('git', ['-C', aliased, 'remote', 'add', 'origin', 'gh-alias:Acme/Alias.git']);
    execFileSync('git', [
      '-C',
      aliased,
      'remote',
      'add',
      'fork',
      'https://github.com/me/alias-fork',
    ]);
    await writeFile(join(aliased, '.solo', 'config.toml'), 'merge = "when-green"\n');
    expect(decision(guard('gh pr merge 7 -R acme/alias', aliased).out)).toBe('deny');
    // A one-letter ssh alias is a host too, outside Windows.
    execFileSync('git', ['-C', aliased, 'remote', 'add', 'short', 'g:Acme/Gee.git']);
    expect(decision(guard('gh pr merge 7 -R acme/gee', aliased).out)).toBe('deny');
    expect(decision(guard('gh pr merge 7 -R other/tool', aliased).out)).not.toBe('deny');
    // With no GitHub remote to compare against, every merge is refused.
    expect(decision(guard('gh pr merge 7 --repo other/tool', solo).out)).toBe('deny');
  });

  test('a message that mentions a gh merge is refused too, with the way round it', () => {
    const { out } = guard('git commit -m "Stop gh pr merge in hooks"', solo);
    expect(decision(out)).toBe('deny');
    expect(JSON.parse(out).hookSpecificOutput.permissionDecisionReason).toContain(
      'put that text in a file',
    );
  });

  test('ignores the description Claude writes for the command', () => {
    expect(guard('gh pr view 42', solo, dir, undefined, 'gh pr merge 42')).toEqual({
      code: 0,
      out: '',
    });
  });

  test('stays fast on a long command', () => {
    const started = performance.now();
    expect(guard(`echo ${'gh pr view 1; '.repeat(20_000)}`, solo)).toEqual({ code: 0, out: '' });
    expect(performance.now() - started).toBeLessThan(2000);
  });

  test('refuses from a nested directory, and stays silent outside a Solo repo', () => {
    expect(decision(guard('gh pr merge 1', join(solo, 'nested')).out)).toBe('deny');
    expect(guard('gh pr merge 1', other)).toEqual({ code: 0, out: '' });
    expect(guard('gh pr merge 1', dir)).toEqual({ code: 0, out: '' });
  });

  test('falls back to its own directory when the input has no usable cwd', () => {
    const raw = '{"tool_name":"Bash","tool_input":{"command":"gh pr merge 1"}}';
    expect(decision(guard('', '', solo, raw).out)).toBe('deny');
    expect(guard('', '', other, raw)).toEqual({ code: 0, out: '' });
  });

  test('stays silent on malformed input', () => {
    expect(guard('', '', solo, 'not json')).toEqual({ code: 0, out: '' });
  });

  test('answers Antigravity in its own shape, from the command and folder it names', () => {
    const raw = JSON.stringify({
      toolCall: { name: 'run_command', args: { CommandLine: 'gh pr merge 3', Cwd: solo } },
      conversationId: 'c1',
      workspacePaths: [other],
    });
    const { out } = guard('', '', dir, raw);
    expect(JSON.parse(out)).toMatchObject({ decision: 'deny' });
    expect(JSON.parse(out).reason).toContain('solo merge <pr>');
  });

  test('all three hosts register the merge guard and the turn guard', async () => {
    const claude = JSON.parse(await readFile(join(PLUGIN, '.claude-plugin/plugin.json'), 'utf8'));
    const codex = JSON.parse(await readFile(join(PLUGIN, '.codex-plugin/plugin.json'), 'utf8'));
    expect(claude.hooks).toBeUndefined();
    expect(codex.hooks).toBe('./hooks/codex-hooks.json');
    expect(existsSync(join(PLUGIN, 'plugin.json'))).toBe(false);
    const hooks = JSON.parse(await readFile(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8'));
    expect(Object.keys(hooks.hooks).sort()).toEqual([
      'PostToolUse',
      'PreCompact',
      'PreToolUse',
      'SessionStart',
      'Stop',
      'UserPromptSubmit',
    ]);
    const codexHooks = JSON.parse(await readFile(join(PLUGIN, 'hooks/codex-hooks.json'), 'utf8'));
    for (const event of ['PreToolUse', 'Stop', 'UserPromptSubmit'])
      expect(codexHooks.hooks[event]).toEqual(hooks.hooks[event]);
    const [group] = hooks.hooks.PreToolUse;
    expect(group.matcher).toBe('Bash');
    expect(group.hooks).toEqual([
      {
        type: 'command',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: the host fills this in, not JavaScript.
        command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/pre-tool-use-merge-guard.mjs"',
        timeout: 5,
      },
      {
        type: 'command',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: the host fills this in, not JavaScript.
        command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/pre-tool-use-git-hooks-guard.mjs"',
        timeout: 5,
      },
    ]);
    // Antigravity reads hooks.json at the plugin root and runs hooks from that folder.
    const antigravity = JSON.parse(await readFile(join(PLUGIN, 'hooks.json'), 'utf8'));
    expect(antigravity['merge-guard'].PreToolUse[0]).toMatchObject({ matcher: 'run_command' });
    expect(antigravity['merge-guard'].PreToolUse[0].hooks[0].command).toBe(
      'node ./hooks/pre-tool-use-merge-guard.mjs',
    );
    expect(antigravity['turn-guard'].Stop[0].command).toBe('node ./hooks/stop-turn-guard.mjs');
  });
});
