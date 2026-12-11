// What the shell guards share: reading the command a host is about to run, telling whether it runs
// in a repo with Solo settings, and refusing it in that host's words. Claude Code and Codex send the
// command as tool_input; Antigravity as toolCall.args.
import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const gitOut = (dir, args) =>
  execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 1000,
  }).trim();

/** Whether the checkout holding `dir` has Solo settings. */
export function soloRepo(dir) {
  try {
    const top = gitOut(dir, ['rev-parse', '--show-toplevel']);
    // An unmoved solo-workflow.toml (before 0.49.0) still marks a Solo repo, so the guards hold.
    return ['.solo/config.toml', 'solo-workflow.toml'].some((file) => existsSync(join(top, file)));
  } catch {
    return false;
  }
}

const isDir = (path) => {
  try {
    return typeof path === 'string' && statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/** `value` as one shell word. */
function shellWord(value) {
  const text = String(value);
  return /^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`;
}

/**
 * `text` with the shell's quoting and backslash escapes removed, so `\gh`, `g''h`, `"merge"` and
 * `$'merge'` read as the words the shell runs. For finding words only: it loses word boundaries.
 */
export function unquoted(text) {
  return String(text)
    .replace(/\$(?=['"])/g, '')
    .replace(/[\\'"]/g, '');
}

/** The shell command, its folder and whether Antigravity sent it, or null for unreadable input. */
export async function readCommand() {
  let data;
  try {
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    data = JSON.parse(input);
  } catch {
    return null;
  }
  const antigravity = Boolean(data?.toolCall);
  const raw = antigravity
    ? data.toolCall.args?.CommandLine
    : (data?.tool_input?.command ?? data?.tool_input?.cmd);
  // An argument list is joined with each item quoted, so an argument's spaces stay inside it.
  const command = Array.isArray(raw) ? raw.map(shellWord).join(' ') : raw;
  const cwd = [antigravity ? data.toolCall.args?.Cwd : data?.cwd, ...(data?.workspacePaths ?? [])]
    .concat(process.cwd())
    .find(isDir);
  return { command: typeof command === 'string' ? command : '', cwd, antigravity };
}

/** Refuses the command with `reason`, in the shape the host reads. */
export function deny(reason, antigravity) {
  process.stdout.write(
    `${JSON.stringify(
      antigravity
        ? { decision: 'deny', reason }
        : {
            hookSpecificOutput: {
              hookEventName: 'PreToolUse',
              permissionDecision: 'deny',
              permissionDecisionReason: reason,
            },
          },
    )}\n`,
  );
}
