// Session context keeps Solo's place across a new session and a conversation summary (compaction).
// The hook scripts beside this folder call into it:
//
// - SessionStart: in a checkout with Solo settings, one line when there's something to act on:
//   settings nobody has answered (`new_settings`, named once per repository), a pinned model its host no longer lists
//   (`stale_settings`), settings still in the old file, or an unfinished Solo task. Silent otherwise.
//   After a summary (source `compact`), the saved task state is added, with the skills to reload.
// - PreCompact: saves the session's Solo task state (checkout, task, branch, PR, last reviewed head,
//   the skills it loaded or was told to run, the helper launcher it used) to
//   <git-dir>/solo-saved-task/<session>.json. The Git folder is the checkout's own, so the state is
//   per checkout and never committed. The session notes in ~/.sidecut/solo/sessions/ point to it.
//
// Checkouts and the launcher come from the session's folder and the helper commands in its
// transcript (`--repo`), read only to find them. Antigravity has SessionStart but no summary events,
// so it gets the line alone. Nothing here asks GitHub, and any error leaves the session as it
// was: these hooks never block or fail it.
import { execFileSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readdirSync,
  readSync,
  rmSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normal, readJson, sessionFile, userOnly, userOnlyAsk, writeJson } from './turn-guard.mjs';

const PLUGIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LAUNCHER = join(PLUGIN_DIR, 'scripts', 'solo');
const BUNDLE = join(PLUGIN_DIR, 'scripts', 'solo.mjs');
const SAVED = 'solo-saved-task';
/** The new settings a session start has already named, in the Git common directory. */
const ANNOUNCED = 'solo-settings-named.json';
const DAY = 24 * 3600 * 1000;
/** A task record untouched for longer than this isn't brought up at session start. */
const TASK_AGE = 14 * DAY;
const OPEN_STATES = ['in_progress', 'needs_reconciliation', 'blocked'];
const MAX_CHECKOUTS = 4;
const MAX_SKILLS = 12;
/** Past this, a hook stops adding slower parts, to finish inside the host's 5-second limit. */
const BUDGET = 3000;
// Counted from the process start, so Node's own start-up is inside the budget.
const started = Date.now() - process.uptime() * 1000;
const left = () => BUDGET - (Date.now() - started);
const late = () => left() < 0;

// Git exports GIT_DIR and friends to its own hooks; a git run here must read the session's checkout.
const ENV = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);

const safe = (value) => String(value ?? '').replace(/[^\w.-]/g, '_');
const short = (sha) => String(sha ?? '').slice(0, 12);

function git(dir, args) {
  return execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 1000,
    env: ENV,
  }).trim();
}

function list(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** The checkout holding `dir`: its top folder, Git folders, branch and head, or undefined. */
export function checkout(dir) {
  try {
    const [top, common, admin] = git(dir, [
      'rev-parse',
      '--path-format=absolute',
      '--show-toplevel',
      '--git-common-dir',
      '--git-dir',
    ])
      .split('\n')
      // Git prints C:/ paths on Windows; task records and Node use the platform's own form.
      .map((path) => resolve(path));
    // A repo with no commits yet has no head, and is still a checkout.
    let head;
    let branch;
    try {
      head = git(dir, ['rev-parse', '-q', '--verify', 'HEAD']) || undefined;
    } catch {}
    try {
      branch = git(dir, ['symbolic-ref', '-q', '--short', 'HEAD']) || undefined;
    } catch {}
    // An unmoved solo-workflow.toml (before 0.49.0) still marks a Solo checkout.
    const solo = ['.solo/config.toml', 'solo-workflow.toml'].some((file) =>
      existsSync(join(top, file)),
    );
    return { top, common, admin, head, branch, solo };
  } catch {
    return undefined;
  }
}

/**
 * The newest unfinished task record working in this checkout: one whose live worktree it is, or,
 * for a task with no worktree of its own, the checkout it was started in. A merge record that never
 * started any work doesn't count.
 */
function openTask(co, maxAge = TASK_AGE) {
  const dir = join(co.common, 'solo-workflow');
  let best;
  for (const id of list(dir)) {
    const task = readJson(join(dir, id, 'task.json'), undefined);
    if (!task || !OPEN_STATES.includes(task.end_state)) continue;
    const at = Date.parse(task.updated_at ?? '');
    if (!(Date.now() - at < maxAge)) continue;
    const idle =
      /^Merge PR \S+$/.test(task.goal ?? '') &&
      !task.merge_intent &&
      !Object.keys(task.actions ?? {}).length &&
      !(task.increments ?? []).length;
    if (idle) continue;
    const owned = (task.owned_worktrees ?? [])
      .filter((item) => item.status === 'created' && !item.adopted)
      .map((item) => item.path);
    const here = owned.length
      ? owned.includes(co.top)
      : (task.snapshot?.root ?? task.repo) === co.top;
    if (!here || (best && best.at >= at)) continue;
    best = {
      at,
      id,
      goal: String(task.goal ?? '').slice(0, 120),
      phase: task.phase,
      next: task.next_action,
      state: task.end_state,
      pr: task.merge_intent?.pr,
    };
  }
  if (!best) return undefined;
  const { at, ...task } = best;
  return task;
}

/** The PR a handoff record of this worktree names, if `solo automerge` left one. */
function handedOffPr(co) {
  const dir = join(co.common, 'solo-handoffs');
  for (const name of list(dir)) {
    if (!/^pr-[1-9][0-9]*\.json$/.test(name)) continue;
    const record = readJson(join(dir, name), undefined);
    // A PR passed on with `solo handoff` is another session's, unless it was moved here.
    if (record?.handed_to && record.handed_to.worktree !== co.top) continue;
    if (record?.worktree === co.top) return String(record.ref ?? name.slice(3, -5));
  }
  return undefined;
}

/** The newest saved review of a commit on this branch, and how many commits came after it. */
function lastReview(co) {
  const dir = join(co.common, 'solo-reviews');
  const saved = new Set(
    list(dir)
      .filter((name) => /^[0-9a-f]{40}\.json$/.test(name))
      .map((name) => name.slice(0, 40)),
  );
  if (!saved.size) return undefined;
  let history;
  try {
    history = git(co.top, ['rev-list', '-n', '200', 'HEAD']).split('\n');
  } catch {
    return undefined;
  }
  const at = history.findIndex((sha) => saved.has(sha));
  if (at < 0) return undefined;
  const record = readJson(join(dir, `${history[at]}.json`), {});
  return {
    head: history[at],
    after: at,
    level: record.level,
    scope: record.scope,
    blocking: record.blocking_findings,
  };
}

/** A checkout's task state: the facts the saved state keeps for it. */
function describe(co) {
  const task = openTask(co, Number.POSITIVE_INFINITY);
  return {
    checkout: co.top,
    branch: co.branch,
    head: co.head,
    task,
    pr: task?.pr ?? handedOffPr(co),
    reviewed: lastReview(co),
  };
}

// ---- Transcript ---------------------------------------------------------------------------------

/** The start and end of a file, enough to find what a long transcript ran first and last. */
function ends(path, head = 1 << 20, tail = 4 << 20) {
  let fd;
  try {
    fd = openSync(path, 'r');
    const size = fstatSync(fd).size;
    const read = (from, length) => {
      const buffer = Buffer.alloc(length);
      return buffer.toString('utf8', 0, readSync(fd, buffer, 0, length, from));
    };
    if (size <= head + tail) return read(0, size);
    return `${read(0, head)}\n${read(size - tail, tail)}`;
  } catch {
    return '';
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function expand(path) {
  const home = homedir();
  return path.replace(/^(?:~|\$\{HOME\}|\$HOME)(?=[\\/]|$)/, home);
}

const COMMAND_KEYS = new Set(['command', 'cmd', 'CommandLine']);

/**
 * The shell commands in a transcript: each line read as JSON, taking strings under a command key,
 * the last word of a command array, and the same inside a tool call's `arguments` string, where
 * Codex keeps its shell calls.
 */
function commands(text) {
  const found = [];
  const walk = (value, key, depth) => {
    if (depth > 12) return;
    if (typeof value === 'string') {
      if (COMMAND_KEYS.has(key)) found.push(value);
      else if (key === 'arguments' && value.startsWith('{')) {
        try {
          walk(JSON.parse(value), '', depth + 1);
        } catch {}
      }
    } else if (Array.isArray(value)) {
      if (COMMAND_KEYS.has(key) && value.every((part) => typeof part === 'string'))
        found.push(value.at(-1) ?? '');
      else for (const item of value) walk(item, '', depth + 1);
    } else if (value && typeof value === 'object')
      for (const [name, item] of Object.entries(value)) walk(item, name, depth + 1);
  };
  for (const line of text.split('\n')) {
    if (!line.includes('solo') && !line.includes('"Skill"')) continue;
    try {
      walk(JSON.parse(line), '', 0);
    } catch {}
  }
  return found;
}

// The launcher where a command runs it: first word, after `sh`, `node` or `exec`, quoted or bare,
// from `/`, `~`, $HOME or a Windows drive, with either slash.
const LAUNCHER_AT =
  /^(?:\w+=\S*\s+)*(?:(?:sh|bash|exec|node)\s+)?(?:"((?:~|\$\{?HOME\}?|\/|[A-Za-z]:[\\/])[^"\n]*[\\/](?:bin|scripts)[\\/]solo)"|'((?:~|\$\{?HOME\}?|\/|[A-Za-z]:[\\/])[^'\n]*[\\/](?:bin|scripts)[\\/]solo)'|((?:~|\$\{?HOME\}?|\/|[A-Za-z]:[\\/])[^\s"';&|()]*[\\/](?:bin|scripts)[\\/]solo))(?=\s|$)/;
/**
 * A Solo launcher, not another `solo` a session ran: `scripts/solo` counts only beside Solo's
 * bundled helper, and `bin/solo` only with it in `../scripts/`, since hosts install plugins under
 * folder names of their own.
 */
function soloLauncher(path) {
  if (!existsSync(path)) return false;
  return /[\\/]scripts[\\/]solo$/.test(path)
    ? existsSync(join(dirname(path), 'solo.mjs'))
    : existsSync(join(dirname(path), '..', 'scripts', 'solo.mjs'));
}
const REPO_ARG = /--repo(?:=|\s+)(?:"([^"\n]+)"|'([^'\n]+)'|([^\s"';&|()]+))/g;

/**
 * What a session's transcript shows it used: the helper launcher it ran last, the checkouts its
 * helper commands named with `--repo` (newest first) and the skills it loaded with the Skill tool.
 * Only a command that runs the launcher, or a `solo` shell function, counts: a path or `--repo` a
 * command merely mentions (a `cat`, a commit message) doesn't.
 */
export function fromTranscript(path) {
  const text = typeof path === 'string' && path ? ends(expand(path)) : '';
  if (!text) return { repos: [], skills: [] };
  let helper;
  const repos = [];
  for (const command of commands(text)) {
    for (const part of command.split(/;|&&|\|\||\||\n|\{|\(|`|\$\(/)) {
      const words = part.trim();
      const at = LAUNCHER_AT.exec(words);
      if (at) {
        const launcher = expand(at[1] ?? at[2] ?? at[3]);
        if (soloLauncher(launcher)) helper = launcher;
        // Another program's bin/solo says nothing about which checkout Solo worked in. A Solo
        // launcher an update has since removed still names the checkouts it worked in.
        else if (/[\\/]bin[\\/]solo$/.test(launcher)) continue;
      } else if (!/^solo\s/.test(words)) continue;
      for (const match of words.matchAll(REPO_ARG)) {
        const repo = expand(match[1] ?? match[2] ?? match[3]);
        if (isAbsolute(repo)) repos.push(repo);
      }
    }
  }
  const skills = [];
  for (const [, skill] of text.matchAll(
    /"name"\s*:\s*"Skill"[^{}]{0,200}"input"\s*:\s*\{[^{}]*?"skill"\s*:\s*"([\w.:-]+)"/g,
  ))
    skills.push(skill);
  return {
    helper,
    repos: [...new Set(repos.reverse())].filter((repo) => {
      try {
        return statSync(repo).isDirectory();
      } catch {
        return false;
      }
    }),
    skills: [...new Set(skills)],
  };
}

// ---- Saved task state ---------------------------------------------------------------------------

/**
 * The skills to reload: those the session loaded (Skill tool calls, session notes) or was asked for
 * with a slash command. Skills a prompt only named stay apart: it may have named one to rule it out.
 */
function skillLists(notes, called = []) {
  const plugin = (names) => (names ?? []).map((name) => `sidecut-solo:${name}`);
  const skills = [...new Set([...called, ...plugin(notes.loaded), ...plugin(notes.named)])];
  const named = plugin(notes.mentioned).filter((name) => !skills.includes(name));
  return { skills: skills.slice(0, MAX_SKILLS), named: [...new Set(named)].slice(0, MAX_SKILLS) };
}

const savedPath = (co, session) => join(co.admin, SAVED, `${safe(session)}.json`);

/** Drops saved states older than a week so the folder doesn't grow. */
function prune(dir) {
  for (const name of list(dir)) {
    try {
      if (statSync(join(dir, name)).mtimeMs < Date.now() - 7 * DAY)
        rmSync(join(dir, name), { force: true });
    } catch {}
  }
}

/** PreCompact: save this session's Solo task state. Prints nothing, so it never holds the summary. */
export function saveTask(raw) {
  const input = normal(raw);
  if (!input.session) return undefined;
  const notes = readJson(sessionFile(input.session), {});
  const seen = fromTranscript(raw.transcript_path);
  const checkouts = [];
  for (const dir of [...seen.repos, input.cwd]) {
    if (checkouts.length && late()) break;
    const co = checkout(dir);
    if (co && !checkouts.some((known) => known.top === co.top)) checkouts.push(co);
    if (checkouts.length >= MAX_CHECKOUTS) break;
  }
  // The task's own checkout is the one its helper commands named last, else the session's folder.
  const primary = checkouts[0];
  if (!primary) return undefined;
  const skills = skillLists(notes, seen.skills);
  const described = [];
  for (const co of checkouts) if (!described.length || !late()) described.push(describe(co));
  const state = {
    session: input.session,
    saved_at: new Date().toISOString(),
    trigger: raw.trigger,
    helper: seen.helper ?? LAUNCHER,
    ...skills,
    checkouts: described,
  };
  const path = savedPath(primary, input.session);
  prune(dirname(path));
  writeJson(path, state);
  writeJson(sessionFile(input.session), {
    ...readJson(sessionFile(input.session), {}),
    saved: path,
  });
  return undefined;
}

/** The state PreCompact saved for this session, from the path its notes keep or this checkout. */
function savedState(input, co) {
  const notes = readJson(sessionFile(input.session), {});
  for (const path of [notes.saved, co && savedPath(co, input.session)]) {
    if (typeof path !== 'string') continue;
    const state = readJson(path, undefined);
    if (state?.session === input.session) return { state, notes };
  }
  return { state: undefined, notes };
}

function checkoutLine(entry) {
  const parts = [];
  if (entry.task) {
    const next = entry.task.next ? `, next: ${entry.task.next}` : '';
    parts.push(`task \`${entry.task.id}\` (${entry.task.phase}${next})`);
  }
  parts.push(
    entry.branch
      ? `branch \`${entry.branch}\``
      : entry.head
        ? `detached at ${short(entry.head)}`
        : 'no commits yet',
  );
  if (entry.pr) parts.push(`PR #${entry.pr}`);
  if (entry.reviewed) {
    const review = [entry.reviewed.level, entry.reviewed.scope].filter(Boolean).join(' ');
    const after = entry.reviewed.after
      ? `, ${entry.reviewed.after} commit${entry.reviewed.after > 1 ? 's' : ''} after it not reviewed`
      : ', the head';
    parts.push(
      `last reviewed ${short(entry.reviewed.head)}${review ? ` (${review})` : ''}${after}`,
    );
  } else parts.push('no saved review on this branch');
  return `- \`${entry.checkout}\`: ${parts.join(', ')}.`;
}

/** The context added after a summary: the saved state and the skills to reload. */
function summaryContext(input, co) {
  const { state, notes } = savedState(input, co);
  const { skills: listed, named } = state
    ? { skills: state.skills ?? [], named: state.named ?? [] }
    : skillLists(notes);
  if (!state && !listed.length && !named.length) return '';
  const lines = [];
  if (state) {
    lines.push(
      `Solo task state saved just before this conversation was summarized (${state.saved_at}):`,
    );
    for (const entry of state.checkouts ?? []) lines.push(checkoutLine(entry));
    lines.push(
      `- Helper launcher this session used: \`sh "${state.helper}" COMMAND --repo <checkout>\`. Keep using it.`,
    );
  }
  // A user-only skill can't be reloaded: the skill tool refuses it, so the user is asked instead.
  const own = (name) => name.startsWith('sidecut-solo:') && userOnly(name.slice(13));
  const userStarts = listed.filter(own).map((name) => name.slice(13));
  const skills = listed.filter((name) => !own(name));
  lines.push(
    skills.length
      ? `- Skills this session loaded or was told to run: ${skills.join(', ')}. Reload each one whose step is still to do with the host's skill tool before going on, never by reading its SKILL.md from disk, and follow it. Do the same for any other skill the task named.`
      : "- Reload any skill the task named with the host's skill tool before going on, never by reading its SKILL.md from disk.",
  );
  if (userStarts.length) lines.push(`- If its step is still to do: ${userOnlyAsk(userStarts)}`);
  if (named.length)
    lines.push(
      `- Skills the prompts named without running them: ${named.join(', ')}. Load one the same way only if the task still calls for it.`,
    );
  if (state)
    lines.push(
      'This is a record from before the summary: check it against the checkout (`solo resume --task <id>`, `solo inventory`) before acting on it.',
    );
  return lines.join('\n');
}

// ---- Session start ------------------------------------------------------------------------------

/** What `solo config` says about this checkout, or undefined when it can't say in time. */
function settings(co) {
  try {
    return JSON.parse(
      execFileSync(process.execPath, [BUNDLE, 'config', '--repo', co.top], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        // Inside the host's 5-second limit, beside the Git runs.
        timeout: Math.max(1, Math.floor(Math.min(2500, left()))),
        env: ENV,
      }),
    );
  } catch {
    return undefined;
  }
}

/**
 * The new settings not yet named at a session start in this repository, noted as named now. Each
 * is named once: the skill that uses one asks about it then, so repeating it every session only
 * adds noise. A newly added key is named again with the rest still open.
 */
function unannounced(co, keys) {
  if (!keys.length) return [];
  const path = join(co.common, ANNOUNCED);
  const seen = readJson(path, {});
  const before = new Set(Array.isArray(seen?.keys) ? seen.keys.map(String) : []);
  if (keys.every((key) => before.has(key))) return [];
  try {
    writeJson(path, { keys: [...new Set([...before, ...keys])].sort() });
  } catch {}
  return keys;
}

/** One line about this checkout's Solo settings and unfinished task, or '' when there's nothing. */
export function startLine(co) {
  if (!co?.solo) return '';
  // The settings read is the slow part; skip it rather than lose the rest to the host's limit.
  const config = late() ? undefined : settings(co);
  const parts = [];
  if (config?.move_needed)
    parts.push(
      'its settings are still in solo-workflow.toml (before 0.49.0), so none apply until `solo config --migrate` moves them',
    );
  const added = unannounced(
    co,
    (config?.new_settings ?? []).map((item) => String(item.key)),
  ).map((key) => `\`${key}\``);
  if (added.length)
    parts.push(
      `${added.length} new setting${added.length > 1 ? 's' : ''} nobody has answered (${added.join(', ')}): the next Solo skill that uses one asks once`,
    );
  const stale = (config?.stale_settings ?? []).map((item) => `\`${item.key}\``);
  if (stale.length)
    parts.push(
      `pinned model${stale.length > 1 ? 's' : ''} ${stale.join(', ')} no longer listed by ${stale.length > 1 ? 'their hosts' : 'its host'}: \`get_settings\` (or \`solo config\`) gives the fix`,
    );
  const task = openTask(co);
  if (task) {
    const pr = task.pr ?? handedOffPr(co);
    const where = [co.branch && `branch \`${co.branch}\``, pr && `PR #${pr}`].filter(Boolean);
    parts.push(
      `unfinished task \`${task.id}\` (${task.phase}${where.length ? `, ${where.join(', ')}` : ''}): \`solo resume --task ${task.id}\` compares it with what's here`,
    );
  }
  return parts.length ? `Sidecut Solo in \`${co.top}\`: ${parts.join('; ')}.` : '';
}

/** SessionStart: the line, and after a summary the saved task state. Silent when there's nothing. */
export function sessionContext(raw) {
  const input = normal(raw);
  const co = checkout(input.cwd);
  // After a summary the saved state matters most, so it's read first.
  const summary = input.source === 'compact' && input.session ? summaryContext(input, co) : '';
  const text = [startLine(co), summary].filter(Boolean).join('\n\n');
  if (!text) return undefined;
  if (input.host === 'antigravity')
    return { injectSteps: [{ systemMessage: { systemMessage: text } }] };
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } };
}
