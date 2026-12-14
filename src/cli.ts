import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import manifest from '../plugins/sidecut-solo/.claude-plugin/plugin.json' with { type: 'json' };
import { summary } from './summary.ts';

const version = manifest.version;
const edition = manifest.name;
const help = `solo COMMAND [--repo PATH] [--json]
status       Local branch, commit, file changes and worktrees
inventory    Full local Git inventory
config       Resolved Solo settings
doctor       Runtime, command location, Git and settings diagnostics
checks PR    Read required checks from GitHub for a numeric pull request
help         Show usage
version      Show installed edition and version
Only checks contacts GitHub. Checks do not authorize a merge.
Exit 0 for a completed read, 1 for unavailable data, 2 for invalid arguments.`;
const raw = process.argv.slice(2);
const json = raw.includes('--json');

function fail(error: string, code = 1): never {
  console.error(json ? JSON.stringify({ edition, version, error }) : error);
  process.exit(code);
}

function main() {
  let path: string | undefined;
  let formatted = false;
  const args: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const arg = raw[i];
    if (arg === undefined) continue;
    if (arg === '--repo' && !path) {
      path = raw[++i];
      if (!path || path.startsWith('-')) fail('Expected a checkout path', 2);
    } else if (arg === '--json' && !formatted) formatted = true;
    else args.push(arg);
  }
  const cmd = args[0] ?? 'help';
  if (args.length > (cmd === 'checks' ? 2 : 1)) fail('Unexpected arguments', 2);
  if (['help', '--help', '-h'].includes(cmd))
    return console.log(json ? JSON.stringify({ help }) : help);
  if (['version', '--version'].includes(cmd))
    return console.log(json ? JSON.stringify({ edition, version }) : `${edition} ${version}`);
  if (!['status', 'inventory', 'config', 'doctor', 'checks'].includes(cmd))
    fail('Unsupported command. See solo help.', 2);
  if (cmd === 'checks' && !/^[1-9]\d*$/.test(args[1] ?? '')) fail('Expected a numeric PR', 2);

  const repo = realpathSync(resolve(path ?? process.cwd()));
  const base = dirname(realpathSync(process.argv[1] ?? process.execPath));
  const identity = JSON.parse(readFileSync(join(base, '.codex-plugin', 'plugin.json'), 'utf8'));
  if (identity.name !== edition || identity.version !== version)
    fail('Incompatible staged edition or version');
  if (!existsSync(join(base, 'assets/settings/config.template.toml')))
    fail('Missing staged settings template');
  const helper = join(base, 'scripts', 'solo.mjs');
  if (!existsSync(helper)) fail('Missing staged helper files beside the executable');

  const env = {
    ...process.env,
    SOLO_CLI_LOCAL: '1',
    NoDefaultCurrentDirectoryInExePath: '1',
    GIT_TERMINAL_PROMPT: '0',
    GH_PROMPT_DISABLED: '1',
  };
  const run = (bin: string, argv: string[]) =>
    spawnSync(bin, argv, {
      cwd: base,
      env,
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 16777216,
    });

  const action = cmd === 'status' ? 'inventory' : cmd === 'doctor' ? 'config' : cmd;
  const result = run(process.execPath, [helper, '--repo', repo, action, ...args.slice(1)]);
  if (result.error) fail(`Helper launch failed: ${(result.error as NodeJS.ErrnoException).code}`);
  if (result.status !== 0)
    fail(
      cmd === 'checks'
        ? 'Checks unavailable. Verify settings and GitHub access.'
        : `Read refused or unavailable (helper exit ${result.status}). Check the repository and installation.`,
    );

  const data = JSON.parse(result.stdout);
  const runtime = `Node ${process.versions.node}`;
  if (cmd === 'doctor') {
    const git = run('git', ['--version']).status === 0;
    const problems = data.problems?.length ?? 0;
    console.log(
      JSON.stringify(
        {
          edition,
          version,
          repo,
          runtime,
          command: process.argv[1] ?? process.execPath,
          git,
          problems,
          setup_needed: data.setup_needed,
        },
        null,
        json ? 0 : 2,
      ),
    );
    if (!git || problems) process.exitCode = 1;
    return;
  }
  if (cmd !== 'status') return console.log(JSON.stringify(data, null, json ? 0 : 2));
  const s = summary(data, data.root, runtime);
  console.log(
    json
      ? JSON.stringify(s)
      : [
          s.repo,
          `${s.branch} ${s.head}`,
          `${s.changes} changes, ${s.branches} branches, ${s.worktrees} worktrees`,
          ...s.changedFiles,
          ...s.warnings,
        ].join('\n'),
  );
}

try {
  main();
} catch {
  fail('Cannot read the checkout or helper output.');
}
