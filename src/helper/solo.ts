// Sidecut Solo helpers: settings, Git state, task records, bounded commands, CI checks, merging
// and cleanup. Every command prints JSON (or text for `report` and `qa`). No autonomous scheduler.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
// The working directory identifies the caller's project; installed assets resolve from import.meta.
import { cwd } from 'node:process';
import {
  HOST_SCOPES,
  PUBLICATION_EFFECTS,
  resolveAuthorization,
} from './delivery/authorization.ts';
import {
  adoptWorktree,
  cleanupWorktree,
  collectChecks,
  createWorktree,
  deleteMerged,
  deleteRemoteMerged,
  fetchRemote,
  gate,
  installNext,
  listMerged,
  merge,
  missingRunsNext,
  push,
  versionClaims,
  worktreeStart,
} from './delivery/delivery.ts';
import { automerge, handOff, waitMerge } from './delivery/handoff.ts';
import { inferPublication } from './delivery/publication.ts';
import { notePublishing, waitRuns } from './delivery/publish.ts';
import { parseRequiredTag, requiredTagProblems } from './delivery/requires.ts';
import {
  documentStatus,
  freshRemoteState,
  gitRun,
  inventory,
  WorkflowError,
  worktrees,
  worktreeWarnings,
} from './git/git.ts';
import { launcher, pluginRoot } from './git/paths.ts';
import { docsCheck } from './project/docs.ts';
import { explainSettings } from './project/explain.ts';
import { cachedLister, HOSTS, models, stalePins, TIERS } from './project/models.ts';
import { retiredNames } from './project/names.ts';
import { packsCommand } from './project/packs.ts';
import { textReport } from './review/present.ts';
import { qaCommand } from './review/qa.ts';
import { reviewReady } from './review/readiness.ts';
import type { ReviewPolicy } from './review/review.ts';
import {
  checkReviewPlan,
  lastReviewedBefore,
  loadReview,
  REVIEW_LEVELS,
  REVIEW_SCOPES,
  type Review,
  savedLevelProblems,
  saveReview,
  unreviewedCommits,
  unsavedReviewProblems,
} from './review/reviews.ts';
import { userFacing } from './review/surface.ts';
import { DEFAULTS, KEYS, load, MERGE_METHODS } from './settings/config.ts';
import {
  apply as applySettings,
  diffOf,
  planAnswer,
  planInit,
  planMigrate,
  planRefresh,
} from './settings/settings-file.ts';
import { run } from './task/execution.ts';
import { defaultTask, type GateAnswers, liveGate, Store, type Task } from './task/state.ts';

type Option = {
  kind: 'string' | 'flag' | 'list';
  choices?: readonly string[];
  required?: boolean;
  /** Shown by `<command> --help`. */
  about?: string;
};
type Spec = {
  options?: Record<string, Option>;
  /** A name ending in `...` takes the rest; one in brackets may be left out. */
  positionals?: string[];
  rest?: boolean;
  help: string;
};

const AUTHORIZATION: Record<string, Option> = {
  authorized: { kind: 'flag' },
  'publication-authorized': { kind: 'flag' },
  'publication-effect': { kind: 'string', choices: PUBLICATION_EFFECTS },
  'host-scope': { kind: 'string', choices: HOST_SCOPES },
};
const REQUIRE: Record<string, Option> = { 'require-check': { kind: 'list' } };
const REQUIRES_TAG: Record<string, Option> = {
  'requires-tag': {
    kind: 'list',
    about:
      "OWNER/REPO@TAG another repository must have published first, read from GitHub's REST API (repeat it)",
  },
};

const COMMANDS: Record<string, Spec> = {
  config: {
    help: 'Show merged settings, defaults for unset keys, any problems, new_settings nobody has answered and stale_settings (a pinned model its host no longer lists); --init, --migrate, --refresh or --answer show the change they would make',
    options: {
      init: { kind: 'flag', about: 'write .solo/config.toml from the template' },
      answer: {
        kind: 'list',
        about:
          'save an answer to a new or stale setting in .solo/config.toml: key=<TOML value> (repeat it); raises the version line once every new key is answered',
      },
      personal: {
        kind: 'flag',
        about: 'with --answer, save to ~/.config/solo/preferences.toml instead',
      },
      set: {
        kind: 'list',
        about: 'with --init, an answer to uncomment: key=<TOML value> or checks.<name>=<value>',
      },
      migrate: {
        kind: 'flag',
        about:
          'move solo-workflow.toml, the settings file before 0.49.0, and its local file into .solo/',
      },
      refresh: { kind: 'flag', about: 'rebuild .solo/config.toml on the current template' },
      write: { kind: 'flag', about: 'make the change shown instead of only showing it' },
      explain: {
        kind: 'flag',
        about:
          'list every setting with the value in use, where it came from (repo, local, personal or default), its default, what it does and any value it hides',
      },
    },
  },
  models: {
    help: "Resolve the reviewer model for each host from review_tier, deep_review_tier and the pins, reading Codex's and Antigravity's live model lists; a pin the host no longer lists is reported and replaced by the tier",
    options: {
      host: { kind: 'string', choices: HOSTS, about: 'only this host' },
      tier: { kind: 'string', choices: TIERS, about: 'resolve this tier alone, without pins' },
    },
  },
  packs: {
    help: 'Resolve the declared packs (or docs/context-packs/), fetch git sources at their ref, list each rule with its applies_when; --files or --diff list the rules a change touches. Exits 1 on a bad entry',
    options: {
      files: {
        kind: 'list',
        about: 'changed paths to match the rules against: --files a b, or repeat it',
      },
      diff: {
        kind: 'string',
        about:
          'match what differs from this base, committed or not; base..head reads the settings and packs at base and matches base against head',
      },
      offline: { kind: 'flag', about: 'read git sources from the cache only; fetch nothing' },
    },
    positionals: ['[paths...]'],
  },
  inventory: {
    options: {
      source: { kind: 'string', about: 'full commit ID holding the requested documents' },
      base: { kind: 'string', about: 'full destination commit ID to compare with the source' },
      document: {
        kind: 'list',
        about: 'repository-relative file to compare (repeat for each requested document)',
      },
    },
    help: 'Branch, head, uncommitted files, worktrees and branches, with a warning for each worktree Git cannot read; no fetch',
  },
  'remote-state': {
    help: 'Fetch and verify the remote default branch; --version-path blocks a version collision',
    options: {
      remote: { kind: 'string' },
      'version-path': {
        kind: 'list',
        about: 'a JSON manifest whose version must be newer than the remote one (repeat it)',
      },
    },
  },
  push: {
    help: "Push HEAD to the branch's upstream by name, never force, and confirm the remote tip",
    options: { to: { kind: 'string' }, remote: { kind: 'string' } },
  },
  'user-facing': {
    help: 'List changed files people would see, say whether the change needs a design review and suggest its review level',
    options: {
      base: {
        kind: 'string',
        about: 'where the change starts (default: origin/<base_branch>, else base_branch)',
      },
      head: {
        kind: 'string',
        about: 'commit to stop at (default: the working tree, untracked included)',
      },
    },
  },
  authorization: { help: 'Resolve task permissions; no writes', options: AUTHORIZATION },
  merged: {
    help: 'Classify local branches, or only the named ones, by whether their content is already in a ref',
    options: { into: { kind: 'string', required: true } },
    positionals: ['[branches...]'],
  },
  'delete-merged': {
    help: 'Delete the named local branches that `merged` proves are in a ref and keep the rest',
    options: { into: { kind: 'string', required: true } },
    positionals: ['branches...'],
  },
  fetch: {
    help: 'Fetch every branch of a remote and drop remote-tracking branches it no longer has',
    options: { remote: { kind: 'string' } },
  },
  'delete-remote-merged': {
    help: 'Delete the named branches on a remote that `merged` proves are in a ref and keep the rest',
    options: { into: { kind: 'string', required: true }, remote: { kind: 'string' } },
    positionals: ['branches...'],
  },
  start: {
    help: 'Create a task record; with --task, the merge permission flags given here hold for every merge under it',
    options: { constraint: { kind: 'list' }, budget: { kind: 'string' }, ...AUTHORIZATION },
    positionals: ['goal'],
  },
  resume: {
    help: 'Compare a task record with the current state',
    options: {
      peek: { kind: 'flag', about: 'compare without saving: no lock, no folder, record unchanged' },
    },
  },
  reconcile: {
    help: 'Record what is actually present now',
    options: {
      found: {
        kind: 'string',
        required: true,
        about:
          'what you checked and found, such as "PR 11 still open at 918ae36, nothing merged; branch pushed"',
      },
    },
  },
  checkpoint: {
    help: 'Record a phase boundary',
    options: {
      next: { kind: 'string', required: true },
      acceptance: { kind: 'string', required: true },
    },
    positionals: ['phase'],
  },
  run: {
    help: 'Run a command once per key: run --key <name> [--timeout 120] -- <argv...>',
    options: { key: { kind: 'string', required: true }, timeout: { kind: 'string' } },
    rest: true,
  },
  checks: {
    help: 'Read required checks for the current PR head',
    options: {
      'reviewed-head': {
        kind: 'string',
        about: 'full SHA you reviewed; fails if the PR head has moved off it',
      },
      ...REQUIRE,
    },
    positionals: ['pr'],
  },
  'review-ready': {
    help: 'Check targeted results and operation risks before starting a delivery review',
    options: {
      level: { kind: 'string', required: true, choices: REVIEW_LEVELS },
      scope: { kind: 'string', choices: REVIEW_SCOPES },
      checks: {
        kind: 'string',
        required: true,
        about: 'JSON file with head, checks, risks and any research',
      },
    },
  },
  gate: {
    help: 'Check merge readiness only; does not merge',
    options: {
      checks: { kind: 'string', required: true },
      review: { kind: 'string', required: true },
      ...AUTHORIZATION,
      ...REQUIRES_TAG,
    },
  },
  review: {
    help: 'Save the review of one commit, which merge and automerge read; refuses a level below the one its diff calls for, a same-agent review where that is standard or deep, a deep round past deep_review_rounds, a fix-diff review after a deep or fix-diff review that left blocker or major findings, a lighter review after a deep one that left them, and a weaker record over the one saved for that head',
    options: {
      'reviewed-head': { kind: 'string', required: true, about: 'full SHA the review covered' },
      reviewer: { kind: 'string', required: true, choices: ['same-agent', 'independent', 'user'] },
      'review-notes': { kind: 'string', required: true, about: 'what was reviewed and found' },
      level: { kind: 'string', required: true, choices: REVIEW_LEVELS },
      scope: {
        kind: 'string',
        choices: REVIEW_SCOPES,
        about: 'whole change (default) or only the fix diff since the last review',
      },
      'blocking-findings': {
        kind: 'string',
        required: true,
        about: 'how many blocker or major findings are unresolved, as a whole number (0 when none)',
      },
      'round-reason': {
        kind: 'string',
        about: 'why an extra whole deep round is needed after the limit',
      },
      'owner-approved': {
        kind: 'string',
        about:
          "the owner's own reply in this session choosing this refused review, quoted exactly; never a paraphrase, file, earlier approval or agent's message",
      },
      model: {
        kind: 'string',
        about:
          'the model and effort the review ran on, as `solo models` resolved them: "<host> <model> <effort>"',
      },
    },
  },
  brief: {
    help: "Print the paragraph to paste into a sub-agent's brief so its delivery goes through this helper",
  },
  merge: {
    help: 'Merge the PR at the reviewed head once every requirement holds; starts a task record if there is none',
    options: {
      review: {
        kind: 'string',
        about:
          'review JSON file; or give the review inline with the next four; without either, the review saved for HEAD',
      },
      'reviewed-head': {
        kind: 'string',
        about: 'full SHA the review covered; alone, uses the review `review` saved for it',
      },
      reviewer: { kind: 'string', choices: ['same-agent', 'independent', 'user'] },
      'review-notes': { kind: 'string', about: 'what was reviewed and found' },
      'blocking-findings': {
        kind: 'string',
        about:
          'how many blocker or major findings are unresolved, as a whole number (0 when none); required inline',
      },
      method: { kind: 'string', choices: MERGE_METHODS },
      ...AUTHORIZATION,
      ...REQUIRE,
      ...REQUIRES_TAG,
    },
    positionals: ['pr'],
  },
  automerge: {
    help: 'Hand the PR to automerge once its head has a clean saved review, record it and wait for the merge',
    options: {
      label: {
        kind: 'string',
        about: 'merge label a workflow acts on, such as automerge; without it, GitHub auto-merge',
      },
      method: { kind: 'string', choices: MERGE_METHODS },
      'no-wait': { kind: 'flag', about: 'hand off and return; run wait-merge next' },
      timeout: { kind: 'string', about: 'seconds to wait before giving up (default 540)' },
      interval: {
        kind: 'string',
        about: 'seconds between reads (default 60; doubles while GitHub limits requests)',
      },
      'runs-due': {
        kind: 'string',
        about:
          'seconds GitHub gets to start workflow runs for the head before the PR is closed and reopened once (default 180)',
      },
      ...AUTHORIZATION,
      ...REQUIRE,
      ...REQUIRES_TAG,
    },
    positionals: ['pr'],
  },
  'wait-merge': {
    help: 'Wait for a PR handed to automerge to merge, close or fail a required check, then say what to do next',
    options: {
      timeout: { kind: 'string', about: 'seconds to wait before giving up (default 540)' },
      interval: {
        kind: 'string',
        about: 'seconds between reads (default 60; doubles while GitHub limits requests)',
      },
      ...REQUIRE,
    },
    positionals: ['pr'],
  },
  'wait-runs': {
    help: 'Wait for the workflow runs a merge commit started (a release, a tag) to finish, then say how they ended',
    options: {
      timeout: { kind: 'string', about: 'seconds to wait before giving up (default 1800)' },
      interval: { kind: 'string', about: 'seconds between reads (default 30)' },
      settle: {
        kind: 'string',
        about:
          'seconds with every run finished and none new before it counts as done (default 120)',
      },
      'stop-waiting': {
        kind: 'string',
        about:
          'give up the wait, with the reason: clears the record, and the runs stay unconfirmed',
      },
    },
    positionals: ['commit'],
  },
  handoff: {
    help: 'Pass the wait on a PR handed to automerge to another session, so the turn guard here lets go',
    options: {
      to: {
        kind: 'string',
        required: true,
        about: 'the session that now waits on the merge, by its name or ID',
      },
      worktree: {
        kind: 'string',
        about: "that session's worktree of this repo, whose turn guard then holds it instead",
      },
    },
    positionals: ['pr'],
  },
  worktree: {
    help: 'Create a task-owned worktree, or record one made outside Solo with --adopt; starts a task record if there is none',
    options: {
      ref: { kind: 'string', about: 'commit the new worktree starts from (default: HEAD)' },
      goal: {
        kind: 'string',
        about: 'the goal of the task record it starts when there is none (default: from --ref)',
      },
      adopt: {
        kind: 'flag',
        about: 'record an existing linked worktree of this repo so cleanup can remove it',
      },
    },
    positionals: ['path'],
  },
  cleanup: {
    help: 'Remove a task-owned worktree whose work is preserved; run worktree --adopt first for one Solo did not create',
    options: { 'preserved-ref': { kind: 'string', required: true } },
    positionals: ['path'],
  },
  report: { help: 'Print a shareable text report from a JSON summary', positionals: ['content'] },
  'qa-check': {
    help: 'Validate a QA run against its scenario: qa-check <scenario> <run>, or --scenario and --run',
    options: {
      scenario: { kind: 'string', about: 'the scenario JSON file' },
      run: { kind: 'string', about: 'the run JSON file' },
      json: { kind: 'flag', about: 'print { consistent, problems, notes } as JSON' },
    },
    positionals: ['[scenario]', '[run]'],
  },
  'qa-compare': {
    help: 'Compare with/without-plugin runs',
    positionals: ['scenario', 'with', 'without'],
  },
  'docs-check': {
    help: 'Check instructions and docs against the repository: paths, links and anchors, package scripts and Solo names; exits 1 on problems',
    options: {
      'one-sentence-per-line': {
        kind: 'flag',
        about: 'also report prose lines that hold more than one sentence',
      },
    },
  },
  'retired-names': {
    help: 'Find retired Solo plugin, repository, helper and skill names in instructions, the Codex marketplace file and hooks',
  },
};

type Parsed = Record<string, string | boolean | string[] | undefined> & {
  _: string[];
  rest: string[];
};

type Globals = { repo?: string; task?: string };

function parse(command: string, args: string[], globals: Globals): Parsed {
  const spec = COMMANDS[command] as Spec;
  const options = spec.options ?? {};
  const out: Parsed = { _: [], rest: [] };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === '--' && spec.rest) {
      out.rest = args.slice(i + 1);
      break;
    }
    if (arg.startsWith('--')) {
      const [name, inline] = arg.slice(2).split(/=(.*)/s, 2) as [string, string | undefined];
      if (name === 'repo' || name === 'task') {
        // Global options may follow the command too; anything after `--` stays the command's.
        const value = inline ?? args[++i];
        if (value === undefined) throw new WorkflowError(`--${name} needs a value`);
        if (globals[name] !== undefined && globals[name] !== value) {
          throw new WorkflowError(`--${name} given twice`);
        }
        globals[name] = value;
        continue;
      }
      const option = options[name];
      if (!option) {
        const valid = Object.keys(options).map((item) => `--${item}`);
        const list = valid.length ? valid.join(', ') : 'none (global: --repo, --task)';
        throw new WorkflowError(
          `${command}: unknown option --${name}; \`${command} --help\` lists its options (valid: ${list})`,
        );
      }
      if (option.kind === 'flag') {
        // A flag takes no value: --authorized=false must never read as a grant.
        if (inline !== undefined) throw new WorkflowError(`${command}: --${name} takes no value`);
        out[name] = true;
        continue;
      }
      const value = inline ?? args[++i];
      if (value === undefined) throw new WorkflowError(`${command}: --${name} needs a value`);
      if (option.choices && !option.choices.includes(value)) {
        throw new WorkflowError(
          `${command}: --${name} must be one of ${option.choices.join(', ')}`,
        );
      }
      if (option.kind === 'list') out[name] = [...((out[name] as string[]) ?? []), value];
      else out[name] = value;
    } else if (spec.rest && !spec.positionals) {
      out.rest = args.slice(i);
      break;
    } else out._.push(arg);
  }
  const missing = Object.entries(options)
    .filter(([name, option]) => option.required && out[name] === undefined)
    .map(([name, option]) => `--${name} is required${option.about ? ` (${option.about})` : ''}`);
  if (missing.length) throw new WorkflowError(`${command}: ${missing.join('; ')}`);
  const wanted = spec.positionals ?? [];
  const variadic = /\.\.\.\]?$/.test(wanted.at(-1) ?? '');
  const least = wanted.filter((name) => !name.startsWith('[')).length;
  if (out._.length < least || (!variadic && out._.length > wanted.length)) {
    const lists = Object.entries(options)
      .filter(([, option]) => option.kind === 'list')
      .map(([name]) => `--${name}`);
    const hint =
      !wanted.length && lists.length
        ? ` (got ${out._.map((item) => JSON.stringify(item)).join(' ')}; repeat ${lists.join('/')})`
        : '';
    throw new WorkflowError(`${command}: expects ${wanted.join(' ') || 'no arguments'}${hint}`);
  }
  return out;
}

/** Whether --help or -h stands where `parse` would read an option name, not as a value or `run`'s argv. */
function wantsHelp(command: string, args: string[]): boolean {
  const spec = COMMANDS[command] as Spec;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === '--help' || arg === '-h') return true;
    if (arg === '--') return false;
    if (arg.startsWith('--')) {
      const name = arg.slice(2).split('=')[0] as string;
      const flag = (spec.options?.[name]?.kind ?? 'flag') === 'flag';
      if (!arg.includes('=') && (name === 'repo' || name === 'task' || !flag)) i++;
    } else if (spec.rest && !spec.positionals) return false;
  }
  return false;
}

function commandHelp(command: string): string {
  const spec = COMMANDS[command] as Spec;
  const positionals = (spec.positionals ?? [])
    .map((name) => (name.startsWith('[') ? name : `<${name}>`))
    .join(' ');
  const lines = [
    `usage: sh scripts/solo ${command}${positionals ? ` ${positionals}` : ''} [--repo <path>] [--task <id>]${spec.options ? ' [options]' : ''}${spec.rest ? ' -- <argv...>' : ''}`,
    '',
    spec.help,
  ];
  const options = Object.entries(spec.options ?? {});
  if (options.length) lines.push('', 'options:');
  for (const [name, option] of options) {
    const value =
      option.kind === 'flag' ? '' : option.choices ? ` <${option.choices.join('|')}>` : ' <value>';
    const notes = [
      option.required ? 'required' : '',
      option.kind === 'list' ? 'may repeat' : '',
      option.about ?? '',
    ].filter(Boolean);
    lines.push(`  --${name}${value}${notes.length ? `  ${notes.join('; ')}` : ''}`);
  }
  return `${lines.join('\n')}\n`;
}

function usage(): string {
  const width = Math.max(...Object.keys(COMMANDS).map((name) => name.length));
  return [
    'usage: sh scripts/solo <command> [--repo <path>] [--task <id>] [options]  (--repo/--task may also come first)',
    '',
    ...Object.entries(COMMANDS).map(([name, spec]) => `  ${name.padEnd(width)}  ${spec.help}`),
  ].join('\n');
}

/**
 * After a handed-off PR merged at its reviewed head, notes the merge on the task record (the named
 * one, else this worktree's own), so the record doesn't sit unfinished and hold up later merges.
 */
function noteMerge<
  T extends { status: string; pr?: string | number; head?: string; handed_off_from?: string },
>(
  repo: string,
  task: string | undefined,
  outcome: T,
): T | (T & { task_record: string }) | (T & { task_record_error: string }) {
  // Only a reviewed head `solo automerge` handed off counts, and without --task only the record of
  // the worktree that handed it off: a wait on someone else's PR finishes nothing here.
  const from = outcome.handed_off_from;
  if (outcome.status !== 'merged' || !outcome.head || outcome.pr === undefined || !from)
    return outcome;
  const name = task ?? defaultTask(repo);
  try {
    if (
      !task &&
      realOrSelf(from) !== realOrSelf(gitRun(repo, ['rev-parse', '--show-toplevel']).stdout.trim())
    )
      return outcome;
    const store = new Store(repo, name);
    if (!store.exists()) return outcome;
    const extra = outcome as { via?: string; merge_commit?: string };
    store.recordMerged({
      pr: String(outcome.pr),
      head: outcome.head,
      by: extra.via ?? 'auto-merge or a merge label',
      ...(extra.merge_commit ? { merge_commit: extra.merge_commit } : {}),
    });
    return { ...outcome, task_record: name };
  } catch (error) {
    // The PR merged either way; say why the record didn't learn it.
    return { ...outcome, task_record_error: (error as Error).message };
  }
}

/** The physical path, or the path as given when it can't be resolved. */
function realOrSelf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/** The merge permission answers a named task keeps, or undefined when it keeps none. */
function rememberedGate(repo: string, task: string): GateAnswers | undefined {
  const store = new Store(repo, task);
  return store.exists() ? liveGate(store.load()) : undefined;
}

/**
 * Short view of a saved task, led by what happened and the ID to pass as --task later; `resume`
 * prints the full record.
 */
function summary(data: Task, status: string, task: string) {
  const last = data.increments.at(-1);
  return {
    status,
    task,
    goal: data.goal,
    phase: data.phase,
    next_action: data.next_action,
    acceptance: last?.acceptance ?? null,
    increments: `${data.increments.length}/${data.budget_increments ?? 'unbounded'}`,
    end_state: data.end_state,
    head: data.snapshot.head,
    branch: data.snapshot.branch,
    dirty_entries: data.snapshot.status.length,
    fingerprint: data.snapshot.fingerprint,
    ...(data.gate_answers
      ? {
          gate_answers: liveGate(data)
            ? data.gate_answers
            : { ...data.gate_answers, expired: true },
        }
      : {}),
  };
}

function json(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** The four review fields given inline, with "none" read as a stated zero. */
function inlineReview(args: Parsed) {
  const count = args['blocking-findings'] as string | undefined;
  // A review states its count; an unstated one never reads as zero, and the gate refuses it.
  // "none" is a stated zero: agents write it often enough that refusing it only cost a rerun.
  const findings =
    count !== undefined && /^none$/i.test(count)
      ? 0
      : count !== undefined && /^\d+$/.test(count)
        ? Number(count)
        : undefined;
  return {
    head: args['reviewed-head'] as string | undefined,
    reviewer: args.reviewer as string | undefined,
    notes: args['review-notes'] as string | undefined,
    blocking_findings: findings,
  };
}

/**
 * The review a merge relies on: a JSON file, the same four fields given inline, or the review
 * `solo review` saved for `--reviewed-head` alone or, with no review flags, for HEAD. A file or
 * inline review must pass the rules `solo review` applies against the change's saved records.
 */
function reviewFrom(
  args: Parsed,
  repo: string,
  base?: string,
  cap?: number,
  policy?: ReviewPolicy,
): object {
  const unsaved = (review: object) => {
    const problems = unsavedReviewProblems(repo, review, cap, base, policy);
    if (problems.length) throw new WorkflowError(`merge: ${problems.join('; ')}`);
    return review;
  };
  const checkedSaved = (review: Review) => {
    const problems = savedLevelProblems(repo, review, base, policy);
    if (problems.length) throw new WorkflowError(`merge: ${problems.join('; ')}`);
    return review;
  };
  const inline = ['reviewed-head', 'reviewer', 'review-notes', 'blocking-findings'].filter(
    (name) => args[name] !== undefined,
  );
  if (args.review !== undefined) {
    if (inline.length)
      throw new WorkflowError('merge: give --review or the inline review, not both');
    return unsaved(json(args.review as string) as object);
  }
  // --reviewed-head alone names the commit whose saved review the merge relies on.
  if (inline.length === 1 && inline[0] === 'reviewed-head') {
    const named = args['reviewed-head'] as string;
    const saved = loadReview(repo, named);
    if (saved) return checkedSaved(saved);
    throw new WorkflowError(
      `merge: no review is saved for ${named}: save it with \`solo review --reviewed-head ${named} --reviewer <kind> --level <level> --review-notes <text> --blocking-findings <n>\`, or give those three on merge too`,
    );
  }
  if (inline.length) return unsaved(inlineReview(args));
  const head = inventory(repo).head;
  const saved = loadReview(repo, head);
  if (saved) return checkedSaved(saved);
  const below = lastReviewedBefore(repo, head, base);
  throw new WorkflowError(
    below
      ? `merge: ${unreviewedCommits(below.head, below.after, head)}`
      : 'merge: needs a review: `solo review --reviewed-head <sha> --reviewer <kind> --level <level> --review-notes <text> --blocking-findings <n>` first, or the same four on merge, or --review <file>',
  );
}

/** The paragraph a parent pastes into a sub-agent's brief for delivery in this repo. */
function brief(repo: string, settings: ReturnType<typeof load>['config']): string {
  const solo = `sh ${JSON.stringify(launcher)}`;
  const checks = settings.required_checks?.length
    ? settings.required_checks.join(', ')
    : "the base branch's protection rules";
  const policy = settings.merge ?? DEFAULTS.merge;
  return [
    `Deliver through the Sidecut Solo helper, \`${solo}\` (add \`--repo <worktree>\` when running elsewhere), never a raw gh merge, auto-merge or merge label: in this repo the merge guard refuses gh merges and the turn guard catches a handoff made outside it. That path is where the plugin is installed now; if it's gone when you run it, the plugin was updated or moved: stop and ask your parent for a fresh \`solo brief\` rather than searching for another copy.`,
    `Before dispatch, run solo review-ready --level <level> --scope <scope> --checks FILE per solo-review-code and stop on refusal. Push with \`solo push\`, then record the review of that head with \`solo review --reviewed-head <full sha> --reviewer same-agent|independent|user --level light|standard|deep --review-notes <text> --blocking-findings <n> --model <the model and effort it ran on>\` (start a reviewer on the model \`solo models\` resolves for your host, never a name from memory; \`--scope fix-diff\` for a review of only the fix, after a light or standard review of the whole change or any review with no blocker or major findings; never after a fix-diff review that left them, when the next whole review is at least the change's strongest level, and never while a deep review that left them isn't cleared by a later deep one: until then every review is a deep review of the whole change). Any commit after it, a fix included, needs its own review first. After ${settings.deep_review_rounds ?? DEFAULTS.deep_review_rounds} deep rounds the helper refuses another whole deep round: stop before starting one and report to your parent, who asks the owner. Never pass \`--owner-approved\` yourself: its words must be the owner's own reply to that decision, quoted exactly. Never raise deep_review_rounds to get past it.`,
    `Run \`solo checks <pr> --reviewed-head <full sha>\`: every required check (${checks}) must pass on that exact head, and missing, queued, skipped, cancelled or failed are not passes.`,
    `Merge with \`solo merge <pr>\`, or hand it to automerge with \`solo automerge <pr>\` (merge policy: ${policy}; merge refuses a stacked PR until the one below it merges). After a merge or release, wait until the provider confirms it before reporting or going idle.`,
    (settings.commit_style ?? DEFAULTS.commit_style) === 'conventional'
      ? 'Write every commit subject and pull request title as a Conventional Commit, `type(scope): summary`, with the version in parentheses on a release; a squash merge takes the title as the subject on main.'
      : "Write commit subjects and pull request titles in the style of the repo's last 20 commit subjects.",
    'Never skip Git hooks (--no-verify). The brief above says whether proposing or making follow-ups is in scope; if it says nothing, report them and leave them undone.',
    `Repo: ${repo}`,
  ].join(' ');
}

async function main(argv: string[]): Promise<number> {
  if (process.env.SOLO_CLI_LOCAL === '1') {
    const [flag, repo, command, ...rest] = argv;
    if (
      flag !== '--repo' ||
      !repo ||
      !command ||
      !['config', 'inventory', 'checks'].includes(command) ||
      (command === 'config' && rest.length > 0) ||
      (command === 'inventory' && rest.length > 0) ||
      (command === 'checks' && (rest.length !== 1 || !/^[1-9]\d*$/.test(rest[0] ?? '')))
    ) {
      throw new WorkflowError('Read-only CLI allows only config, inventory, or checks <PR>');
    }
  }
  const leading: Globals = {};
  while (argv[0] === '--repo' || argv[0] === '--task') {
    const [flag, value] = argv.splice(0, 2);
    if (value === undefined) throw new WorkflowError(`${flag} needs a value`);
    leading[flag === '--repo' ? 'repo' : 'task'] = value;
  }
  const [command, ...rest] = argv;
  if (command === 'help' && rest[0] && COMMANDS[rest[0]]) {
    process.stdout.write(commandHelp(rest[0]));
    return 0;
  }
  if (command && COMMANDS[command] && wantsHelp(command, rest)) {
    process.stdout.write(commandHelp(command));
    return 0;
  }
  if (
    !command ||
    command === '--help' ||
    command === '-h' ||
    command === 'help' ||
    !COMMANDS[command]
  ) {
    if (command && !['--help', '-h', 'help'].includes(command)) {
      // Name the word: the whole usage alone left agents guessing which part was wrong.
      console.error(`Blocked: unknown command '${command}'; the commands are below`);
      console.error(usage());
      return 2;
    }
    console.log(usage());
    return 0;
  }
  const later: Globals = {};
  const args = parse(command, rest, later);
  for (const name of ['repo', 'task'] as const) {
    const first = leading[name];
    if (first !== undefined && later[name] !== undefined && first !== later[name]) {
      throw new WorkflowError(`--${name} given twice`);
    }
  }
  let repo = leading.repo ?? later.repo;
  // Resolved only now: --help and an explicit --repo must work from a deleted directory.
  repo ??= cwd();
  const explicitTask = leading.task ?? later.task;
  const loaded = load(repo);
  const settings = loaded.config;
  if (
    loaded.problems.length &&
    ['checks', 'merge', 'automerge', 'gate', 'authorization', 'review', 'brief'].includes(command)
  ) {
    // A broken settings file must not quietly drop a rule such as merge = "never".
    throw new WorkflowError(`fix Sidecut Solo settings first: ${loaded.problems.join('; ')}`);
  }
  // Per-command checks extend repo policy; they must never silently replace it.
  const required = [
    ...new Set([
      ...(settings.required_checks ?? []),
      ...((args['require-check'] as string[]) ?? []),
    ]),
  ];
  // The answers given on this command line, kept on a named task when given to start.
  const given = {
    ...(args.authorized ? { authorized: true as const } : {}),
    ...(args['publication-authorized'] ? { publication_authorized: true as const } : {}),
    ...(args['publication-effect']
      ? { publication_effect: args['publication-effect'] as string }
      : {}),
    ...(args['host-scope'] ? { host_scope: args['host-scope'] as string } : {}),
  };
  const permission = () => {
    // A flag wins; then what the user answered when starting this named task; then the settings.
    const kept =
      explicitTask && command !== 'start' ? rememberedGate(repo, explicitTask) : undefined;
    const from: Record<string, string> = {};
    const pick = <T>(
      key: 'authorized' | 'publication_authorized' | 'publication_effect',
      setting?: T,
    ): T | undefined => {
      if (given[key] !== undefined) return given[key] as T;
      if (kept?.[key] !== undefined) {
        from[key] =
          `task ${explicitTask} (given ${kept.at} for "${kept.goal}", until ${kept.until})`;
        return kept[key] as T;
      }
      if (setting !== undefined && setting !== 'unknown') {
        from[key] = loaded.sources?.[key] ?? '.solo/config.toml';
        return setting;
      }
      return undefined;
    };
    const resolved = resolveAuthorization(settings.merge ?? DEFAULTS.merge, {
      userMerge: Boolean(pick('authorized')),
      userPublication: Boolean(pick('publication_authorized')),
      publicationEffect: pick('publication_effect', settings.publication_effect) ?? 'unknown',
      hostScope: (args['host-scope'] as string) ?? 'unknown',
    });
    return Object.keys(from).length ? { ...resolved, answered_by: from } : resolved;
  };
  const requiredTags = (args['requires-tag'] as string[] | undefined) ?? [];
  // Checked before anything else, so a malformed value is refused at once.
  for (const value of requiredTags) parseRequiredTag(value);
  /** Each tag another repository must have published before this merge, still missing. */
  const tagProblems = () => (requiredTags.length ? requiredTagProblems(repo, requiredTags) : []);
  /** What still stops a merge the user asked for; one refusal names them all. */
  const mergeProblems = (resolved: ReturnType<typeof permission>) => {
    if (resolved.merge_vetoed)
      throw new WorkflowError('repo settings set merge = "never"; configuration veto');
    const problems: string[] = [];
    if (resolved.missing_user_authorizations.includes('merge'))
      problems.push('the user has not allowed this merge (--authorized)');
    if (resolved.missing_user_authorizations.includes('publication'))
      problems.push(
        'merging publishes a release the user has not allowed (--publication-authorized)',
      );
    if (resolved.publication_effect === 'unknown')
      problems.push('inspect what merging triggers first (--publication-effect none or automatic)');
    if (resolved.host_scope !== 'allowed')
      problems.push(
        `host permission scope is ${resolved.host_scope.replace('_', ' ')}; use the native tool approval flow (--host-scope)`,
      );
    problems.push(...tagProblems());
    return problems;
  };
  const positional = (index: number) => args._[index] as string;
  // A worktree Git can't read is skipped, never fatal; say so wherever worktrees are read.
  if (['start', 'worktree', 'delete-merged', 'cleanup'].includes(command)) {
    let warnings: string[] = [];
    try {
      warnings = worktreeWarnings(worktrees(repo));
    } catch {
      // The command itself reports why the repository can't be read.
    }
    for (const warning of warnings) console.error(`Warning: ${warning}`);
  }
  let result: unknown;
  switch (command) {
    case 'config': {
      const modes = ['init', 'migrate', 'refresh', 'answer'].filter((mode) => args[mode]);
      if (modes.length > 1)
        throw new WorkflowError('config: pick one of --init, --migrate, --refresh, --answer');
      const mode = modes[0];
      if (args.personal && mode !== 'answer')
        throw new WorkflowError('config: --personal goes with --answer');
      if (args.explain) {
        if (mode || args.write || args.set)
          throw new WorkflowError(
            'config: --explain goes alone; it shows settings and changes nothing',
          );
        result = { ...explainSettings(loaded), problems: loaded.problems };
        break;
      }
      if (!mode) {
        if (args.write || args.set)
          throw new WorkflowError(
            'config: --write and --set go with --init, --migrate, --refresh or --answer',
          );
        result = {
          ...loaded,
          stale_settings: stalePins(settings, cachedLister(), loaded.sources),
        };
        break;
      }
      if (args.set && mode !== 'init') throw new WorkflowError('config: --set goes with --init');
      const known = new Set(Object.keys(KEYS));
      const plan =
        mode === 'init'
          ? planInit(loaded.root, (args.set as string[]) ?? [], known)
          : mode === 'migrate'
            ? planMigrate(loaded.root, known)
            : mode === 'answer'
              ? planAnswer(loaded.root, args.answer as string[], known, Boolean(args.personal))
              : planRefresh(loaded.root, known);
      const written = Boolean(args.write) && plan.changes.length > 0;
      const diff = plan.changes.length ? diffOf(loaded.root, plan.changes) : '';
      if (written) applySettings(loaded.root, plan);
      result = {
        mode,
        written,
        changes: plan.changes.map(({ path, action, from }) => ({
          path,
          action,
          ...(from ? { from } : {}),
        })),
        unread: plan.unread,
        notes: plan.notes,
        diff,
        ...(written || !plan.changes.length
          ? {}
          : {
              next:
                mode === 'answer'
                  ? "Nothing is written yet. Rerun with --write to save the user's answers; their reply to the setting's question is the yes."
                  : "Nothing is written yet. Show the user this diff and stop: rerun with --write only after their yes to it, in a reply that came after they saw it. A request to set up or refresh the settings isn't that yes, and neither is a hand edit of the file instead.",
            }),
      };
      break;
    }
    case 'models':
      result = models(
        settings,
        { host: args.host as string | undefined, tier: args.tier as string | undefined },
        cachedLister(),
      );
      break;
    case 'packs': {
      // Paths after --files are more paths to match, as `--files a b` reads.
      const files = [...((args.files as string[]) ?? []), ...args._];
      if (args._.length && !args.files)
        throw new WorkflowError(`packs: put the paths after --files: --files ${args._.join(' ')}`);
      if (files.length && args.diff)
        throw new WorkflowError('packs: pick one of --files and --diff');
      result = packsCommand(
        repo,
        files.length ? files : undefined,
        args.diff as string | undefined,
        Boolean(args.offline),
      );
      break;
    }
    case 'inventory': {
      const state = inventory(repo);
      for (const warning of state.warnings) console.error(`Warning: ${warning}`);
      result =
        args.source !== undefined || args.base !== undefined || args.document !== undefined
          ? {
              ...state,
              documents: documentStatus(
                state.root,
                String(args.source ?? ''),
                String(args.base ?? ''),
                (args.document as string[] | undefined) ?? [],
              ),
            }
          : state;
      break;
    }
    case 'remote-state': {
      const remote = (args.remote as string) ?? 'origin';
      const state = freshRemoteState(
        repo,
        remote,
        (args['version-path'] as string[] | undefined) ?? [],
      );
      const versions = state.versions as
        | { version_path: string; local_version: string }[]
        | undefined;
      if (versions?.length) {
        const claims = versionClaims(repo, remote, String(state.default_branch), versions);
        if (claims === null) {
          state.open_prs = 'unchecked';
          console.error(
            "Warning: open pull requests' versions went unchecked (GitHub or their heads couldn't be read); check that no other open PR bumps to the same version",
          );
        } else if (claims.length) {
          throw new WorkflowError(
            `release version collision: ${claims.map((claim) => `open PR #${claim.pr} (${claim.branch}) also sets ${claim.version_path} to ${claim.version}`).join('; ')}; take a version no open PR claims, or reconcile before shipping`,
          );
        } else state.open_prs = 'no other claims';
      }
      result = state;
      break;
    }
    case 'push':
      result = push(repo, settings.base_branch, {
        to: args.to as string | undefined,
        remote: args.remote as string | undefined,
      });
      break;
    case 'user-facing': {
      const named = settings.base_branch;
      // The remote's copy of base_branch, when there is one: a local base branch is often stale
      // in a worktree, or missing, and would count files from already-merged changes.
      const remote =
        named && gitRun(repo, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${named}`]);
      const base = (args.base as string) ?? (remote && !remote.code ? `origin/${named}` : named);
      if (!base) throw new WorkflowError('user-facing: pass --base, or set base_branch');
      result = userFacing(
        repo,
        base,
        args.head as string | undefined,
        settings.review as ReviewPolicy | undefined,
      );
      break;
    }
    case 'authorization': {
      const branch =
        settings.base_branch ||
        gitRun(repo, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
          .stdout.trim()
          .replace(/^origin\//, '') ||
        undefined;
      // Evidence beside the answer, never in place of it.
      result = { ...permission(), publication_inference: inferPublication(repo, branch) };
      break;
    }
    case 'merged':
      result = listMerged(repo, args.into as string, args._);
      break;
    case 'delete-merged':
      result = deleteMerged(repo, args.into as string, args._);
      break;
    case 'fetch':
      result = fetchRemote(repo, (args.remote as string) ?? 'origin');
      break;
    case 'delete-remote-merged':
      result = deleteRemoteMerged(
        repo,
        args.into as string,
        args._,
        (args.remote as string) ?? 'origin',
      );
      break;
    case 'report':
      process.stdout.write(textReport(json(positional(0))));
      return 0;
    case 'qa-check': {
      const named = [args.scenario, args.run].filter((v) => v !== undefined).length;
      if (named && args._.length)
        throw new WorkflowError(
          'qa-check: give the files as <scenario> <run> or with --scenario and --run, not both',
        );
      const [scenario, run] = named
        ? [args.scenario as string | undefined, args.run as string | undefined]
        : [positional(0), positional(1)];
      if (!scenario || !run)
        throw new WorkflowError(
          'qa-check: expects <scenario> <run>, or --scenario <file> --run <file>',
        );
      return qaCommand(command, [scenario, run], Boolean(args.json));
    }
    case 'qa-compare':
      return qaCommand(command, [positional(0), positional(1), positional(2)]);
    case 'docs-check':
      result = docsCheck(repo, { oneSentencePerLine: Boolean(args['one-sentence-per-line']) });
      break;
    case 'retired-names':
      result = retiredNames(repo);
      break;
    case 'review-ready': {
      const candidate = reviewReady(repo, json(args.checks as string));
      const range = checkReviewPlan(
        repo,
        candidate.head,
        args.level as string,
        (args.scope as string | undefined) ?? 'whole',
        settings.deep_review_rounds ?? DEFAULTS.deep_review_rounds,
        settings.base_branch,
        settings.review as ReviewPolicy | undefined,
      );
      result = { ...candidate, range };
      break;
    }
    case 'review':
      result = saveReview(
        repo,
        {
          ...inlineReview(args),
          round_reason: args['round-reason'] as string | undefined,
          level: args.level as string,
          scope: args.scope as string | undefined,
          model: args.model as string | undefined,
        },
        settings.deep_review_rounds ?? DEFAULTS.deep_review_rounds,
        settings.base_branch,
        true,
        args['owner-approved'] as string | undefined,
        settings.review as ReviewPolicy | undefined,
      );
      break;
    case 'brief':
      process.stdout.write(`${brief(repo, settings)}\n`);
      return 0;
    case 'checks': {
      const seen = collectChecks(
        repo,
        positional(0),
        required,
        args['reviewed-head'] as string | undefined,
      );
      const next = missingRunsNext(repo, positional(0), seen);
      result = next ? { ...seen, next } : seen;
      break;
    }
    case 'automerge': {
      const resolved = permission();
      result = notePublishing(
        repo,
        noteMerge(
          repo,
          explicitTask,
          await automerge(repo, positional(0), {
            label: args.label as string | undefined,
            method: (args.method as string) ?? settings.merge_method ?? DEFAULTS.merge_method,
            problems: mergeProblems(resolved),
            publicationEffect: resolved.publication_effect,
            policy: settings.review as ReviewPolicy | undefined,
            require: required,
            base: settings.base_branch,
            wait: !args['no-wait'],
            timeoutS: Number(args.timeout ?? 540),
            intervalS: Number(args.interval ?? 60),
            runsDueS: Number(args['runs-due'] ?? 180),
          }),
        ),
        resolved.publication_effect,
      );
      break;
    }
    case 'wait-runs':
      result = await waitRuns(
        repo,
        positional(0),
        Number(args.timeout ?? 1800),
        Number(args.interval ?? 30),
        Number(args.settle ?? 120),
        args['stop-waiting'] as string | undefined,
      );
      break;
    case 'handoff':
      result = handOff(repo, positional(0), args.to as string, args.worktree as string | undefined);
      break;
    case 'wait-merge': {
      const waited = await waitMerge(
        repo,
        positional(0),
        required,
        Number(args.timeout ?? 540),
        Number(args.interval ?? 60),
      );
      // The handoff kept what merging publishes; for an older record, the flags, task or settings say.
      result = notePublishing(
        repo,
        noteMerge(repo, explicitTask, waited),
        waited.publication_effect ?? permission().publication_effect,
      );
      break;
    }
    case 'gate': {
      const resolved = permission();
      const judged = gate(
        inventory(repo).head,
        json(args.checks as string),
        resolved.ready,
        json(args.review as string) as object,
      );
      const waiting = tagProblems();
      result = {
        ...judged,
        ...(waiting.length
          ? {
              allowed: false,
              reasons: [...judged.reasons, ...waiting],
              next: waiting.join('; '),
            }
          : {}),
        authorization: resolved,
      };
      break;
    }
    default: {
      // Without --task, each worktree uses its own default record (see defaultTask), and cleanup
      // uses the record that holds the worktree it's given.
      let task = explicitTask ?? defaultTask(repo);
      if (!explicitTask && command === 'cleanup' && positional(0)) {
        const given = resolve(positional(0));
        const path = existsSync(given) ? realpathSync(given) : given;
        task = new Store(repo, task, command).ownerElsewhere(path)?.name ?? task;
      }
      const store = new Store(repo, task, command);
      /** Start a record for a command that always runs under one, unless other work is uncertain. */
      const ensureRecord = (goal: string, before: string, purpose: string) => {
        if (store.exists()) return;
        const open = store.openElsewhere();
        if (open.length)
          throw new WorkflowError(
            `Task ${open.map((name) => `'${name}'`).join(', ')} still has uncertain work; resume and reconcile it before ${before} under a new task record`,
          );
        store.start(
          goal,
          [],
          undefined,
          command === 'worktree' && args.adopt && args.goal === undefined ? 'adopt' : true,
        );
        console.error(`Started task record '${task}' for ${purpose}.`);
      };
      if (command === 'start') {
        const budget = args.budget === undefined ? undefined : Number(args.budget);
        if (budget !== undefined && !Number.isInteger(budget))
          throw new WorkflowError('--budget must be a whole number');
        // Only the answer that asks for more permission is kept: whether a merge publishes nothing
        // depends on what each PR changes, so "none" is checked and given merge by merge.
        // Host scope is this session's approval mode, not the user's answer: it is never kept.
        if (given.host_scope)
          throw new WorkflowError(
            "start: --host-scope describes this session's tool approval, so it isn't kept on a task; give it on each command",
          );
        if (given.publication_effect === 'none')
          throw new WorkflowError(
            'start: --publication-effect none is checked merge by merge, since a PR can add publishing; give it on each merge instead',
          );
        if (Object.keys(given).length && !explicitTask)
          throw new WorkflowError(
            "start: merge permission answers are kept only on a named task: pass --task NAME, so another worktree's default record never inherits them",
          );
        const started = store.start(positional(0), (args.constraint as string[]) ?? [], budget);
        result = summary(
          Object.keys(given).length ? store.rememberGate(given) : started,
          'started',
          store.name,
        );
      } else if (command === 'resume') result = args.peek ? store.peek() : store.resume();
      else if (command === 'reconcile')
        result = summary(store.reconcile(args.found as string), 'reconciled', store.name);
      else if (command === 'checkpoint') {
        result = summary(
          store.checkpoint(positional(0), args.next as string, args.acceptance as string),
          'checkpointed',
          store.name,
        );
      } else if (command === 'run') {
        result = await run(store, args.key as string, args.rest, Number(args.timeout ?? 120));
      } else if (command === 'merge') {
        const review = reviewFrom(
          args,
          repo,
          settings.base_branch,
          settings.deep_review_rounds ?? DEFAULTS.deep_review_rounds,
          settings.review as ReviewPolicy | undefined,
        );
        const resolved = permission();
        // Collected with every other unmet requirement, so one refusal names them all.
        const problems = mergeProblems(resolved);
        // A merge always runs under a task record, so a crash mid-merge is recoverable; a short
        // task gets one here instead of being refused.
        ensureRecord(`Merge PR ${positional(0)}`, 'merging', 'this merge');
        result = notePublishing(
          repo,
          merge(
            store,
            positional(0),
            resolved.merge_authorized,
            review,
            (args.method as string) ?? settings.merge_method ?? DEFAULTS.merge_method,
            required,
            problems,
            settings.base_branch,
          ),
          resolved.publication_effect,
        );
      } else if (command === 'worktree') {
        if (args.adopt && args.ref !== undefined)
          throw new WorkflowError('worktree: --adopt records an existing worktree; drop --ref');
        const ref = (args.ref as string) ?? 'HEAD';
        if (!args.adopt) worktreeStart(repo, ref);
        const goal =
          (args.goal as string | undefined) ??
          (args.ref !== undefined && ref !== 'HEAD'
            ? `Work on ${ref} in ${resolve(positional(0))}`
            : `Work in ${resolve(positional(0))}`);
        ensureRecord(goal, 'adding a worktree', 'this worktree');
        // The task the record is under, for a later `cleanup --task`.
        if (args.adopt) result = { ...adoptWorktree(store, positional(0)), task };
        else {
          const created = createWorktree(store, positional(0), ref);
          const next = installNext(created.path);
          result = { ...created, task, ...(next ? { next } : {}) };
        }
      } else
        result = cleanupWorktree(
          store,
          positional(0),
          args['preserved-ref'] as string,
          explicitTask,
        );
    }
  }
  console.log(JSON.stringify(result, null, 2));
  const status = (result as { status?: string; allowed?: boolean }) ?? {};
  if (
    (command === 'gate' && !status.allowed) ||
    (command === 'docs-check' && !(result as { ok?: boolean }).ok) ||
    (command === 'packs' && (result as { errors: string[] }).errors.length > 0) ||
    (command === 'run' && !['passed', 'reconciled'].includes(status.status ?? '')) ||
    (command === 'wait-merge' && status.status !== 'merged') ||
    (command === 'automerge' &&
      !['merged', 'handed-off', 'ready-to-merge'].includes(status.status ?? ''))
  ) {
    return 1;
  }
  return 0;
}

if (import.meta.main) {
  try {
    const code = await main(process.argv.slice(2));
    // Exit explicitly: a timed-out command's escaped descendants must not keep the CLI alive.
    await new Promise((done) => process.stdout.write('', done));
    process.exit(code);
  } catch (error) {
    const message = (error as Error).message;
    const argv = process.argv.slice(2);
    let at = 0;
    while (/^--(repo|task)(=|$)/.test(argv[at] ?? ''))
      at += (argv[at] as string).includes('=') ? 1 : 2;
    const name = argv[at] ?? '';
    console.error(`Blocked: ${message}`);
    if (name === 'merge')
      console.error(
        `Merges follow solo-ship, which lists every requirement: read ${join(pluginRoot, 'skills', 'solo-ship', 'SKILL.md').replaceAll('\\', '/')}`,
      );
    process.exit(2);
  }
}

export { main };
