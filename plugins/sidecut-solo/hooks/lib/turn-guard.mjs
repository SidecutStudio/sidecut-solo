// The turn guard keeps a session from going quiet with Solo work still owed. The hook scripts beside
// this folder call into it, one per hook event:
//
// - Stop: a PR handed to automerge with nothing watching it holds the turn. CI watchers only speak
//   up when something fails, so a clean merge would otherwise wake nobody and the steps after it
//   would sit undone. Two things say a PR is handed off: the record `solo automerge` writes under
//   the Git common directory at solo-handoffs/pr-<n>.json, and GitHub itself, where this branch's
//   open PR has a merge label or auto-merge set. A handoff GitHub shows with no record was made
//   outside Solo, so it gets a record here and the session is sent to `solo automerge`, whose gates
//   it skipped. A record is watched while the wait-merge that claimed it is alive and inside the
//   wait it announced. A merge that publishes leaves solo-handoffs/publish-<n>.json the same way:
//   it holds the turn until a live `solo wait-runs` watches the runs its merge commit started (a
//   release, a tag) or that wait clears it. Nothing here reads shell commands.
// - UserPromptSubmit: the Solo skills the user asks for with an exact `/sidecut-solo:solo-x` slash
//   command are noted. Prose names, code, quotes and relayed text (another session's message, a task
//   notification, pasted text) don't count, and a skill the host loads itself counts as loaded.
//   Skills a prompt names as `sidecut-solo:solo-x` anywhere else are noted apart, for the saved task
//   state in lib/session-context.mjs; they're never raised at Stop.
// - PostToolUse: the Solo skills the session loads are noted, and at Stop each asked-for skill that
//   never loaded is named once.
//
// Claude Code, Codex and Antigravity send different input shapes; `normal` reads all three. Session
// notes live in ~/.sidecut/solo/sessions/. Any error lets the session carry on.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PLUGIN = 'sidecut-solo';
const SKILLS = join(PLUGIN_DIR, 'skills');
/** Labels a merge workflow merges on, such as `automerge` or `auto-merge`; the helper uses the same. */
const MERGE_LABEL = /auto[-_ ]?merge/i;
/** How many times in a row Stop refuses for one handoff before the user's stop stands. */
const MAX_BLOCKS = 2;
/** A publish record this old is past waiting on: its runs finished or need the user long since. */
const PUBLISH_MAX_AGE_MS = 24 * 3600 * 1000;

const safe = (value) => String(value ?? '').replace(/[^\w.-]/g, '_');

// Git exports GIT_DIR and friends to its own hooks; a run here must read the session's checkout.
const ENV = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);

function run(command, args, cwd, timeout) {
  return execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout,
    env: ENV,
    // Room for a long answer; a read past it fails, and an empty catch would hide that.
    maxBuffer: 8 * 1024 * 1024,
  }).trim();
}

const git = (dir, args) => run('git', ['-C', dir, ...args], undefined, 1500);

/** `dir`'s worktree and where its repo keeps handoff records, when it carries Solo settings. */
function place(dir) {
  try {
    // Git prints C:/ paths on Windows; handoff records hold the platform's own form.
    const top = resolve(git(dir, ['rev-parse', '--show-toplevel']));
    // An unmoved solo-workflow.toml (before 0.49.0) still marks a Solo repo, so the guard holds.
    if (!['.solo/config.toml', 'solo-workflow.toml'].some((file) => existsSync(join(top, file))))
      return undefined;
    const common = git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    return { top, dir: join(common, 'solo-handoffs') };
  } catch {
    return undefined;
  }
}

export function readJson(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, path);
}

export const sessionFile = (id) =>
  join(homedir(), '.sidecut', 'solo', 'sessions', `${safe(id)}.json`);

function isDir(path) {
  try {
    return typeof path === 'string' && statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * The hook input in one shape: { host, session, cwd, prompt, source, stopActive }. Antigravity sends
 * camelCase fields and runs hooks from the plugin's folder, so its workspace stands in for cwd.
 */
export function normal(input) {
  if (input.conversationId !== undefined || input.toolCall || input.workspacePaths) {
    const cwd = [input.toolCall?.args?.Cwd, input.cwd, ...(input.workspacePaths ?? [])].find(isDir);
    return {
      host: 'antigravity',
      session: String(input.conversationId ?? ''),
      cwd: cwd ?? process.cwd(),
      prompt: input.lastUserInput,
      stopActive: false,
    };
  }
  return {
    host: input.turn_id === undefined ? 'claude-code' : 'codex',
    session: String(input.session_id ?? ''),
    cwd: isDir(input.cwd) ? input.cwd : process.cwd(),
    prompt: input.prompt,
    source: input.source,
    stopActive: Boolean(input.stop_hook_active),
  };
}

/** Reads the hook input, runs `handle` and prints what it returns. Never fails the session. */
export async function runHook(handle) {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  try {
    const out = handle(JSON.parse(raw));
    if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
  } catch {}
  process.exit(0);
}

// ---- Handoffs -----------------------------------------------------------------------------------

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** Whether a wait-merge is watching the record: alive, and not past the wait it announced. */
export function watched(record, at = Date.now()) {
  const waiter = record?.waiter;
  if (!alive(waiter?.pid)) return false;
  const until = Date.parse(waiter.until ?? '');
  return Number.isNaN(until) || at <= until;
}

/**
 * How long GitHub's word that a branch's PR is handed off is reused. Stop runs at the end of every
 * turn and each answer costs GitHub requests, so a PR already tracked by a record is asked about once
 * a minute, not once a turn: https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api
 * Only that answer is kept: "no PR", "not handed off" and failures are asked again at once, so a
 * handoff made outside Solo is seen on the next Stop.
 */
const BRANCH_PR_TTL_MS = 60_000;

/** The REST path of the newest PR from `owner`'s `branch`, in the repository gh resolves for the
 * checkout; a fork's PR lives there too, under the fork's owner. */
export const branchPrPath = (branch, owner) =>
  `repos/{owner}/{repo}/pulls?head=${encodeURIComponent(owner)}:${encodeURIComponent(branch)}&state=all&per_page=1`;
/** The REST path of the repository's newest PRs, matched by `head.ref` when the owner is unknown. */
export const recentPrsPath = 'repos/{owner}/{repo}/pulls?state=all&per_page=100';
/** Keeps only what the guard reads from each PR, so 100 PRs stay a few kilobytes: the whole list
 * runs to megabytes, past what a read holds. */
export const PR_FIELDS =
  '[.[] | {number, state, labels: [(.labels // [])[] | {name}], auto_merge: (.auto_merge != null), head: {ref: .head.ref, sha: .head.sha}}]';

/** The owner in a GitHub-style remote URL (https, ssh:// or scp-style), or undefined. */
export function remoteOwner(url) {
  const match =
    /^(?:https?|ssh|git):\/\/(?:[^@/]+@)?[^/]+\/([^/]+)\/[^/]+?(?:\.git)?\/?$/.exec(url) ??
    /^[^@/:]+@[^:/]+:([^/]+)\/[^/]+?(?:\.git)?$/.exec(url);
  return match?.[1];
}

/**
 * GitHub's view of this branch's PR: { number, open, handedOff, label }, or undefined when the
 * branch was never pushed, has no PR or gh can't say. Only a pushed branch can have one, so local
 * work costs no network call. A handed-off answer is kept in `cacheFile` for a minute per branch and
 * head, and only used while `tracked(number)` says a record already holds that PR.
 */
function branchPr(dir, cacheFile, tracked) {
  let remoteBranch;
  let owner;
  let tip;
  try {
    git(dir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    tip = git(dir, ['rev-parse', '@{u}']);
    const local = git(dir, ['symbolic-ref', '--short', 'HEAD']);
    remoteBranch = git(dir, ['config', '--get', `branch.${local}.merge`]).replace(
      /^refs\/heads\//,
      '',
    );
    // The upstream remote's owner, which for a fork or a second remote isn't gh's default repo's.
    try {
      const remote = git(dir, ['config', '--get', `branch.${local}.remote`]);
      owner = remoteOwner(git(dir, ['remote', 'get-url', remote]));
    } catch {}
  } catch {
    return undefined;
  }
  if (!remoteBranch) return undefined;
  let key;
  try {
    key = `${git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])}@${git(dir, ['rev-parse', 'HEAD'])}`;
  } catch {}
  const now = Date.now();
  // The cache is a file anyone can edit: keep only entries of the shape written below, rebuilt from
  // their known fields, so a damaged one can't stop the check or bring anything else along.
  const read = key && cacheFile ? readJson(cacheFile, {}) : {};
  const kept = Object.fromEntries(
    Object.entries(read && typeof read === 'object' && !Array.isArray(read) ? read : {})
      .filter(
        ([, entry]) =>
          Number.isFinite(entry?.at) &&
          entry.at <= now &&
          Number.isInteger(entry.pr?.number) &&
          entry.pr.open === true &&
          entry.pr.handedOff === true,
      )
      .map(([name, { at, pr }]) => [
        name,
        {
          at,
          pr: {
            number: pr.number,
            open: true,
            handedOff: true,
            label: typeof pr.label === 'string' ? pr.label : undefined,
          },
        },
      ]),
  );
  const hit = kept[key];
  if (hit?.pr && now >= hit.at && now - hit.at < BRANCH_PR_TTL_MS && tracked(hit.pr.number))
    return hit.pr;
  let pr;
  try {
    // REST, not `gh pr view`: GraphQL is refused in some hosts, such as Claude Code on the web.
    // By the upstream's owner. Only when the remote names none (a local path, or a proxy URL),
    // the newest PRs whose head branch has this name and whose head is the pushed upstream tip,
    // so another fork's branch of the same name never matches. An API error answers nothing.
    let view;
    if (owner)
      [view] = JSON.parse(
        run('gh', ['api', branchPrPath(remoteBranch, owner), '--jq', PR_FIELDS], dir, 2500),
      );
    else {
      const recent = JSON.parse(run('gh', ['api', recentPrsPath, '--jq', PR_FIELDS], dir, 2500));
      view = Array.isArray(recent)
        ? recent.find((p) => p?.head?.ref === remoteBranch && p?.head?.sha === tip)
        : undefined;
    }
    if (Number.isInteger(view?.number)) {
      const label = (view.labels ?? []).map((l) => l.name ?? '').find((n) => MERGE_LABEL.test(n));
      pr = {
        number: view.number,
        open: view.state === 'open',
        handedOff: Boolean(view.auto_merge) || Boolean(label),
        label,
      };
    }
  } catch {}
  if (key && cacheFile) {
    const fresh = Object.fromEntries(
      Object.entries(kept).filter(([, entry]) => now - entry.at < BRANCH_PR_TTL_MS),
    );
    if (pr?.open && pr.handedOff) fresh[key] = { at: now, pr };
    else delete fresh[key];
    // Written only when it changes, so a branch with no handed-off PR leaves no file behind. A file
    // too odd to compare (nested too deep to stringify) is rewritten.
    try {
      let same = false;
      try {
        same = JSON.stringify(fresh) === JSON.stringify(read ?? {});
      } catch {}
      if (!same) writeJson(cacheFile, fresh);
    } catch {}
  }
  return pr;
}

/** This worktree's handoff records, as [path, record]; older records name their session. */
function ownHandoffs(input, where) {
  if (!where || !existsSync(where.dir)) return [];
  return readdirSync(where.dir)
    .filter((name) => /^(pr|publish)-[1-9][0-9]*\.json$/.test(name))
    .map((name) => [join(where.dir, name), readJson(join(where.dir, name), undefined)])
    .filter(
      ([, record]) =>
        record &&
        // A PR passed to another session with `solo handoff` is held only where it was moved to.
        (!record.handed_to || record.handed_to.worktree === where.top) &&
        (record.worktree === where.top ||
          (!record.worktree && record.session && record.session === input.session)),
    );
}

/** Why this session may not stop yet because of an unwatched handoff, or ''. */
function handoffReason(input) {
  const where = place(input.cwd);
  if (!where) return '';
  const records = ownHandoffs(input, where);
  const github = branchPr(input.cwd, join(dirname(where.dir), 'solo-branch-pr.json'), (number) =>
    existsSync(join(where.dir, `pr-${number}.json`)),
  );
  if (github) {
    const path = join(where.dir, `pr-${github.number}.json`);
    const record = readJson(path, undefined);
    if (!github.open || !github.handedOff) {
      // GitHub says nothing will merge it here: merged, closed or taken off automerge.
      if (record && !watched(record)) rmSync(path, { force: true });
    } else if (!record) {
      const made = {
        ref: String(github.number),
        worktree: where.top,
        via: github.label ? `label ${github.label}` : 'auto-merge',
        outside_solo: true,
        at: new Date().toISOString(),
        blocks: 0,
      };
      writeJson(path, made);
      records.push([path, made]);
    }
  }
  const reasons = [];
  // Antigravity has no prompt hook, so a new user message shows as a changed lastUserInput.
  const asked =
    input.host === 'antigravity'
      ? createHash('sha256')
          .update(String(input.prompt ?? ''))
          .digest('hex')
          .slice(0, 16)
      : undefined;
  for (const [path, record] of records) {
    // A publish record a day old, or with no readable time, is past waiting on: drop it before
    // anything else, so one already refused twice doesn't linger.
    if (record.merge_commit && !watched(record)) {
      const at = Date.parse(record.at ?? '');
      if (!Number.isFinite(at) || Date.now() - at > PUBLISH_MAX_AGE_MS) {
        rmSync(path, { force: true });
        continue;
      }
    }
    const blocks = asked && record.asked !== asked ? 0 : (record.blocks ?? 0);
    if (!existsSync(path) || watched(record) || blocks >= MAX_BLOCKS) continue;
    // Read again just before writing, so a waiter claimed meanwhile isn't wiped.
    const latest = readJson(path, undefined);
    if (!latest || watched(latest)) continue;
    writeJson(path, { ...latest, blocks: blocks + 1, ...(asked ? { asked } : {}) });
    const pr = record.ref;
    const host =
      input.host === 'claude-code'
        ? "Run it in the background (run_in_background) with `--timeout 3600`; you're woken when it exits."
        : "Run it in the foreground with a `--timeout` (seconds) under the host's command time limit, and again after a timeout.";
    if (record.merge_commit) {
      reasons.push(
        `PR #${pr} merged, and merging publishes: nothing has confirmed the runs its merge commit ${String(record.merge_commit).slice(0, 12)} started (a release, a tag). Run \`solo wait-runs ${record.merge_commit}\` now, then confirm each requested release, tag and deployment. ${host} If a run waits on the user, or the user told you to stop here, say so and run \`solo wait-runs ${record.merge_commit} --stop-waiting "<why>"\`.`,
      );
      continue;
    }
    reasons.push(
      record.outside_solo
        ? `PR #${pr} is handed to automerge (${record.via}), but not through Solo, so its reviewed-head gate never ran and nothing will wake this session when it merges. Run \`solo automerge ${pr}${String(record.via).startsWith('label') ? ` --label ${record.via.slice(6)}` : ''}\` now: it checks the saved review covers the PR head, then waits for the merge. ${host} If the user told you to stop here, say so and stop.`
        : `PR #${pr} is handed to automerge, and nothing will wake this session when it merges: CI watchers report failures, not merges. Run \`solo wait-merge ${pr}\` now and carry on with the steps after the merge when it returns. ${host} If the user told you to stop here, say so and stop.`,
    );
  }
  return reasons.join('\n\n');
}

// ---- Named skills -------------------------------------------------------------------------------

// Text the host or another session relays into a prompt. Skills named there are someone else's.
const RELAYED = [
  'cross-session-message',
  'agent-message',
  'side-sessions-event',
  'pasted_content',
  'task-notification',
  'ci-monitor-event',
];
// An exact `/sidecut-solo:solo-x` slash command, the one form that asks for a skill by name.
const SLASH = /(?<![\w/.:-])\/sidecut-solo:(solo-[a-z]+(?:-[a-z]+)*)(?![\w/:-])/g;

/**
 * Drops fenced code blocks. A fence closes at the next line that is only a run of its character at
 * least as long; a fence with no such line isn't stripped, so it can't swallow a relayed block's
 * close. Only marker-only lines are searched, and a length already seen unclosed is skipped.
 */
function stripFences(text) {
  const lines = text.split('\n');
  const closers = { '`': [], '~': [] };
  for (const [at, line] of lines.entries()) {
    const run = /^[ \t]*(`{3,}|~{3,})[ \t]*\r?$/.exec(line)?.[1];
    if (run) closers[run[0]].push([at, run.length]);
  }
  const next = { '`': 0, '~': 0 };
  const unclosed = { '`': Infinity, '~': Infinity };
  const kept = [];
  for (let i = 0; i < lines.length; i++) {
    // A backtick fence line holds no other backticks.
    const marker = /^[ \t]*(`{3,}(?!`)(?=[^`]*$)|~{3,}(?!~))/.exec(lines[i])?.[1];
    const char = marker?.[0];
    if (marker && marker.length < unclosed[char]) {
      const list = closers[char];
      while (next[char] < list.length && list[next[char]][0] <= i) next[char]++;
      let found = next[char];
      while (found < list.length && list[found][1] < marker.length) found++;
      if (found < list.length) {
        i = list[found][0];
        continue;
      }
      unclosed[char] = marker.length;
    }
    kept.push(lines[i]);
  }
  return kept.join('\n');
}

/**
 * Drops inline code: a run of backticks opens a span that closes at the next run of the same length
 * on its line, and a run with no partner stays as text. Each run's partner is found in one pass from
 * the end of the line, so a line of many different run lengths stays linear.
 */
function stripInlineCode(text) {
  return text
    .split('\n')
    .map((line) => {
      if (!line.includes('`')) return line;
      const runs = [...line.matchAll(/`+/g)].map((run) => [run.index, run[0].length]);
      const partner = [];
      const after = new Map();
      for (let j = runs.length - 1; j >= 0; j--) {
        partner[j] = after.get(runs[j][1]);
        after.set(runs[j][1], j);
      }
      let kept = '';
      let from = 0;
      for (let j = 0; j < runs.length; j++) {
        const close = partner[j];
        if (close === undefined) continue;
        kept += `${line.slice(from, runs[j][0])} `;
        from = runs[close][0] + runs[close][1];
        j = close;
      }
      return kept + line.slice(from);
    })
    .join('\n');
}

/** The text with relayed blocks (another session's message, a notification, pasted text) left out. */
function withoutRelayed(text) {
  for (const tag of RELAYED) {
    // A relayed block left open runs to the end of the prompt: what follows is still relayed.
    const open = `<\\\\?~?${tag}\\b[^>\\n]{0,400}>`;
    const close = `<\\/\\\\?~?${tag}\\b[^>\\n]{0,400}>`;
    text = text.replace(new RegExp(`${open}[\\s\\S]*?(?:${close}|$)`, 'gi'), '\n');
  }
  return text;
}

/** The prompt's own words: code, relayed blocks and quoted lines left out. */
function ownWords(prompt) {
  // Code first, so a tag named inside code isn't read as a relayed block.
  return withoutRelayed(stripInlineCode(stripFences(String(prompt)))).replace(/^[ \t]*>.*$/gm, '');
}

/**
 * The Solo skills a prompt names as `sidecut-solo:solo-x` anywhere outside relayed text, code
 * included, as a brief often writes them. They're kept for the saved task state, not raised at Stop.
 */
export function mentionedSkills(prompt) {
  const text = withoutRelayed(String(prompt ?? ''));
  const found = new Set();
  for (const [, name] of text.matchAll(/(?<![\w-])sidecut-solo:(solo(?:-[a-z]+)*)(?![\w-])/g))
    if (isSkill(name)) found.add(name);
  return [...found];
}

const isSkill = (name) => existsSync(join(SKILLS, name, 'SKILL.md'));

/**
 * Whether only the user can start a skill: its SKILL.md frontmatter sets
 * `disable-model-invocation: true`, so the host's skill tool refuses it, and a slash command for it
 * starts it only when it is a message of its own.
 */
export function userOnly(name) {
  try {
    const text = readFileSync(join(SKILLS, name, 'SKILL.md'), 'utf8').replaceAll('\r\n', '\n');
    const head = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';
    return /^disable-model-invocation:[ \t]*['"]?true['"]?[ \t]*(?:#.*)?$/m.test(head);
  } catch {
    return false;
  }
}

/** The slash command the user sends on its own to start a user-only skill. */
export const userOnlyAsk = (names) =>
  `${names.map((name) => `\`/${PLUGIN}:${name}\``).join(', ')} only start${names.length > 1 ? '' : 's'} when the user sends ${names.length > 1 ? 'each' : 'it'} as a message of its own: the skill tool refuses ${names.length > 1 ? 'them' : 'it'}, and a slash command inside a longer message doesn't start ${names.length > 1 ? 'them' : 'it'}. Don't load ${names.length > 1 ? 'them' : 'it'} or read ${names.length > 1 ? 'their' : 'its'} SKILL.md; ask the user in one line to send the command by itself.`;

/**
 * The Solo skills a prompt asks for with a slash command, split by whether the host already loaded
 * them. Claude Code expands a slash command that opens the prompt and Codex injects a `$` mention,
 * so those are loaded; any other `/sidecut-solo:solo-x` in the user's own words is still owed.
 * Prose names, code, quotes and relayed text never count.
 */
export function namedSkills(prompt, host) {
  const text = String(prompt ?? '');
  const loaded = new Set();
  // Claude Code expands a slash command that opens the prompt; Codex has no such command.
  const opener =
    host !== 'codex' &&
    /^\s*(?:<command-name>\s*)?\/sidecut-solo:(solo-[a-z]+(?:-[a-z]+)*)(?![\w/:-])/.exec(text)?.[1];
  if (opener && isSkill(opener)) loaded.add(opener);
  if (host === 'codex')
    for (const [, name] of text.matchAll(/(?<![\w$])\$sidecut-solo:(solo-[a-z]+(?:-[a-z]+)*)/g))
      if (isSkill(name)) loaded.add(name);
  const named = new Set();
  for (const [, name] of ownWords(text).matchAll(SLASH))
    if (!loaded.has(name) && isSkill(name)) named.add(name);
  return { named: [...named], loaded: [...loaded] };
}

/**
 * The Solo skill a tool call loaded, if any: Claude Code's Skill tool, or a shell command that reads
 * one of this plugin's SKILL.md files, as Codex does.
 */
export function loadedSkill(input) {
  if (input.tool_name === 'Skill') {
    const [namespace, skill] = String(input.tool_input?.skill ?? '').split(':');
    return namespace === PLUGIN ? skill : undefined;
  }
  const command = [input.tool_input?.command ?? ''].flat().join(' ');
  for (const part of command.split(/[;&|\n]+/)) {
    // Either slash, and PowerShell's readers too: Codex on Windows runs its shell commands there.
    if (!/^\s*(?:\S*[\\/])?(cat|sed|head|tail|less|more|bat|nl|get-content|gc|type)\b/i.test(part))
      continue;
    const skill =
      /[\\/]sidecut-solo[\\/](?:[^\\/\s'"]+[\\/])?skills[\\/]([a-z0-9-]+)[\\/]SKILL\.md/.exec(
        part,
      )?.[1];
    if (skill) return skill;
  }
  return undefined;
}

function noteSession(id, change) {
  if (!id) return;
  const path = sessionFile(id);
  const notes = readJson(path, { named: [], loaded: [], raised: [] });
  change(notes);
  notes.at = new Date().toISOString();
  writeJson(path, notes);
}

/** UserPromptSubmit: note slash-command skills, and give a new prompt fresh refusals for open handoffs. */
export function notePrompt(raw) {
  const input = normal(raw);
  // Claude Code marks prompts it makes itself (a wake-up, a schedule); only the user's count.
  const own = !input.source || input.source === 'user';
  const { named, loaded } = own ? namedSkills(input.prompt, input.host) : { named: [], loaded: [] };
  const mentioned = own ? mentionedSkills(input.prompt) : [];
  if (named.length || loaded.length || mentioned.length)
    noteSession(input.session, (notes) => {
      notes.named = [...new Set([...(notes.named ?? []), ...named])];
      notes.loaded = [...new Set([...(notes.loaded ?? []), ...loaded])];
      notes.mentioned = [...new Set([...(notes.mentioned ?? []), ...mentioned])];
    });
  for (const [path, record] of ownHandoffs(input, place(input.cwd)))
    if (record.blocks) {
      const latest = readJson(path, undefined);
      if (latest) writeJson(path, { ...latest, blocks: 0 });
    }
}

/** PostToolUse: note a loaded Solo skill. */
export function noteSkill(input) {
  const skill = loadedSkill(input);
  if (skill && existsSync(join(SKILLS, skill, 'SKILL.md')))
    noteSession(normal(input).session, (notes) => {
      notes.loaded = [...new Set([...(notes.loaded ?? []), skill])];
    });
}

function namedReason(input) {
  if (!input.session) return '';
  const path = sessionFile(input.session);
  const notes = readJson(path, undefined);
  if (!notes) return '';
  const missing = (notes.named ?? []).filter(
    (name) => !(notes.loaded ?? []).includes(name) && !(notes.raised ?? []).includes(name),
  );
  if (!missing.length) return '';
  writeJson(path, { ...notes, raised: [...(notes.raised ?? []), ...missing] });
  const userStarts = missing.filter(userOnly);
  const loadable = missing.filter((name) => !userStarts.includes(name));
  const parts = [];
  if (loadable.length) {
    const list = loadable.map((name) => `${PLUGIN}:${name}`).join(', ');
    parts.push(
      `You asked for ${list} with a slash command, and this session hasn't loaded ${loadable.length > 1 ? 'them' : 'it'}. Load each one whose step is still to do (the Skill tool, or read its SKILL.md where the host has none) and follow it. For one that didn't apply, say why in one line.`,
    );
  }
  if (userStarts.length) parts.push(userOnlyAsk(userStarts));
  return `${parts.join(' ')} This reminder won't repeat.`;
}

/** Drops session notes older than a week so the folder doesn't grow forever. */
function prune() {
  const dir = dirname(sessionFile('x'));
  if (!existsSync(dir)) return;
  const old = Date.now() - 7 * 24 * 3600 * 1000;
  for (const name of readdirSync(dir)) {
    try {
      if (statSync(join(dir, name)).mtimeMs < old) rmSync(join(dir, name), { force: true });
    } catch {}
  }
}

/** Stop: refuse to end the turn on an unwatched handoff or a named skill that never loaded. */
export function judgeStop(raw) {
  prune();
  const input = normal(raw);
  const reason = [handoffReason(input), input.stopActive ? '' : namedReason(input)]
    .filter(Boolean)
    .join('\n\n');
  if (!reason) return undefined;
  // Antigravity keeps the loop going on "continue"; Claude Code and Codex on "block".
  return { decision: input.host === 'antigravity' ? 'continue' : 'block', reason };
}
