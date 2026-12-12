// Merges handed to automerge. `solo automerge` is the one way to hand a PR to a merge label or
// GitHub's auto-merge: it checks the saved review of the PR head, the user's permission and the
// required checks, makes the handoff, writes solo-handoffs/pr-<n>.json under the Git common
// directory for this worktree, and waits. A required check GitHub hasn't created yet, such as a job
// waiting on the jobs it needs, is waited for before the handoff: GitHub counts a skipped job as
// passed, so nothing is handed off until the check is there to be judged. When GitHub never started
// a workflow run for the head, the wait closes and reopens the PR once to start them. `solo
// wait-merge` waits on its own: it marks itself as the
// record's waiter until the end of the wait it announces, polls the PR, and returns when it merges,
// closes, stops being handed off, a required check fails or the wait runs out. A failed check takes
// the PR off automerge and returns the commands to rerun it or hand it back. The Stop hook trusts
// the record and GitHub's own PR state; it never reads shell commands.
import { existsSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { commonDir, gitPath, spawn, WorkflowError, worktrees } from '../git/git.ts';
import type { ReviewPolicy } from '../review/review.ts';
import {
  lastReviewedBefore,
  loadReview,
  reviewProblems,
  savedLevelProblems,
  unreviewedCommits,
} from '../review/reviews.ts';
import { atomicJson, now } from '../task/state.ts';
import {
  collectChecks,
  draftReason,
  noRunsText,
  openPrs,
  type PollReads,
  prApi,
  protectedChecks,
  RateLimitError,
  rateLimitWaitS,
  reopenCommands,
  validatePr,
  workflowRuns,
} from './delivery.ts';

type Handoff = {
  ref?: string;
  waiter?: { pid: number; at: string; until?: string };
  [key: string]: unknown;
};

/** How long past its announced end a waiter still counts, for the poll in flight. */
const GRACE_MS = 60_000;

/** The PR number a ref names: `461` or a pull-request URL. */
function prNumber(pr: string): string {
  return /([1-9][0-9]*)$/.exec(pr)?.[1] ?? pr;
}

function recordPath(repo: string, pr: string): string {
  return join(commonDir(repo), 'solo-handoffs', `pr-${prNumber(pr)}.json`);
}

function read(path: string): Handoff {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Handoff;
  } catch {
    return {};
  }
}

/** Labels a merge workflow merges on; the hooks use the same pattern. */
const MERGE_LABEL = /auto[-_ ]?merge/i;

/** Whether GitHub auto-merge or a merge label is still set on a PR, as the REST read of it says. */
function handedOff(view: { labels?: string[]; autoMergeRequest?: unknown }): boolean {
  return (
    Boolean(view.autoMergeRequest) || (view.labels ?? []).some((label) => MERGE_LABEL.test(label))
  );
}

/** The gh command that takes a PR off automerge as `solo automerge` handed it; a label goes through REST. */
function offCommand(pr: string, via: string): string[] {
  if (!via.startsWith('label ')) return ['gh', 'pr', 'merge', pr, '--disable-auto'];
  const api = prApi(pr);
  return [
    'gh',
    'api',
    ...api.host,
    '--method',
    'DELETE',
    `${api.repoPath}/issues/${prNumber(pr)}/labels/${encodeURIComponent(via.slice(6))}`,
  ];
}

/**
 * One shell word, quoted only when it has to be. Braces, commas and `=` expand in bash or zsh, so
 * only gh's own `{owner}` and `{repo}` placeholders, which neither shell expands, stay bare.
 */
const shellWord = (word: string) =>
  /^[\w@%+:./-]+$/.test(word.replaceAll(/\{(owner|repo)\}/g, 'x'))
    ? word
    : `'${word.replaceAll("'", "'\\''")}'`;
const shellLine = (argv: string[]) => argv.map(shellWord).join(' ');

/**
 * Ready-to-run commands after a required check failed: take the PR off automerge, rerun each
 * failed GitHub Actions run, and hand the PR back as it was handed off. `elsewhere` names the
 * failed checks that aren't from GitHub Actions, which only their own service can rerun.
 */
export function failedCheckSteps(
  pr: string,
  via: string,
  method: string | undefined,
  failed: { name: string; link: string }[],
) {
  const url = /^https:\/\/([^/]+)\/([\w.-]+)\/([\w.-]+)\/pull\/\d+$/.exec(pr);
  const repoFlag = url
    ? ['-R', url[1] === 'github.com' ? `${url[2]}/${url[3]}` : `${url[1]}/${url[2]}/${url[3]}`]
    : [];
  const runIds = new Set<string>();
  const elsewhere: string[] = [];
  for (const check of failed) {
    const id = /\/actions\/runs\/(\d+)/.exec(check.link)?.[1];
    if (id) runIds.add(id);
    else elsewhere.push(check.name);
  }
  const label = via.startsWith('label ') ? via.slice(6) : undefined;
  return {
    commands: {
      off_automerge: shellLine(offCommand(pr, via)),
      rerun_failed: [...runIds].map((id) =>
        shellLine(['gh', 'run', 'rerun', id, '--failed', ...repoFlag]),
      ),
      hand_back: shellLine([
        'solo',
        'automerge',
        pr,
        ...(label ? ['--label', label] : method ? ['--method', method] : []),
      ]),
    },
    /** GitHub reruns failed jobs only once their whole run has finished; these wait for it. */
    watch: [...runIds].map((id) => shellLine(['gh', 'run', 'watch', id, ...repoFlag])),
    elsewhere,
  };
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** How a wait sleeps and speaks; tests swap these so a rate-limit wait doesn't take minutes. */
export type WaitIo = { sleep?: (ms: number) => Promise<unknown>; say?: (line: string) => void };

/** The longest the gap between polls grows to when GitHub keeps limiting requests, in seconds. */
const MAX_POLL_S = 300;

/**
 * What one wait does when GitHub limits its requests: say so on one plain line, wait as long as
 * GitHub's headers say (else a minute, doubling to four on repeats), and poll half as often for the
 * rest of the wait. Pass the error to `hit`; it returns the seconds to wait, and a successful poll
 * calls `clear`. https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api
 */
function rateLimits(intervalS: number, io: WaitIo) {
  let repeats = 0;
  let gap = intervalS;
  return {
    /** The seconds between polls now. */
    get intervalS() {
      return gap;
    },
    clear() {
      repeats = 0;
    },
    hit(error: RateLimitError): number {
      repeats++;
      gap = Math.min(gap * 2, Math.max(MAX_POLL_S, intervalS));
      return rateLimitWaitS(error, repeats);
    },
    async wait(waitS: number) {
      (io.say ?? ((line: string) => process.stderr.write(`${line}\n`)))(
        `GitHub is limiting requests; waiting ${waitS}s`,
      );
      await (io.sleep ?? sleep)(waitS * 1000);
    },
  };
}

export type WaitResult = {
  status:
    | 'merged'
    | 'merged-unreviewed'
    | 'closed'
    | 'not-handed-off'
    | 'head-moved'
    | 'check-failed'
    | 'timeout';
  pr: string;
  head?: string;
  merge_commit?: string;
  failed_checks?: string[];
  pending_checks?: string[];
  /** The worktree `solo automerge` handed the reviewed head off from, when it merged at that head. */
  handed_off_from?: string;
  /** What merging publishes, as the handoff recorded it. */
  publication_effect?: string;
  commands?: ReturnType<typeof failedCheckSteps>['commands'];
  next: string;
};

/**
 * Waits for a PR handed to automerge. Polls every `intervalS` seconds for at most `timeoutS`.
 * While it runs, the handoff record names this process as its waiter until the wait's end, so
 * ending the turn is allowed; a merge or close clears the record, anything else leaves it.
 */
export async function waitMerge(
  repo: string,
  pr: string,
  require: string[],
  timeoutS: number,
  intervalS: number,
  io: WaitIo = {},
): Promise<WaitResult> {
  validatePr(pr);
  if (!(timeoutS > 0) || !(intervalS > 0))
    throw new WorkflowError('--timeout and --interval must be positive numbers of seconds');
  const path = recordPath(repo, pr);
  const deadline = Date.now() + timeoutS * 1000;
  // Only `solo automerge` and the Stop hook say which worktree owns a record; a wait doesn't.
  atomicJson(path, {
    ...read(path),
    ref: prNumber(pr),
    waiter: { pid: process.pid, at: now(), until: new Date(deadline + GRACE_MS).toISOString() },
  });
  const done = () => rmSync(path, { force: true });
  const limit = rateLimits(intervalS, io);
  const pause = io.sleep ?? sleep;
  // The required check names are read once; each poll reads the PR once.
  const reads: PollReads = { single: true };
  let result: WaitResult | undefined;
  try {
    while (!result) {
      let seen: ReturnType<typeof collectChecks>;
      try {
        seen = collectChecks(repo, pr, require, undefined, reads);
        limit.clear();
      } catch (error) {
        if (error instanceof RateLimitError) {
          const waitS = limit.hit(error);
          // Not enough wait left to try again: end the way a wait that ran out does.
          if (Date.now() + waitS * 1000 > deadline) {
            result = {
              pr: prNumber(pr),
              status: 'timeout',
              next: `${error.message} Nothing was read this time, so the PR may well have merged: run solo wait-merge again to keep waiting.`,
            };
            continue;
          }
          await limit.wait(waitS);
          continue;
        }
        // A push mid-read is retried on the next poll; anything else is a real refusal.
        if (!/head changed/.test((error as Error).message)) throw error;
        await pause(limit.intervalS * 1000);
        continue;
      }
      const view = seen.pr as {
        state?: string;
        mergeCommit?: { oid?: string };
        labels?: string[];
        autoMergeRequest?: unknown;
      };
      const base = { pr: prNumber(pr), head: seen.head };
      const handoff = read(path);
      const handedHead = handoff.head;
      if (view.state === 'MERGED') {
        done();
        // A push after the handoff that merged before a poll saw it went in unreviewed.
        const moved = typeof handedHead === 'string' && handedHead !== seen.head;
        // Only `solo automerge` records a head, after checking the saved review of it.
        const reviewed = handedHead === seen.head && typeof handoff.worktree === 'string';
        result = {
          ...base,
          status: moved ? 'merged-unreviewed' : 'merged',
          ...(reviewed ? { handed_off_from: String(handoff.worktree) } : {}),
          ...(view.mergeCommit?.oid ? { merge_commit: view.mergeCommit.oid } : {}),
          ...(typeof handoff.publication_effect === 'string'
            ? { publication_effect: handoff.publication_effect }
            : {}),
          next: moved
            ? `It merged at ${seen.head.slice(0, 12)}, not the reviewed ${handedHead.slice(0, 12)}: review ${handedHead.slice(0, 12)}..${seen.head.slice(0, 12)} now and tell the user what merged unreviewed and what you found, before the steps after the merge.`
            : 'Carry on with the steps after the merge: confirm the merged head, then every requested release, deployment and cleanup.',
        };
      } else if (view.state === 'CLOSED') {
        done();
        result = {
          ...base,
          status: 'closed',
          next: 'The PR was closed without merging. Find out why before doing anything else with it.',
        };
      } else if (typeof handedHead === 'string' && handedHead !== seen.head) {
        // `solo automerge` handed off a reviewed head; a later push must not merge unreviewed.
        const handed = read(path);
        const off = spawn(offCommand(pr, String(handed.via ?? '')), repo);
        done();
        result = {
          ...base,
          status: 'head-moved',
          next: off.code
            ? `The PR head moved from the reviewed ${String(handed.head).slice(0, 12)} after the handoff, and taking it off automerge failed (${(off.stderr || off.stdout).trim().slice(0, 200)}): take it off by hand now, then review the new commits and run solo automerge again.`
            : `The PR head moved from the reviewed ${String(handed.head).slice(0, 12)} after the handoff, so it was taken off automerge. Review the new commits, save the review, then run solo automerge again.`,
        };
      } else if (!handedOff(view)) {
        done();
        result = {
          ...base,
          status: 'not-handed-off',
          next: 'Nothing will merge it: the PR has no merge label and no auto-merge. Merge through solo merge, or hand it off with solo automerge.',
        };
      } else {
        const failed = seen.required_checks
          .filter((check) => ['fail', 'cancel'].includes(String(check.bucket)))
          .map((check) => ({ name: String(check.name), link: String(check.link ?? '') }));
        if (failed.length) {
          // Off automerge first: a rerun that passes, or a pushed fix, must not merge before the
          // agent has judged the failure and handed the PR back.
          const handed = read(path);
          const via = String(handed.via ?? 'auto-merge');
          const off = spawn(offCommand(pr, via), repo);
          // Still handed off, the record keeps the turn guard's hold.
          if (!off.code) done();
          const method = typeof handed.method === 'string' ? handed.method : undefined;
          const { commands, watch, elsewhere } = failedCheckSteps(pr, via, method, failed);
          const names = failed.map((check) => check.name);
          const several = elsewhere.length > 1;
          result = {
            ...base,
            status: 'check-failed',
            failed_checks: names,
            commands,
            next: [
              off.code
                ? `Required check failed: ${names.join(', ')}, and taking it off automerge failed (${(off.stderr || off.stdout).trim().slice(0, 200)}). Run ${commands.off_automerge} now, before rerunning or pushing anything.`
                : `Required check failed: ${names.join(', ')}. The PR was taken off automerge, so nothing merges until you hand it back.`,
              ...(commands.rerun_failed.length
                ? [
                    `Only for a flaky or infrastructure failure (a known flaky test, a runner or network error), rerun it once per delivery after its run has finished (${watch.join(' and ')} waits for that): ${commands.rerun_failed.join(' and ')}; once the rerun is running, run ${commands.hand_back}.`,
                  ]
                : []),
              ...(elsewhere.length
                ? [
                    `${elsewhere.join(', ')} ${several ? "aren't GitHub Actions checks" : "isn't a GitHub Actions check"}: rerun ${several ? 'them from their' : 'it from its'} own service.`,
                  ]
                : []),
              `A real failure needs a fix: push it, review it, save the review, then run ${commands.hand_back}. Give the same permission options as the first handoff.`,
            ].join(' '),
          };
        } else if (Date.now() + limit.intervalS * 1000 > deadline) {
          const pending = seen.required_checks
            .filter((check) => check.bucket !== 'pass')
            .map((check) => String(check.name));
          const state = String((seen.pr as { mergeStateStatus?: string }).mergeStateStatus ?? '');
          const via = String(read(path).via ?? 'auto-merge');
          result = {
            ...base,
            status: 'timeout',
            ...(pending.length ? { pending_checks: pending } : {}),
            next: pending.length
              ? `Still open: required ${pending.length > 1 ? 'checks' : 'check'} ${pending.join(', ')} ${pending.length > 1 ? "haven't" : "hasn't"} passed yet. Run solo wait-merge again to keep waiting.`
              : `Every required check passed${state ? ` and GitHub reads the PR as ${state.toLowerCase()}` : ''}, but ${via} hasn't merged it yet. Run solo wait-merge again; if it still hasn't merged, open the PR on GitHub to see what holds it (a required approval, a merge queue, a branch rule), and tell the user.`,
          };
        } else await pause(limit.intervalS * 1000);
      }
    }
  } finally {
    // A merge or close removed the record; otherwise give the turn back to the hook.
    if (existsSync(path)) {
      const record = read(path);
      if (record.waiter?.pid === process.pid) {
        delete record.waiter;
        atomicJson(path, record);
      }
    }
  }
  return result;
}

/**
 * The PR's required checks, the missing ones a workflow run on the head can still report, and
 * whether every one is missing with no workflow run at all for the head (`noRuns`).
 */
function readChecks(repo: string, pr: string, require: string[], reads: PollReads) {
  const missing = (read: ReturnType<typeof collectChecks>) =>
    read.required_checks
      .filter((check) => check.bucket === 'missing')
      .map((check) => String(check.name));
  const seen = collectChecks(repo, pr, require, undefined, reads);
  if (!missing(seen).length) return { seen, awaited: [], noRuns: false };
  const runs = workflowRuns(repo, pr, seen.head);
  if (runs.unfinished) return { seen, awaited: missing(seen), noRuns: false };
  const noRuns = !runs.total && missing(seen).length === seen.required_checks.length;
  if (noRuns) return { seen, awaited: [], noRuns };
  // A run that finished between the two reads reported after the first one: read again.
  return { seen: collectChecks(repo, pr, require, undefined, reads), awaited: [], noRuns: false };
}

/**
 * The step while every required check is missing and GitHub lists no workflow run for the head.
 * The runs are overdue `dueMs` after the latest of the push, the PR's opening and the first time
 * this wait saw none: then close and reopen the PR, once per wait and head, and give up if
 * nothing starts within `dueMs` of that.
 */
export function missingRunsStep(state: {
  now: number;
  dueMs: number;
  firstSeen: number;
  pushedAt?: number;
  createdAt?: number;
  reopenedAt?: number;
}): 'wait' | 'reopen' | 'give-up' {
  if (state.reopenedAt !== undefined)
    return state.now - state.reopenedAt >= state.dueMs ? 'give-up' : 'wait';
  const since = Math.max(
    state.firstSeen,
    state.pushedAt ?? Number.NEGATIVE_INFINITY,
    state.createdAt ?? Number.NEGATIVE_INFINITY,
  );
  return state.now - since >= state.dueMs ? 'reopen' : 'wait';
}

/** When GitHub recorded the push that made `head` the tip of the PR's branch, if it can say. */
function pushedAt(repo: string, pr: string, view: Record<string, unknown>, head: string) {
  // A fork's pushes are in the fork's activity, not this repository's.
  if (!view.headRefName || view.headRepo !== view.baseRepo) return undefined;
  const api = prApi(pr);
  const ref = encodeURIComponent(`refs/heads/${String(view.headRefName)}`);
  const run = spawn(
    ['gh', 'api', ...api.host, `${api.repoPath}/activity?ref=${ref}&per_page=100`],
    repo,
  );
  if (run.code) return undefined;
  try {
    const listed = JSON.parse(run.stdout) as { after?: string; timestamp?: string }[];
    const stamp = Date.parse(listed.find((item) => item.after === head)?.timestamp ?? '');
    return Number.isNaN(stamp) ? undefined : stamp;
  } catch {
    return undefined;
  }
}

/** Closes and reopens the PR so GitHub starts its pull_request runs; says why closing failed. */
function reopen(repo: string, pr: string): string | undefined {
  const { close, reopen: open } = reopenCommands(pr);
  const closed = spawn(close, repo);
  if (closed.code) return (closed.stderr || closed.stdout).trim().slice(0, 200) || 'exit 1';
  const opened = spawn(open, repo);
  if (opened.code)
    throw new WorkflowError(
      `Closed PR ${prNumber(pr)} to start its workflow runs, but reopening it failed (${(opened.stderr || opened.stdout).trim().slice(0, 200)}): reopen it now with ${open.join(' ')}`,
    );
  return undefined;
}

/**
 * Reads the checks, and again every interval while a required check is still on its way to being
 * created and nothing else already blocks the handoff.
 */
async function createdChecks(repo: string, pr: string, options: AutomergeOptions, until: number) {
  const limit = rateLimits(options.intervalS, options.io ?? {});
  const pause = options.io?.sleep ?? sleep;
  // The required check names are read once for the whole wait.
  const reads: PollReads = {};
  let failures = 0;
  // Per head: when this wait first saw no runs, the push time GitHub gives, and this wait's reopen.
  const firstSeen = new Map<string, number>();
  const pushed = new Map<string, number | undefined>();
  const reopened = new Map<string, number>();
  const notes: string[] = [];
  for (;;) {
    try {
      const got = readChecks(repo, pr, options.require, reads);
      failures = 0;
      limit.clear();
      const view = got.seen.pr as {
        state?: string;
        mergeStateStatus?: string;
        createdAt?: string;
        isDraft?: boolean;
      };
      const head = got.seen.head;
      // A draft is refused whatever its checks do, and its workflows may skip drafts.
      const blocked =
        options.problems.length > 0 ||
        view.state !== 'OPEN' ||
        view.isDraft === true ||
        view.mergeStateStatus === 'DIRTY' ||
        !loadReview(repo, head) ||
        got.seen.required_checks.some((check) =>
          ['fail', 'cancel', 'skipping'].includes(String(check.bucket)),
        );
      const done = (end: { gaveUp?: boolean; reopenFailed?: string } = {}) => ({
        ...got,
        notes,
        reopened: reopened.has(head),
        gaveUp: Boolean(end.gaveUp),
        reopenFailed: end.reopenFailed,
      });
      if (blocked || !options.wait || Date.now() + limit.intervalS * 1000 > until) return done();
      if (!got.awaited.length && !got.noRuns) return done();
      if (got.noRuns) {
        if (!firstSeen.has(head)) firstSeen.set(head, Date.now());
        if (!pushed.has(head)) pushed.set(head, pushedAt(repo, pr, got.seen.pr, head));
        const created = Date.parse(view.createdAt ?? '');
        const step = missingRunsStep({
          now: Date.now(),
          dueMs: options.runsDueS * 1000,
          firstSeen: firstSeen.get(head) as number,
          pushedAt: pushed.get(head),
          createdAt: Number.isNaN(created) ? undefined : created,
          reopenedAt: reopened.get(head),
        });
        if (step === 'give-up') return done({ gaveUp: true });
        if (step === 'reopen') {
          const failed = reopen(repo, pr);
          if (failed) return done({ reopenFailed: failed });
          reopened.set(head, Date.now());
          notes.push(
            `GitHub had started no workflow run for head ${head.slice(0, 12)}, so Solo closed and reopened PR ${prNumber(pr)} to start them.`,
          );
        }
      }
    } catch (error) {
      // A rate limit is waited out for as long as the wait has left, then reported as it is.
      if (error instanceof RateLimitError && options.wait) {
        const waitS = limit.hit(error);
        if (Date.now() + waitS * 1000 > until) throw error;
        await limit.wait(waitS);
        continue;
      }
      // One bad answer mustn't lose a long wait. A push mid-read is read again; the new head then
      // has no review and is refused.
      const passing = /head changed|GitHub query failed|check data unavailable/.test(
        (error as Error).message,
      );
      if (
        !options.wait ||
        !passing ||
        ++failures > 5 ||
        Date.now() + limit.intervalS * 1000 > until
      )
        throw error;
    }
    await pause(limit.intervalS * 1000);
  }
}

export type AutomergeOptions = {
  /** A label a merge workflow acts on; without one, GitHub's auto-merge. */
  label?: string;
  method: string;
  /** Unmet permission requirements, as `solo merge` collects them. */
  problems: string[];
  /** The review setting, so the saved record is held to the level its diff calls for. */
  policy?: ReviewPolicy;
  require: string[];
  base?: string;
  wait: boolean;
  timeoutS: number;
  intervalS: number;
  /** Seconds GitHub gets to start workflow runs for the head before the PR is closed and reopened. */
  runsDueS: number;
  /** What merging publishes, kept on the record so a later wait-merge knows a release is owed. */
  publicationEffect?: string;
  /** How the wait sleeps and speaks; left alone outside tests. */
  io?: WaitIo;
};

/**
 * Hands a PR to automerge once its head has a clean saved review, the user allowed the merge and
 * every required check exists, records the handoff for this worktree, and waits for it unless told
 * not to.
 */
export async function automerge(repo: string, pr: string, options: AutomergeOptions) {
  validatePr(pr);
  if (!(options.timeoutS > 0) || !(options.intervalS > 0) || !(options.runsDueS >= 0))
    throw new WorkflowError(
      '--timeout and --interval must be positive numbers of seconds, and --runs-due zero or more',
    );
  if (options.label !== undefined && !MERGE_LABEL.test(options.label))
    throw new WorkflowError(
      `automerge: ${options.label} doesn't look like a merge label (automerge, auto-merge); the turn guard reads only those`,
    );
  const reasons = [...options.problems];
  const until = Date.now() + options.timeoutS * 1000;
  const { seen, awaited, noRuns, notes, reopened, gaveUp, reopenFailed } = await createdChecks(
    repo,
    pr,
    options,
    until,
  );
  const note = notes.length ? { note: notes.join(' ') } : {};
  const view = seen.pr as { state?: string };
  if (view.state !== 'OPEN') reasons.push(`PR ${pr} is ${String(view.state).toLowerCase()}`);
  const review = loadReview(repo, seen.head);
  if (!review) {
    const below = lastReviewedBefore(repo, seen.head, options.base);
    reasons.push(
      below
        ? unreviewedCommits(below.head, below.after, seen.head)
        : `no review is saved for the PR head ${seen.head}: review it and record it with \`solo review --reviewed-head ${seen.head} --level <level> ...\``,
    );
  } else
    reasons.push(
      ...reviewProblems(review),
      ...savedLevelProblems(repo, review, options.base, options.policy),
    );
  // Each required check has to be there, passed or still running: a failed one won't merge, and
  // one missing would leave automerge waiting on nothing or merging without it.
  const unfit = seen.required_checks
    .filter((check) => !['pass', 'pending'].includes(String(check.bucket)))
    .map((check) => `${String(check.name)} (${String(check.bucket)})`);
  if (unfit.length) reasons.push(`required checks not passed or running: ${unfit.join(', ')}`);
  if (noRuns) {
    const missing = seen.required_checks.map((check) => String(check.name));
    const { close, reopen: open } = reopenCommands(pr);
    const by = `${close.join(' ')} && ${open.join(' ')}`;
    const head = seen.head.slice(0, 12);
    reasons.push(
      reopenFailed
        ? `GitHub lists no workflow run for head ${head}, and closing PR ${prNumber(pr)} to start them failed (${reopenFailed}): close and reopen it by hand (${by}), then run solo automerge again`
        : reopened && gaveUp
          ? `GitHub still lists no workflow run for head ${head} ${options.runsDueS} seconds after Solo closed and reopened PR ${prNumber(pr)} to start them, so ${missing.join(', ')} will never report: check that the workflow runs on pull_request and that GitHub Actions is up, then close and reopen it by hand (${by}) and run solo automerge again`
          : reopened
            ? `Solo closed and reopened PR ${prNumber(pr)} to start the workflow runs for head ${head}, and the wait ran out before any started: run solo automerge again, with a --timeout of at least ${options.runsDueS} seconds, to keep waiting for them`
            : noRunsText(pr, seen.head, missing),
    );
  }
  if (awaited.length)
    reasons.push(
      `${awaited.join(', ')} ${awaited.length > 1 ? "aren't" : "isn't"} created yet while a workflow run on this head is still going: run solo automerge again without --no-wait, with a --timeout long enough for the run, and it hands off once there`,
    );
  // gh turns --auto into an immediate merge when GitHub would merge the PR now; that is a merge, so
  // it goes through solo merge and its gates. A label workflow decides for itself.
  const state = String((seen.pr as { mergeStateStatus?: string }).mergeStateStatus ?? '');
  // With every required check passed and the PR clean there is nothing left to wait for, so a check
  // that passed between two polls ends in solo merge rather than a refusal.
  const ready =
    !options.label &&
    state === 'CLEAN' &&
    seen.required_checks.length > 0 &&
    seen.required_checks.every((check) => check.bucket === 'pass');
  // GitHub reports a draft's merge state as draft; name the step that readies it.
  if ((seen.pr as { isDraft?: boolean }).isDraft) reasons.push(draftReason(prNumber(pr)));
  else if (!ready && !options.label && ['CLEAN', 'UNSTABLE', 'HAS_HOOKS'].includes(state))
    reasons.push(
      `GitHub would merge this PR at once (${state.toLowerCase()}), since nothing makes it wait for the required checks: merge it with solo merge once they pass`,
    );
  // GitHub works mergeability out in the background; until it has, gh's own read may say clean.
  else if (!ready && !options.label && !['BLOCKED', 'BEHIND'].includes(state))
    reasons.push(
      `GitHub reports this PR as ${state.toLowerCase() || 'unknown'}, not blocked on its checks: if it is still working that out (unknown), run solo automerge again in a moment; otherwise fix what it reports first`,
    );
  const prBase = (seen.pr as { baseRefName?: string }).baseRefName;
  // GitHub auto-merge waits only for the checks branch protection requires; one Solo requires on
  // top of those has to have passed already.
  if (!options.label && options.require.length && prBase) {
    const enforced = protectedChecks(repo, pr, prBase);
    const early = seen.required_checks
      .filter((check) => !enforced.includes(String(check.name)) && check.bucket !== 'pass')
      .map((check) => String(check.name));
    if (early.length)
      reasons.push(
        `branch protection doesn't require ${early.join(', ')}, so auto-merge wouldn't wait for ${early.length > 1 ? 'them' : 'it'}: hand it off once ${early.length > 1 ? 'they pass' : 'it passes'}, or merge with solo merge`,
      );
  }
  // A stacked PR merges into the branch below it, not the base: merge the stack bottom up.
  if (options.base && prBase && prBase !== options.base) {
    const below = openPrs(repo, pr)?.find((item) => item.sameRepo && item.head === prBase);
    if (below)
      reasons.push(
        `PR ${pr} is stacked on PR ${below.number} (${prBase}): merge PR ${below.number} first, then retarget this one to ${options.base} and review its new head`,
      );
  }
  if (reasons.length) throw new WorkflowError(`Automerge blocked: ${reasons.join('; ')}`);
  const api = prApi(pr);
  const number = prNumber(pr);
  if (ready)
    return {
      pr: number,
      head: seen.head,
      ...note,
      status: 'ready-to-merge' as const,
      next: `Nothing to hand off: every required check passed on this head and GitHub reports it clean. Run solo merge ${number} now; the same permission covers it, so don't ask again.`,
    };
  const made = options.label
    ? // REST, not GraphQL, which some hosts refuse.
      spawn(
        [
          'gh',
          'api',
          ...api.host,
          '--method',
          'POST',
          `${api.repoPath}/issues/${number}/labels`,
          '-f',
          `labels[]=${options.label}`,
        ],
        repo,
      )
    : spawn(
        [
          'gh',
          'pr',
          'merge',
          pr,
          '--auto',
          `--${options.method}`,
          '--match-head-commit',
          seen.head,
        ],
        repo,
      );
  if (made.code)
    throw new WorkflowError(
      `automerge: GitHub refused the handoff: ${(made.stderr || made.stdout).trim().slice(0, 400)}`,
    );
  const path = recordPath(repo, pr);
  const via = options.label ? `label ${options.label}` : 'auto-merge';
  // A handoff made here again is this worktree's, whoever it was passed to before.
  const {
    outside_solo: _outside,
    blocks: _blocks,
    method: _method,
    handed_to: _handed,
    ...prior
  } = read(path);
  atomicJson(path, {
    ...prior,
    ref: number,
    head: seen.head,
    via,
    // Without it, handing the PR back after a failed check would use the default method.
    ...(options.label ? {} : { method: options.method }),
    worktree: gitPath(repo, ['rev-parse', '--show-toplevel']),
    ...(options.publicationEffect ? { publication_effect: options.publicationEffect } : {}),
    at: now(),
    blocks: 0,
  });
  const handed = { pr: number, head: seen.head, via, ...note };
  if (!options.wait)
    return {
      ...handed,
      status: 'handed-off' as const,
      next: `Run solo wait-merge ${number} now; the turn guard holds the turn until something waits on it.`,
    };
  // Waiting for checks to be created comes out of the same timeout.
  const left = Math.max(options.intervalS, (until - Date.now()) / 1000);
  return {
    ...handed,
    ...(await waitMerge(repo, pr, options.require, left, options.intervalS)),
  };
}

/**
 * Passes the watch over a PR handed to automerge to another session, so this one may end its turn
 * without two sessions waiting on one merge. The record keeps who has it; with `worktree`, the
 * Stop guard there holds the turn instead, as `solo automerge` run there would have.
 */
/** The physical path, or undefined when it doesn't exist. */
function real(path: string): string | undefined {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

/** Whether a wait-merge still waits on the record: alive and inside the wait it announced. */
function waiting(record: Handoff): boolean {
  const pid = record.waiter?.pid;
  if (!pid || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EPERM') return false;
  }
  const until = Date.parse(record.waiter?.until ?? '');
  return Number.isNaN(until) || until > Date.now();
}

export function handOff(repo: string, pr: string, to: string, worktree?: string) {
  validatePr(pr);
  const session = to.trim();
  if (!session || session.length > 200 || /[\p{Cc}\u2028\u2029]/u.test(session))
    throw new WorkflowError(
      'handoff: --to needs the session that now waits on the merge, on one line with no control characters',
    );
  const path = recordPath(repo, pr);
  const number = prNumber(pr);
  if (!existsSync(path))
    throw new WorkflowError(
      `handoff: PR ${number} isn't handed to automerge from this repository (no solo-handoffs/pr-${number}.json): hand it off with solo automerge first`,
    );
  const record = read(path);
  // A record the turn guard wrote for a label or auto-merge set outside Solo never passed the
  // reviewed-head gate: only solo automerge can hand that on.
  if (record.outside_solo || !record.head)
    throw new WorkflowError(
      `handoff: PR ${number} was set to merge outside Solo, so its reviewed-head gate never ran: run solo automerge ${number} first, then hand it off`,
    );
  if (waiting(record))
    throw new WorkflowError(
      `handoff: solo wait-merge ${number} (process ${record.waiter?.pid}) already waits on PR ${number}: let it finish or stop it before handing the wait to another session`,
    );
  let moved: string | undefined;
  if (worktree !== undefined) {
    const wanted = real(resolve(worktree));
    const found = wanted
      ? worktrees(repo).find((tree) => !tree.missing && !tree.bare && real(tree.path) === wanted)
      : undefined;
    if (!found) throw new WorkflowError(`handoff: ${worktree} isn't a worktree of this repository`);
    // The same spelling `solo automerge` records and the turn guard compares.
    moved = gitPath(found.path, ['rev-parse', '--show-toplevel']);
    if (!existsSync(join(moved, '.solo', 'config.toml')))
      throw new WorkflowError(
        `handoff: ${moved} has no .solo/config.toml checked out, so its turn guard would never hold PR ${number}: check out a branch with Solo's settings there first`,
      );
  }
  const { waiter: _waiter, blocks: _blocks, ...kept } = record;
  atomicJson(path, {
    ...kept,
    ...(moved ? { worktree: moved } : {}),
    handed_to: {
      session,
      at: now(),
      from: record.worktree,
      ...(moved ? { worktree: moved } : {}),
    },
    blocks: 0,
  });
  return {
    status: 'handed-to' as const,
    pr: number,
    to: session,
    ...(moved ? { worktree: moved } : {}),
    next: `Tell ${session} to run solo wait-merge ${number}${moved ? ` from ${moved}` : ''} and carry on with the steps after the merge. This session's turn guard no longer holds it for PR ${number}; don't wait on it here too.`,
  };
}
