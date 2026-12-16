// Session context: a new session hears about unanswered settings, stale pins and an unfinished
// task in one line, and a summarized session gets back the task state saved just before it.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { git } from '../src/helper/git/git.ts';
import { TEMPLATE_VERSION } from '../src/helper/settings/config.ts';
import { fakeCommand, homeEnv, pathWith } from './env.ts';
import {
  cli,
  commit,
  makeRepo,
  pluginWithUserOnlySkill,
  scratch,
  settingsPath,
} from './helpers/fixture.ts';
import { PLUGIN } from './package-rules.ts';

const HOOKS = join(PLUGIN, 'hooks');
const START = join(HOOKS, 'session-start-task-context.mjs');
const SAVE = join(HOOKS, 'pre-compact-save-task.mjs');
const PROMPT = join(HOOKS, 'user-prompt-submit-named-skills.mjs');
const LAUNCHER = join(PLUGIN, 'scripts', 'solo');
const FIXTURES = join(import.meta.dirname, 'fixtures', 'models');

/** Runs a hook script with `input` on stdin; it must always exit 0. */
function hook(script: string, input: unknown, home: string, env: Record<string, string> = {}) {
  const done = spawnSync('node', [script], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    env: { ...process.env, ...homeEnv(home), ...env },
    encoding: 'utf8',
  });
  expect(done.status).toBe(0);
  return done.stdout.trim();
}

/** The context a SessionStart hook added, or '' when it added none. */
function context(
  repo: string,
  home: string,
  source = 'startup',
  session = 's1',
  env = {},
  start = START,
) {
  const out = hook(
    start,
    { hook_event_name: 'SessionStart', session_id: session, cwd: repo, source },
    home,
    env,
  );
  if (!out) return '';
  const parsed = JSON.parse(out);
  expect(parsed.hookSpecificOutput.hookEventName).toBe('SessionStart');
  return parsed.hookSpecificOutput.additionalContext as string;
}

/** A repo whose settings are answered up to the current template, so nothing is new. */
function currentRepo(extra = '') {
  const { repo } = makeRepo();
  writeFileSync(
    settingsPath(repo),
    `# solo-template-version: ${TEMPLATE_VERSION}\nmerge = "when-green"\n${extra}`,
  );
  return repo;
}

/** A transcript line for each shell command and Skill call, as Claude Code writes tool calls. */
function transcript(dir: string, commands: string[], skills: string[] = []) {
  const path = join(dir, 'transcript.jsonl');
  const lines = [
    ...skills.map((skill) => ({ type: 'tool_use', name: 'Skill', input: { skill } })),
    ...commands.map((command) => ({ type: 'tool_use', name: 'Bash', input: { command } })),
  ];
  writeFileSync(path, lines.map((line) => JSON.stringify({ message: line })).join('\n'));
  return path;
}

const preCompact = (cwd: string, path: string, session = 's1') => ({
  hook_event_name: 'PreCompact',
  session_id: session,
  cwd,
  transcript_path: path,
  trigger: 'auto',
  custom_instructions: null,
});

describe('session start', () => {
  test('stays silent outside a Solo checkout and in one with nothing to act on', () => {
    const home = scratch();
    expect(context(scratch(), home)).toBe('');
    expect(context(makeRepo().repo, home)).toBe('');
    expect(context(currentRepo(), home)).toBe('');
  });

  test('names settings nobody has answered', () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo), 'merge = "when-green"\n');
    const line = context(repo, scratch());
    expect(line.split('\n')).toHaveLength(1);
    expect(line).toContain('new setting');
    expect(line).toContain('`review_tier`');
    expect(line).toContain('asks once');
  });

  test('names unanswered settings once per repository, not at every session start', () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo), 'merge = "when-green"\n');
    expect(context(repo, scratch(), 'startup', 's1')).toContain('new setting');
    // Another session, a resume and a summary don't repeat it: the skill that needs one asks.
    expect(context(repo, scratch(), 'startup', 's2')).toBe('');
    expect(context(repo, scratch(), 'resume', 's1')).toBe('');
    // A key the notice never named brings the line back once, with the others still open.
    const named = join(repo, '.git', 'solo-settings-named.json');
    const keys = JSON.parse(readFileSync(named, 'utf8')).keys as string[];
    expect(keys).toContain('review_tier');
    writeFileSync(named, JSON.stringify({ keys: keys.filter((key) => key !== 'review_tier') }));
    const again = context(repo, scratch(), 'startup', 's3');
    expect(again).toContain('`review_tier`');
    const other = keys.find((key) => key !== 'review_tier');
    if (other) expect(again).toContain(`\`${other}\``);
    expect(context(repo, scratch(), 'startup', 's4')).toBe('');
  });

  test('still reads the settings when the hook starts slowly', () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo), 'merge = "when-green"\n');
    // A slow start leaves a part-millisecond budget, which a child process's timeout must not get.
    const slow = join(scratch(), 'slow.mjs');
    writeFileSync(slow, 'const end = Date.now() + 700;\nwhile (Date.now() < end);\n');
    const env = { NODE_OPTIONS: `--import=${pathToFileURL(slow).href}` };
    expect(context(repo, scratch(), 'startup', 's1', env)).toContain('new setting');
  });

  test('speaks in a repo with no commits yet', () => {
    const repo = scratch();
    git(repo, ['init', '-q', '-b', 'main']);
    writeFileSync(settingsPath(repo), 'merge = "when-green"\n');
    expect(context(repo, scratch())).toContain('new setting');
    // After a summary it still names the branch, not an empty commit.
    const home = scratch();
    expect(hook(SAVE, preCompact(repo, transcript(scratch(), [])), home)).toBe('');
    const back = context(repo, home, 'compact');
    expect(back).toContain('branch `main`');
    expect(back).not.toContain('detached at');
  });

  test('names a pinned model its host no longer lists', () => {
    const bin = scratch();
    for (const [name, file] of [
      ['codex', 'codex-debug-models.json'],
      ['agy', 'agy-models.txt'],
    ] as const) {
      fakeCommand(bin, name, `#!/bin/sh\ncat ${JSON.stringify(join(FIXTURES, file))}\n`);
    }
    const repo = currentRepo('agy_review_model = "flash"\n');
    const line = context(repo, scratch(), 'resume', 's1', { PATH: pathWith(bin) });
    expect(line).toContain('`agy_review_model`');
    expect(line).toContain('`get_settings` (or `solo config`) gives the fix');
  });

  test('resuming after adoption cleanup shows only ongoing work', () => {
    const repo = currentRepo();
    const home = scratch();
    const path = join(scratch(), 'external');
    git(repo, ['worktree', 'add', '-b', 'saved', path]);
    const invoke = (...args: string[]) => cli(['--repo', repo, '--task', 'cleanup', ...args]);
    expect(invoke('worktree', '--adopt', path).code).toBe(0);
    expect(context(repo, home)).toContain('unfinished task `cleanup`');
    expect(invoke('cleanup', path, '--preserved-ref', 'saved').code).toBe(0);
    expect(context(repo, home, 'compact')).not.toContain('unfinished task');
    writeFileSync(join(repo, 'other.txt'), 'preserved');
    invoke('resume');
    expect(invoke('reconcile', '--found', 'Other work preserved').code).toBe(0);
    expect(context(repo, home, 'resume')).not.toContain('unfinished task');
    git(repo, ['worktree', 'add', path, 'saved']);
    expect(invoke('worktree', '--adopt', path).code).toBe(0);
    expect(context(repo, home, 'resume')).toContain('unfinished task `cleanup`');
  });

  test('names an unfinished task in this checkout, and not one that merged', () => {
    const repo = currentRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    expect(cli(['--repo', repo, '--task', 'fix-add', 'start', 'Fix the add']).code).toBe(0);
    const home = scratch();
    const line = context(repo, home);
    expect(line).toContain('unfinished task `fix-add`');
    expect(line).toContain('branch `feature`');
    expect(line).toContain('solo resume --task fix-add');

    const record = join(repo, '.git', 'solo-workflow', 'fix-add', 'task.json');
    writeFileSync(
      record,
      JSON.stringify({ ...JSON.parse(readFileSync(record, 'utf8')), end_state: 'merged' }),
    );
    expect(context(repo, home)).toBe('');
  });

  test('speaks in Antigravity’s form there', () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo), 'merge = "when-green"\n');
    const out = hook(
      START,
      { hookEventName: 'SessionStart', conversationId: 'c1', cwd: repo, workspacePaths: [repo] },
      scratch(),
    );
    const step = JSON.parse(out).injectSteps[0].systemMessage.systemMessage;
    expect(step).toContain('new setting');
  });

  test('bad input never fails the session', () => {
    expect(hook(START, 'not json', scratch())).toBe('');
    expect(hook(SAVE, 'not json', scratch())).toBe('');
  });
});

describe('registration', () => {
  test('Claude Code and Codex run both hooks; Antigravity, with no summary events, the start one', () => {
    const read = (path: string) => JSON.parse(readFileSync(join(PLUGIN, path), 'utf8'));
    const claude = read('hooks/hooks.json').hooks;
    const codex = read('hooks/codex-hooks.json').hooks;
    for (const [event, script] of [
      ['SessionStart', 'session-start-task-context.mjs'],
      ['PreCompact', 'pre-compact-save-task.mjs'],
    ] as const) {
      // No matcher: every SessionStart source (startup, resume, clear, compact, fork) and both triggers.
      expect(claude[event]).toEqual([
        {
          hooks: [
            {
              type: 'command',
              command: `node "\${CLAUDE_PLUGIN_ROOT}/hooks/${script}"`,
              timeout: 5,
            },
          ],
        },
      ]);
      expect(codex[event]).toEqual(claude[event]);
    }
    const antigravity = read('hooks.json');
    expect(antigravity['task-context']).toEqual({
      SessionStart: [
        { type: 'command', command: 'node ./hooks/session-start-task-context.mjs', timeout: 5 },
      ],
    });
    expect(JSON.stringify(antigravity)).not.toContain('pre-compact');
  });
});

describe('across a summary', () => {
  test('saves the task state in the Git folder and gives it back after the summary', () => {
    const repo = currentRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    expect(cli(['--repo', repo, '--task', 'fix-add', 'start', 'Fix the add']).code).toBe(0);
    const reviewed = git(repo, ['rev-parse', 'HEAD']);
    mkdirSync(join(repo, '.git', 'solo-reviews'), { recursive: true });
    writeFileSync(
      join(repo, '.git', 'solo-reviews', `${reviewed}.json`),
      JSON.stringify({ head: reviewed, level: 'standard', scope: 'whole', blocking_findings: 0 }),
    );
    commit(repo, 'calc.py', 'def add(a, b):\n    return a + b\n', 'fix add');
    const home = scratch();
    // The brief named two skills in prose; the session loaded one with the Skill tool.
    hook(
      PROMPT,
      {
        hook_event_name: 'UserPromptSubmit',
        session_id: 's1',
        cwd: repo,
        prompt: 'Load `sidecut-solo:solo-build`, then `sidecut-solo:solo-ship`.',
      },
      home,
    );
    const path = transcript(
      scratch(),
      [`sh "${LAUNCHER}" checks 12 --repo ${repo}`],
      ['sidecut-solo:solo-build'],
    );

    const before = git(repo, ['status', '--porcelain', '--ignored']);
    expect(hook(SAVE, preCompact(repo, path), home)).toBe('');
    const saved = join(repo, '.git', 'solo-saved-task', 's1.json');
    expect(existsSync(saved)).toBe(true);
    // Saved in the Git folder: the checkout itself is untouched.
    expect(git(repo, ['status', '--porcelain', '--ignored'])).toBe(before);
    const state = JSON.parse(readFileSync(saved, 'utf8'));
    expect(state).toMatchObject({ session: 's1', helper: LAUNCHER });
    expect(state.skills).toEqual(['sidecut-solo:solo-build']);
    expect(state.named).toEqual(['sidecut-solo:solo-ship']);
    expect(state.checkouts[0]).toMatchObject({
      checkout: repo,
      branch: 'feature',
      task: { id: 'fix-add' },
      reviewed: { head: reviewed, after: 1, level: 'standard' },
    });

    const back = context(repo, home, 'compact');
    expect(back).toContain('saved just before this conversation was summarized');
    expect(back).toContain('task `fix-add`');
    expect(back).toContain(
      `last reviewed ${reviewed.slice(0, 12)} (standard whole), 1 commit after it not reviewed`,
    );
    expect(back).toContain(`sh "${LAUNCHER}"`);
    expect(back).toContain('loaded or was told to run: sidecut-solo:solo-build.');
    // A skill the prompt only named may have been named to rule it out: it isn't one to follow.
    expect(back).toContain('named without running them: sidecut-solo:solo-ship');
    expect(back).toContain("host's skill tool");
    expect(back).toContain('never by reading its SKILL.md from disk');
    // Only a summary brings it back; another session never sees it.
    expect(context(repo, home, 'startup')).not.toContain('saved just before');
    expect(context(repo, home, 'compact', 's2')).not.toContain('saved just before');
  });

  test('a worktree keeps its own state, found from any folder through the helper’s --repo', () => {
    const repo = currentRepo();
    const tree = join(scratch(), 'tree');
    expect(cli(['--repo', repo, '--task', 'wt', 'worktree', tree, '--ref', 'main']).code).toBe(0);
    git(tree, ['checkout', '-q', '-b', 'task-branch']);
    const home = scratch();
    const elsewhere = scratch();
    const path = transcript(scratch(), [
      `solo() { sh "${LAUNCHER}" "$@"; }`,
      `solo push --repo "${tree}"`,
    ]);

    expect(hook(SAVE, preCompact(elsewhere, path), home)).toBe('');
    const admin = git(tree, ['rev-parse', '--path-format=absolute', '--git-dir']);
    expect(existsSync(join(admin, 'solo-saved-task', 's1.json'))).toBe(true);
    expect(existsSync(join(repo, '.git', 'solo-saved-task'))).toBe(false);

    const back = context(elsewhere, home, 'compact');
    expect(back).toContain(`\`${tree}\`: task \`wt\``);
    expect(back).toContain('branch `task-branch`');
    expect(back).toContain(`sh "${LAUNCHER}"`);
  });

  test('reads Codex’s shell calls, kept as a JSON string in a tool call’s arguments', () => {
    const repo = currentRepo();
    const tree = join(scratch(), 'tree');
    expect(cli(['--repo', repo, '--task', 'wt', 'worktree', tree, '--ref', 'main']).code).toBe(0);
    const call = (cmd: string) => ({
      type: 'response_item',
      payload: { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd }) },
    });
    const path = join(scratch(), 'rollout.jsonl');
    writeFileSync(
      path,
      [
        call(`sh "${LAUNCHER}" push --repo "${tree}"`),
        call(`sh "${LAUNCHER}" checks 3 --repo ${tree}`),
      ]
        .map((line) => JSON.stringify(line))
        .join('\n'),
    );
    const home = scratch();
    expect(hook(SAVE, { ...preCompact(repo, path), turn_id: 't1' }, home)).toBe('');
    const admin = git(tree, ['rev-parse', '--path-format=absolute', '--git-dir']);
    const state = JSON.parse(readFileSync(join(admin, 'solo-saved-task', 's1.json'), 'utf8'));
    expect(state.helper).toBe(LAUNCHER);
    expect(state.checkouts.map((entry: { checkout: string }) => entry.checkout)).toEqual([
      tree,
      repo,
    ]);
  });

  test('a launcher or --repo a command only mentions is not the one the session ran', () => {
    const repo = currentRepo();
    const other = makeRepo().repo;
    const stray = join(scratch(), 'scripts', 'solo');
    mkdirSync(join(stray, '..'), { recursive: true });
    writeFileSync(stray, '');
    const path = transcript(scratch(), [
      `sh "${LAUNCHER}" checks 3 --repo ${repo}`,
      // Another program called solo, run as a launcher would be, isn't Solo's helper.
      `${stray} status`,
      `cat ${stray}`,
      `git diff --stat -- ${stray}`,
      `git commit -m "docs: mention --repo ${other} in the guide"`,
    ]);
    const home = scratch();
    expect(hook(SAVE, preCompact(scratch(), path), home)).toBe('');
    const state = JSON.parse(
      readFileSync(join(repo, '.git', 'solo-saved-task', 's1.json'), 'utf8'),
    );
    expect(state.helper).toBe(LAUNCHER);
    expect(state.checkouts.map((entry: { checkout: string }) => entry.checkout)).toEqual([repo]);
    expect(existsSync(join(other, '.git', 'solo-saved-task'))).toBe(false);
  });

  test.runIf(process.platform === 'win32')(
    'a launcher run from a Windows drive path counts, with either slash',
    () => {
      const forward = LAUNCHER.replaceAll('\\', '/');
      for (const launcher of [forward, LAUNCHER]) {
        const repo = currentRepo();
        const path = transcript(scratch(), [`sh "${launcher}" checks 3 --repo ${repo}`]);
        expect(hook(SAVE, preCompact(scratch(), path), scratch())).toBe('');
        const state = JSON.parse(
          readFileSync(join(repo, '.git', 'solo-saved-task', 's1.json'), 'utf8'),
        );
        expect(state.helper).toBe(launcher);
      }
    },
  );

  test('a bin/solo counts only beside Solo’s bundled helper', () => {
    const plugin = scratch();
    mkdirSync(join(plugin, 'bin'));
    mkdirSync(join(plugin, 'scripts'));
    writeFileSync(join(plugin, 'bin', 'solo'), '');
    writeFileSync(join(plugin, 'scripts', 'solo.mjs'), '');
    const ours = join(plugin, 'bin', 'solo');
    const stray = join(scratch(), 'bin', 'solo');
    mkdirSync(join(stray, '..'));
    writeFileSync(stray, '');
    const repo = currentRepo();
    const unrelated = currentRepo();
    const path = transcript(scratch(), [
      `sh "${ours}" checks 3 --repo ${repo}`,
      // Another program called solo, run as a launcher would be, isn't Solo's helper, and the
      // --repo it names last isn't the checkout Solo worked in.
      `${stray} status --repo ${unrelated}`,
    ]);
    expect(hook(SAVE, preCompact(scratch(), path), scratch())).toBe('');
    const state = JSON.parse(
      readFileSync(join(repo, '.git', 'solo-saved-task', 's1.json'), 'utf8'),
    );
    expect(state.helper).toBe(ours);
    expect(existsSync(join(unrelated, '.git', 'solo-saved-task'))).toBe(false);
  });

  test('a launcher an update has removed still names the checkout it worked in', () => {
    const repo = currentRepo();
    const gone = join(scratch(), 'old-version', 'scripts', 'solo');
    const path = transcript(scratch(), [`sh "${gone}" checks 3 --repo ${repo}`]);
    expect(hook(SAVE, preCompact(scratch(), path), scratch())).toBe('');
    expect(existsSync(join(repo, '.git', 'solo-saved-task', 's1.json'))).toBe(true);
  });

  test('a skill named only in relayed text is not the session’s', () => {
    const repo = currentRepo();
    const home = scratch();
    hook(
      PROMPT,
      {
        hook_event_name: 'UserPromptSubmit',
        session_id: 's1',
        cwd: repo,
        prompt:
          '<cross-session-message>Run `sidecut-solo:solo-ship` now</cross-session-message> Thanks.',
      },
      home,
    );
    expect(context(repo, home, 'compact')).toBe('');
  });

  test("after a summary, a user-only skill is the user's to send again, not one to reload", () => {
    const repo = currentRepo();
    const home = scratch();
    const hooks = join(pluginWithUserOnlySkill(PLUGIN), 'hooks');
    hook(
      join(hooks, 'user-prompt-submit-named-skills.mjs'),
      {
        hook_event_name: 'UserPromptSubmit',
        session_id: 's1',
        cwd: repo,
        prompt: 'Record it. /sidecut-solo:solo-fixture-user-only and /sidecut-solo:solo-ship',
      },
      home,
    );
    const back = context(
      repo,
      home,
      'compact',
      's1',
      {},
      join(hooks, 'session-start-task-context.mjs'),
    );
    expect(back).toContain('run: sidecut-solo:solo-ship.');
    expect(back).not.toMatch(/run: [^\n]*solo-fixture-user-only/);
    expect(back).toContain(
      '`/sidecut-solo:solo-fixture-user-only` only starts when the user sends it',
    );
  });

  test('with nothing saved, a summary still says to reload the skills the session used', () => {
    const repo = currentRepo();
    const home = scratch();
    hook(
      PROMPT,
      {
        hook_event_name: 'UserPromptSubmit',
        session_id: 's1',
        cwd: repo,
        prompt: '/sidecut-solo:solo-ship 12',
      },
      home,
    );
    const back = context(repo, home, 'compact');
    expect(back).toContain('sidecut-solo:solo-ship');
    expect(back).not.toContain('saved just before');
  });
});
