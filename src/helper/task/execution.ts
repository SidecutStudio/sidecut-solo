// Bounded commands with intent recorded before execution and no blind replay.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { delimiter, extname, join, resolve } from 'node:path';
import { inventory, WorkflowError } from '../git/git.ts';
import { type Action, now, type Store } from './state.ts';

const KEEP = 20_000;

function tail(chunks: Buffer[]): string {
  return Buffer.concat(chunks).subarray(-80_000).toString('utf8').slice(-KEEP);
}

type Outcome = { code: number | null; stdout: string; stderr: string; timedOut: boolean };

const WINDOWS = process.platform === 'win32';

/** Stops a command and every process it started. */
function stopTree(child: ChildProcess): void {
  try {
    if (!WINDOWS) process.kill(-(child.pid as number), 'SIGKILL');
    // Windows has no process groups; taskkill /T follows the tree of processes the command started.
    // Only while the command runs: Windows reuses an ended process's id for an unrelated one.
    else if (child.exitCode === null && child.signalCode === null)
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        timeout: 10_000,
      });
  } catch {}
}

/** The file Windows would start for a command: a path as given, or a name on PATH, with PATHEXT. */
function findOnWindows(command: string, cwd: string): string | undefined {
  // Like Windows itself: a name with an extension is the file; one without tries each of PATHEXT, so
  // npm finds npm.cmd and not the sh script npm ships beside it.
  const exts = extname(command) ? [''] : (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';');
  const dirs = /[\\/]/.test(command) ? [''] : (process.env.PATH ?? '').split(delimiter);
  for (const dir of dirs)
    for (const ext of exts) {
      // A path is looked up where the command runs, not where the helper started.
      const path = dir ? join(dir, command + ext) : resolve(cwd, command + ext);
      try {
        if (existsSync(path) && statSync(path).isFile()) return path;
      } catch {}
    }
  return undefined;
}

/**
 * Quotes one word for cmd.exe and the program's own parser: quotes doubled, and backslashes before a
 * quote or at the end doubled so they stay backslashes. Words cmd.exe would change are refused first.
 */
const cmdQuote = (word: string) =>
  /^[\w./:\\=@,+-]+$/.test(word)
    ? word
    : `"${word.replace(/(\\*)"/g, '$1$1""').replace(/(\\+)$/, '$1$1')}"`;

/**
 * cmd.exe expands %NAME% even in quotes and ends the command at a line break, so those can't pass, in an argument
 * or in the path of the .cmd file itself.
 */
function cmdSafe(argv: string[], cwd: string) {
  const found = WINDOWS ? findOnWindows(argv[0] ?? '', cwd) : undefined;
  if (
    found &&
    /\.(?:cmd|bat)$/i.test(found) &&
    [found, ...argv].some((word) => /[%\r\n]/.test(word))
  )
    throw new WorkflowError(
      `${argv[0]} runs through cmd.exe on Windows, which can't pass %, or a line break, in an argument or in the path of ${found} unchanged`,
    );
}

/**
 * How to start argv. On Windows, npm, npx and other .cmd or .bat shims only start through cmd.exe,
 * so those go through it; everything else starts directly, as on macOS and Linux.
 */
function startable(argv: string[], cwd: string): { file: string; args: string[]; shell: boolean } {
  const [command = '', ...args] = argv;
  if (!WINDOWS) return { file: command, args, shell: false };
  const found = findOnWindows(command, cwd);
  if (found && /\.(?:cmd|bat)$/i.test(found))
    return { file: [found, ...args].map(cmdQuote).join(' '), args: [], shell: true };
  return { file: command, args, shell: false };
}

/**
 * Runs argv in its own process group (on Windows, its own process tree) so a timeout stops every
 * descendant before effects are snapshotted. Pipes inherited by descendants keep the command
 * pending until they close.
 */
function execute(argv: string[], cwd: string, timeoutMs: number): Promise<Outcome> {
  return new Promise((done, fail) => {
    const { file, args, shell } = startable(argv, cwd);
    const child = spawn(file, args, {
      cwd,
      shell,
      // Detached on Windows would open a console window instead of making a group.
      detached: !WINDOWS,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    // Bound memory by bytes: only the last 80KB of each stream is ever reported.
    const keep = (target: Buffer[]) => {
      let size = 0;
      return (chunk: Buffer) => {
        target.push(chunk);
        size += chunk.length;
        while (target.length > 1 && size - (target[0] as Buffer).length >= 80_000) {
          size -= (target.shift() as Buffer).length;
        }
      };
    };
    child.stdout.on('data', keep(out));
    child.stderr.on('data', keep(err));
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      stopTree(child);
      // A descendant that left the process group may still hold the pipes; stop waiting on them.
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      done({ code: null, stdout: tail(out), stderr: tail(err), timedOut });
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      fail(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (!timedOut) done({ code, stdout: tail(out), stderr: tail(err), timedOut });
    });
  });
}

export async function run(store: Store, key: string, argv: string[], timeout = 120) {
  if (!argv.length || !(timeout >= 1 && timeout <= 900) || !key.trim()) {
    throw new WorkflowError('Command, action key and timeout of 1–900 seconds required');
  }
  cmdSafe(argv, store.repo);
  const signature = createHash('sha256').update(JSON.stringify(argv)).digest('hex');
  return store.writerAsync(async () => {
    const data = store.load();
    const intent = data.merge_intent?.status ?? '';
    if (
      data.end_state === 'needs_reconciliation' ||
      intent === 'started' ||
      intent === 'uncertain'
    ) {
      throw new WorkflowError('Reconcile changed state and uncertain actions before execution');
    }
    const previous = data.actions[key];
    if (previous) {
      if (previous.signature !== signature) {
        throw new WorkflowError('Action ID reused for a different command');
      }
      if (previous.status === 'started') {
        throw new WorkflowError('Uncertain action; inspect effects, never replay automatically');
      }
      return { ...previous, replayed: false, cached: true };
    }
    const actual = inventory(store.repo);
    if (actual.fingerprint !== data.snapshot.fingerprint) {
      throw new WorkflowError('Working state changed; resume and checkpoint before execution');
    }
    const action: Action = {
      signature,
      argv,
      status: 'started',
      started_at: now(),
      before: actual,
    };
    data.actions[key] = action;
    store.save(data);
    try {
      const outcome = await execute(argv, store.repo, timeout * 1000);
      if (outcome.timedOut) {
        Object.assign(action, { status: 'uncertain', error: 'TimeoutExpired' });
        data.end_state = 'needs_reconciliation';
      } else {
        Object.assign(action, {
          status: outcome.code === 0 ? 'passed' : 'failed',
          returncode: outcome.code,
          stdout: outcome.stdout,
          stderr: outcome.stderr,
        });
      }
    } catch (error) {
      Object.assign(action, { status: 'uncertain', error: (error as Error).name || 'OSError' });
      data.end_state = 'needs_reconciliation';
    }
    action.finished_at = now();
    action.after = inventory(store.repo);
    data.snapshot = action.after;
    data.updated_at = now();
    data.evidence.push({
      kind: 'command',
      action: key,
      head: action.after.head,
      status: action.status,
      fingerprint: action.after.fingerprint,
      at: now(),
    });
    store.save(data);
    return action;
  });
}
