// Saved review records, one per reviewed commit, under the Git common directory at
// solo-reviews/<sha>.json. `solo review` writes them; `solo merge` and `solo automerge` read them.
// Each states its level and whether it covered the whole change or only a fix diff, so the helper
// counts a PR's deep rounds (deep reviews of the whole change on its commits) and refuses one past
// deep_review_rounds: the session reports to the owner instead of looping. When the owner chooses
// a review the helper would refuse, the record keeps their words as owner_approval.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commonDir, git, gitRun, WorkflowError } from '../git/git.ts';
import { atomicJson, now } from '../task/state.ts';
import type { ReviewArea, ReviewPolicy } from './review.ts';
import { userFacing } from './surface.ts';

const REVIEWERS = ['same-agent', 'independent', 'user'];
export const REVIEW_LEVELS = ['light', 'standard', 'deep'] as const;
export const REVIEW_SCOPES = ['whole', 'fix-diff'] as const;
const FULL_SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

export type Review = {
  head?: string;
  reviewer?: string;
  blocking_findings?: unknown;
  notes?: string;
  level?: string;
  scope?: string;
  /** The model and effort the review ran on, as `solo models` resolved them. */
  model?: string;
  deep_round?: number;
  round_reason?: string;
  branch?: string;
  owner_approval?: Approval;
  earlier_approvals?: Approval[];
  at?: string;
};

/** What a review must state, whatever head it covers. */
export function reviewProblems(review: Review): string[] {
  const reasons: string[] = [];
  if (!REVIEWERS.includes(review.reviewer ?? '')) {
    reasons.push('review must disclose reviewer as same-agent, independent or user');
  }
  const found = review.blocking_findings;
  if (typeof found !== 'number' || !Number.isInteger(found) || found < 0)
    reasons.push(
      'review must state its blocking findings as a whole number (--blocking-findings <n>)',
    );
  else if (found) reasons.push(`review has ${found} unresolved blocking findings`);
  if (!review.notes) reasons.push('review file needs notes on what was reviewed');
  return reasons;
}

function reviewDir(repo: string): string {
  return join(commonDir(repo), 'solo-reviews');
}

const APPROVE = 'If the owner chose it anyway, record it with --owner-approved "<their words>"';
const NO_TARGET =
  "no merge target found (base_branch, origin/HEAD, main or master), so this change's earlier reviews can't be told from merged ones and none are counted: set base_branch in .solo/config.toml";
const RANK: Record<string, number> = { light: 1, standard: 2, deep: 3 };

type Approval = { words: string; at: string; decision?: string; round_reason?: string };
type Saved = { head: string; review: Review };
type Refusal = { reason: string; overrode: string };

/**
 * Approval words compared without case, punctuation or spacing, so a retyped copy still matches.
 * Words that are only punctuation or emoji compare as typed.
 */
function sameWords(a: string, b: string): boolean {
  const plain = (text: string) =>
    text
      .toLowerCase()
      .replace(/[\p{P}\p{S}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const [x, y] = [plain(a), plain(b)];
  return x || y ? x === y : a.trim() === b.trim();
}

function approvals(review: Review): Approval[] {
  return [
    ...(review.earlier_approvals ?? []),
    ...(review.owner_approval ? [review.owner_approval] : []),
  ];
}

const findings = (review: Review) => review.blocking_findings;
const leftFindings = (review: Review) => findings(review) !== 0;
const left = (item: Saved) => `left ${String(findings(item.review))} blocker or major findings`;
const short = (sha: string) => sha.slice(0, 12);

/**
 * The level and reviewer the reviewed diff calls for, by the rules `solo user-facing` applies (the
 * review setting included). A whole review covers the change from the merge target. A fix diff runs
 * from the change's last review by someone other than the agent, so a chain of same-agent fix-diff
 * passes adds up, and never calls for more than the whole change (a merge from the base adds the
 * base's own files to it). A standard or deep review needs a reviewer other than the agent that
 * made the change. With no merge target there is nothing to measure; when Git can't read the diff
 * (a shallow clone) the review is refused until the history is fetched or the owner approves.
 */
function levelRefusals(
  repo: string,
  head: string,
  review: Review,
  target: string | undefined,
  records: Saved[],
  policy?: ReviewPolicy,
  saving = false,
): Refusal[] {
  if (!target) return [];
  const fix = review.scope === 'fix-diff';
  const from = fix ? (independentBase(records, head) ?? target) : target;
  let needed: { level: string; reasons: string[]; areas: ReviewArea[] };
  try {
    const whole = userFacing(repo, target, head, policy).review;
    const part = from === target ? whole : fixDiffLevel(repo, from, target, head, policy);
    needed = (RANK[part.level] ?? 0) < (RANK[whole.level] ?? 0) ? part : whole;
  } catch (error) {
    const why = (error instanceof Error ? error.message : String(error)).split('\n')[0];
    return [
      {
        reason: `Git couldn't read the diff from ${short(from)} to ${short(head)} (${why}), so the review level it calls for is unknown: fetch the missing history (\`git fetch --unshallow\`, or \`--deepen\`) and save the review again. ${APPROVE}`,
        overrode: 'a review whose diff Git could not read',
      },
    ];
  }
  const stated = review.level ?? '';
  const scope = fix ? 'fix diff' : 'change';
  const why = needed.reasons.join(', ');
  const out: Refusal[] = [];
  // A review that states no level (one given inline to merge) is held to the reviewer rule only.
  if (stated && (RANK[stated] ?? 0) < (RANK[needed.level] ?? 0))
    out.push({
      reason: `this ${scope} calls for a ${needed.level} review (${why}), so a ${stated} one doesn't cover it: review it at --level ${needed.level}. ${APPROVE}`,
      overrode: `a ${stated} review where the ${scope} calls for ${needed.level}`,
    });
  // A deep review may brief its deep tier on only the deep areas, so the notes it is saved with say
  // they got it: they must contain "at deep". A prompt to the agent, not proof, and only at save:
  // a merge relies on the record as it was saved.
  const deepArea = needed.areas.find((area) => area.level === 'deep');
  if (saving && stated === 'deep' && deepArea && !/\bat deep\b/i.test(review.notes ?? '')) {
    const named = deepArea.files.map((file) => `${file.path} (${file.reason})`);
    const list = named.length > 5 ? [...named.slice(0, 5), `${named.length - 5} more`] : named;
    out.push({
      reason: `a deep review's notes say which areas each reviewer covered at which level, and that every deep area was covered at deep: ${list.join(', ')}. Save it again with notes such as "<files> covered at deep by <reviewer>; <files> at standard by <reviewer>". ${APPROVE}`,
      overrode: `a deep review whose notes don't say its deep areas were covered at deep`,
    });
  }
  const level = Math.max(RANK[stated] ?? 0, RANK[needed.level] ?? 0);
  if (level >= (RANK.standard ?? 2) && review.reviewer === 'same-agent') {
    const name = Object.keys(RANK).find((key) => RANK[key] === level) ?? 'standard';
    out.push({
      reason: `a ${name} review needs an independent reviewer, not the agent that made the change: start one on the review model and save its review with --reviewer independent. ${APPROVE}`,
      overrode: `a same-agent review where the ${scope} calls for ${name}`,
    });
  }
  return out;
}

/**
 * The level the fix diff from `from` to `head` calls for, without the files a merge of the base
 * branch brought in: `from` is first replayed onto the change's current merge base (an in-memory
 * merge, written only as an unreferenced commit), so the diff to `head` is the agent's own work,
 * conflict resolutions included. When Git can't build it (before 2.38), the plain diff from `from`
 * stands, which only errs stricter.
 */
function fixDiffLevel(
  repo: string,
  from: string,
  target: string,
  head: string,
  policy?: ReviewPolicy,
) {
  const base = git(repo, ['merge-base', target, head]);
  if (isAncestor(repo, base, from)) return userFacing(repo, from, head, policy).review;
  // Status 1 is a merge with conflicts: its tree still comes first, conflict markers and all, so
  // the agent's resolution counts as its own work and the base's other files don't.
  const merged = gitRun(repo, ['merge-tree', '--write-tree', from, base]);
  const tree = merged.stdout.split('\n')[0]?.trim() ?? '';
  if (merged.code > 1 || merged.code < 0 || !/^[0-9a-f]{40,64}$/.test(tree))
    return userFacing(repo, from, head, policy).review;
  let replayed: string;
  try {
    // A fixed identity: the commit is never referenced, and the user may have none set.
    replayed = git(repo, [
      ...['-c', 'user.name=Sidecut Solo', '-c', 'user.email=solo@localhost'],
      ...['commit-tree', tree, '-p', from, '-p', base, '-m', 'solo: fix-diff base'],
    ]);
  } catch {
    return userFacing(repo, from, head, policy).review;
  }
  return userFacing(repo, replayed, head, policy, { direct: true }).review;
}

function roundSummary(repo: string, latest: Saved | undefined, head: string) {
  if (!latest) return '';
  const diff = gitRun(repo, ['diff', '--shortstat', '--no-ext-diff', latest.head, head, '--']);
  const changes = diff.code
    ? 'change summary unavailable'
    : diff.stdout.trim() || 'no file changes';
  return `The last review of ${short(latest.head)} ${left(latest)}. Since then, ${changes}. Explain which findings remain and why checking only the fixes would miss a risk. For an approved extra round include --round-reason "<why the full change needs review>".`;
}

function wholeRounds(records: Saved[]) {
  return records.filter(
    ({ review }) => review.level === 'deep' && (review.scope ?? 'whole') === 'whole',
  ).length;
}

function independentBase(records: Saved[], head: string) {
  return records
    .filter((item) => item.head !== head && item.review.reviewer !== 'same-agent')
    .at(-1)?.head;
}

export function checkReviewPlan(
  repo: string,
  head: string,
  level: string,
  scope: string,
  cap: number,
  base?: string,
  policy?: ReviewPolicy,
) {
  const { saved, fatal, refusals, target, linked } = judge(
    repo,
    head,
    { level, scope },
    cap,
    base,
    policy,
  );
  if (saved && leftFindings(saved))
    throw new WorkflowError(
      'This head has unresolved review findings. Fix them in a new commit before dispatch.',
    );
  if (
    saved?.level === 'deep' &&
    (saved.scope ?? 'whole') === 'whole' &&
    (saved.deep_round ?? 0) >= cap &&
    level === 'deep' &&
    scope === 'whole'
  )
    throw new WorkflowError(
      'This head already has a clean deep review at the round limit. Use the saved review.',
    );
  const problems = [...fatal, ...refusals.map((item) => item.reason)];
  if (problems.length) throw new WorkflowError(problems.join(' '));
  if (!target) return;
  const start = git(repo, ['merge-base', target, head]);
  const prior =
    scope === 'fix-diff'
      ? level === 'light'
        ? linked.filter((item) => item.head !== head).at(-1)?.head
        : independentBase(linked, head)
      : undefined;
  // A moved merge base or missing prior coverage needs the entire change.
  if (
    scope === 'fix-diff' &&
    (!prior || !isAncestor(repo, prior, head) || git(repo, ['merge-base', target, prior]) !== start)
  )
    throw new WorkflowError(
      level === 'light'
        ? 'No stable prior review range. Review the whole change instead.'
        : 'No stable independent range. Review the whole change instead.',
    );
  return { base: prior ?? start, head, scope, level };
}

/**
 * What stops `review` of `head`, judged against the saved records of the same change. `fatal`
 * reasons stand whatever the owner says; `refusals` lift with the owner's approval. `round` is
 * the deep round a deep review of the whole change would be.
 */
function judge(
  repo: string,
  head: string,
  review: Review,
  cap: number,
  base?: string,
  policy?: ReviewPolicy,
  saving = false,
) {
  const scope = review.scope ?? 'whole';
  const level = review.level;
  const { target, records: linked } = changeReviews(repo, head, base);
  const saved = loadReview(repo, head);
  const fatal: string[] = [];
  const refusals: Refusal[] = [];
  const latest = linked.at(-1);
  // After any deep review that left blockers or majors and that no later deep review cleared,
  // the next review is a deep review of the whole change, so relabelling it can't open the
  // fix-diff path.
  const deep = linked.filter((item) => item.review.level === 'deep').at(-1);
  if (deep && leftFindings(deep.review) && !(level === 'deep' && scope === 'whole'))
    refusals.push({
      reason: `the deep review of ${short(deep.head)} ${left(deep)}, so the next review must be a deep review of the whole change: review the full change again at deep (--level deep --scope whole). ${APPROVE}`,
      overrode: `a ${level ?? 'unlevelled'} review ${scope === 'fix-diff' ? 'of only the fix diff' : 'of the whole change'}, after the deep review of ${short(deep.head)} ${left(deep)}`,
    });
  if (scope === 'fix-diff') {
    if (!latest)
      fatal.push(
        `no earlier review of this change is saved, so this head needs a review of the whole change (--scope whole)${target ? '' : `; ${NO_TARGET}`}`,
      );
    else if (leftFindings(latest.review) && !latest.review.level)
      fatal.push(
        `the review of ${short(latest.head)} states no level and ${left(latest)}, so this head needs a review of the whole change (--scope whole)`,
      );
    else if (
      leftFindings(latest.review) &&
      latest.review.level !== 'deep' &&
      (latest.review.scope ?? 'whole') === 'fix-diff'
    )
      refusals.push({
        reason: `the review of ${short(latest.head)} was a review of only a fix diff and ${left(latest)}: review the full change again at its own level (--scope whole). ${APPROVE}`,
        overrode: `a review of only the fix diff, after the fix-diff review of ${short(latest.head)} ${left(latest)}`,
      });
  } else if (
    latest &&
    leftFindings(latest.review) &&
    (latest.review.scope ?? 'whole') === 'fix-diff'
  ) {
    // The full change again at its own level: the strongest level used on it.
    const own = linked.reduce((top, item) => Math.max(top, RANK[item.review.level ?? ''] ?? 0), 0);
    const name = Object.keys(RANK).find((key) => RANK[key] === own);
    if (name && (RANK[level ?? ''] ?? 0) < own)
      refusals.push({
        reason: `the fix-diff review of ${short(latest.head)} ${left(latest)}, so review the full change again at its own level (--level ${name}). ${APPROVE}`,
        overrode: `a ${level ?? 'unlevelled'} review of the whole change, after the fix-diff review of ${short(latest.head)} ${left(latest)}`,
      });
  }
  refusals.push(...levelRefusals(repo, head, review, target, linked, policy, saving));
  let round: number | undefined;
  if (level === 'deep' && scope === 'whole') {
    const done = wholeRounds(linked);
    if (done >= cap)
      refusals.push({
        reason: `this change has had ${done} deep review rounds, the most deep_review_rounds allows (${cap}). ${roundSummary(repo, latest, head)} Stop and ask the owner to choose: rethink the design, accept the remaining minor findings, a review of just the fixes, or one more full round. Record a review or round the helper refuses with --owner-approved "<their words>"; never raise deep_review_rounds to get past this`,
        overrode: `deep round ${done + 1}, past deep_review_rounds (${cap})`,
      });
    round = done + 1;
  }
  if (saved) {
    // A head's record is replaced only by the same or a stronger one.
    const old = `${saved.level ?? 'unlevelled'} ${saved.scope ?? 'whole'} review with ${String(findings(saved))} blocker or major findings`;
    const [before, after] = [findings(saved), findings(review)];
    if (typeof before === 'number' && typeof after === 'number' && after < before)
      fatal.push(
        `a ${old} is already saved for this head, and this one has fewer findings, so the stronger record stays: fixed findings need a new commit and its own review`,
      );
    const weaker: string[] = [];
    if (level && (RANK[level] ?? 0) < (RANK[saved.level ?? ''] ?? 0)) weaker.push('a lower level');
    if (scope === 'fix-diff' && (saved.scope ?? 'whole') === 'whole')
      weaker.push('a narrower scope');
    if (weaker.length)
      refusals.push({
        reason: `a ${old} is already saved for this head, and this one has ${weaker.join(' and ')}, so the stronger record stays. Review a new head, or save the same or a stronger review. ${APPROVE}`,
        overrode: `replacing the ${old} saved for this head`,
      });
  }
  return { linked, saved, fatal, refusals, round, target };
}

/**
 * Why `solo merge` can't rely on a review given inline or in a file: the same rules `solo review`
 * applies against the change's saved records. A level or scope it leaves out comes from the record
 * saved for its head, whose fewer findings it may not undercut. The owner's approval is recorded
 * only by `solo review`, so the refusals stand unless that record's approval covers the same
 * decision.
 */
export function unsavedReviewProblems(
  repo: string,
  review: Review,
  cap = 3,
  base?: string,
  policy?: ReviewPolicy,
) {
  const head = review.head ?? '';
  if (!FULL_SHA.test(head) || gitRun(repo, ['cat-file', '-e', `${head}^{commit}`]).code) return [];
  const kept = loadReview(repo, head);
  const filled = kept
    ? { ...review, level: review.level ?? kept.level, scope: review.scope ?? kept.scope }
    : review;
  const judged = judge(repo, head, filled, cap, base, policy);
  const decision = judged.refusals.map((item) => item.overrode).join('; ');
  const approved = kept && approvals(kept).some((given) => decision && given.decision === decision);
  const reasons = [
    ...judged.fatal,
    ...(approved ? [] : judged.refusals.map((item) => item.reason)),
  ];
  return reasons.length
    ? [
        `${reasons.join('; ')}. Record the review with \`solo review\` (with --owner-approved if the owner chose it), then merge with the saved review`,
      ]
    : [];
}

/**
 * Saves a review of one commit. A review with blocking findings is kept too: it is the record.
 * `solo review` must state the level. A merge keeps the review it relied on, unless a record of
 * that head is already saved: the saved one stays. `approved` is the owner's words letting this one
 * record past the refusals `judge` lists; it never lowers a record's findings.
 */
export function saveReview(
  repo: string,
  review: Review,
  cap = 3,
  base?: string,
  asked = true,
  approved?: string,
  policy?: ReviewPolicy,
) {
  const head = review.head ?? '';
  if (!FULL_SHA.test(head))
    throw new WorkflowError('review: --reviewed-head must be the full commit SHA you reviewed');
  if (gitRun(repo, ['cat-file', '-e', `${head}^{commit}`]).code)
    throw new WorkflowError(`review: ${head} is not a commit in this repository; fetch it first`);
  const problems = reviewProblems(review).filter((reason) => !/unresolved blocking/.test(reason));
  // A placeholder such as "x" or "ok" says nothing about what was read; the record is the proof.
  if (asked && review.notes && placeholder(review.notes))
    problems.push(
      '--review-notes must say what the review read and found, in words (not a placeholder such as "x")',
    );
  if (asked && !(REVIEW_LEVELS as readonly string[]).includes(review.level ?? ''))
    problems.push('review must state its level (--level light, standard or deep)');
  const scope = review.scope ?? 'whole';
  if (!(REVIEW_SCOPES as readonly string[]).includes(scope))
    problems.push('--scope must be whole or fix-diff');
  const words = approved?.trim();
  if (approved !== undefined && !words)
    problems.push("--owner-approved needs the owner's words, as they gave them");
  if (problems.length) throw new WorkflowError(`review: ${problems.join('; ')}`);
  const path = join(reviewDir(repo), `${head}.json`);
  if (!asked) {
    // A merge's own review never replaces a saved record of the same head.
    const kept = loadReview(repo, head);
    if (kept) return { path, review: kept };
  }
  const judged = asked ? judge(repo, head, review, cap, base, policy, true) : undefined;
  if (judged?.fatal.length) throw new WorkflowError(`review: ${judged.fatal.join('; ')}`);
  const refusals = judged?.refusals ?? [];
  if (refusals.length && !words)
    throw new WorkflowError(`review: ${refusals.map((item) => item.reason).join('; ')}`);
  if (words && !refusals.length)
    throw new WorkflowError(
      "review: --owner-approved: nothing here needs the owner's approval, so record the review without it",
    );
  const extra = (judged?.round ?? 0) > cap;
  const reason =
    extra && typeof review.round_reason === 'string' ? review.round_reason.trim() : undefined;
  if (
    extra &&
    (!reason || placeholder(reason) || /^<[^>]*>$/.test(reason) || sameWords(reason, words ?? ''))
  )
    throw new WorkflowError(
      'review: --round-reason must explain why checking only the fixes would miss a risk',
    );
  const decision = refusals.map((item) => item.overrode).join('; ');
  // The same words for the same decision on another head of this change are a copy, not a reply.
  const copied = judged?.linked.some((item) =>
    approvals(item.review).some(
      (given) => given.decision === decision && sameWords(given.words, words ?? ''),
    ),
  );
  if (words && copied)
    throw new WorkflowError(
      'review: --owner-approved: these words already approved the same decision on another head of this change. Ask the owner and quote their reply to this decision exactly',
    );
  const saved = judged?.saved;
  const branch = checkedOut(repo);
  // Only `solo review --owner-approved` records an approval; a merge's review file never does.
  const approval = words
    ? { words, at: now(), decision, ...(extra ? { round_reason: reason } : {}) }
    : undefined;
  const history = saved ? approvals(saved) : [];
  const record = {
    head,
    reviewer: review.reviewer,
    blocking_findings: review.blocking_findings,
    notes: review.notes,
    ...(review.level ? { level: review.level, scope } : {}),
    ...(review.model?.trim() ? { model: review.model.trim() } : {}),
    ...(branch ? { branch } : {}),
    ...(judged?.round ? { deep_round: judged.round } : {}),
    ...(approval ? { owner_approval: approval } : {}),
    ...(history.length ? { earlier_approvals: history } : {}),
    at: now(),
  };
  atomicJson(path, record);
  const linked = judged?.linked ?? [];
  return {
    status: 'saved' as const,
    path,
    review: record,
    next: nextReview(record, linked, cap),
    ...(record.reviewer === 'independent' ? { covers: covers(repo, head, linked, base) } : {}),
    ...(judged?.round ? { deep_rounds: { used: judged.round, cap } } : {}),
    ...(words ? { owner_approval: { words, overrode: decision } } : {}),
    ...(judged && !judged.target ? { note: NO_TARGET } : {}),
  };
}

/**
 * Notes too short to say what was read: under six letters, with each Han, kana or Hangul character
 * counting twice, since those scripts say in one character what others spell out.
 */
export function placeholder(notes: string): boolean {
  const dense = (
    notes.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) ?? []
  ).length;
  const letters = (notes.match(/\p{L}/gu) ?? []).length;
  return letters + dense < 6;
}

/**
 * What the saved record leaves next, by the rules `judge` applies to the next review: after a
 * fix-diff review or a deep review that left blockers or majors, the whole change is reviewed
 * again, so the agent learns it now rather than from the next refusal.
 */
function nextReview(record: Review, linked: Saved[], cap: number): string {
  const count = findings(record);
  if (count === 0)
    return `This head can merge while it is still the PR's head and every required check passes on it: run solo checks <pr> --reviewed-head ${record.head}. A later commit needs its own review.`;
  const found = `This review left ${String(count)} blocker or major findings`;
  if ((record.deep_round ?? wholeRounds(linked)) >= cap)
    return `${found}. Fix them and run targeted checks. Stop before another whole deep review. The limit is ${cap}. Show what changed, outstanding findings and why checking only the fixes would miss a risk before asking the owner.`;
  // A deep review that left findings, with no later deep review of the whole change clearing it,
  // makes every later review a deep one of the whole change.
  const deep = linked.filter((item) => item.review.level === 'deep').at(-1);
  if (record.level === 'deep' || (deep && leftFindings(deep.review)))
    return `${found}: fix them in a new commit, then review the whole change again at deep (--level deep --scope whole).`;
  if ((record.scope ?? 'whole') === 'fix-diff') {
    const own = [...linked.map((item) => item.review), record].reduce(
      (top, item) => Math.max(top, RANK[item.level ?? ''] ?? 0),
      0,
    );
    const name = Object.keys(RANK).find((key) => RANK[key] === own) ?? 'standard';
    return `${found} on a review of only the fix diff, so the whole change needs review again: fix them in a new commit, then review the full change at ${name} (--level ${name} --scope whole).`;
  }
  return `${found}: fix them in a new commit, then review that fix (--scope fix-diff is enough) and save it for the new head.`;
}

/**
 * The commits an independent review of `head` vouches for: those after the last saved review of
 * this change, else the whole change. The reviewer has to have seen every one of them; a reviewer
 * started before the newest commit didn't.
 */
function covers(repo: string, head: string, linked: Saved[], base?: string) {
  const from = linked.at(-1)?.head ?? landing(repo, base);
  const check = `An independent review counts only for the commits its reviewer read. If its report names a head other than ${short(head)}, or it started before the newest commit here, save it for the head it read and review the rest as a fix diff.`;
  // With no merge target nothing marks where the change starts, so no list is better than history.
  if (!from) return { check };
  const listed = gitRun(repo, ['log', '--format=%h %s', '-n', '21', head, '--not', from]);
  const commits = listed.code ? [] : listed.stdout.split('\n').filter(Boolean);
  return {
    commits: commits.slice(0, 20),
    ...(commits.length > 20 ? { more: true } : {}),
    since: linked.length ? `the review of ${short(from)}` : 'the merge target',
    check,
  };
}

export function loadReview(repo: string, head: string): Review | undefined {
  if (!FULL_SHA.test(head)) return undefined;
  const path = join(reviewDir(repo), `${head}.json`);
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Review;
  } catch {
    return undefined;
  }
}

/** How far `head` runs past `reviewed`, when `reviewed` is one of its ancestors. */
export function commitsAfter(repo: string, reviewed: string, head: string): number | undefined {
  if (!FULL_SHA.test(reviewed) || reviewed === head) return undefined;
  if (gitRun(repo, ['merge-base', '--is-ancestor', reviewed, head]).code) return undefined;
  const count = gitRun(repo, ['rev-list', '--count', `${reviewed}..${head}`]);
  return count.code ? undefined : Number(count.stdout.trim());
}

const isAncestor = (repo: string, older: string, newer: string) =>
  !gitRun(repo, ['merge-base', '--is-ancestor', older, newer]).code;

/**
 * Where landed work sits: `base_branch`, else the remote's default branch, else main or master,
 * remote-tracking where it exists so moving the local branch can't hide a change's records.
 * Undefined when none exists.
 */
function landing(repo: string, base?: string): string | undefined {
  const remoteDefault = gitRun(repo, [
    'symbolic-ref',
    '-q',
    'refs/remotes/origin/HEAD',
  ]).stdout.trim();
  return [
    ...(base ? [`refs/remotes/origin/${base}`, `refs/heads/${base}`] : []),
    ...(remoteDefault ? [remoteDefault] : []),
    'refs/remotes/origin/main',
    'refs/remotes/origin/master',
    'refs/heads/main',
    'refs/heads/master',
  ].find((ref) => !gitRun(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).code);
}

/** The checked-out branch, empty when HEAD is detached: the branch a review is saved on. */
function checkedOut(repo: string): string {
  return gitRun(repo, ['symbolic-ref', '--short', '-q', 'HEAD']).stdout.trim();
}

/** Saved reviews of the commits `wanted` names, skipping `except`. */
function savedReviews(repo: string, wanted: Set<string>, except?: string): Saved[] {
  const dir = reviewDir(repo);
  if (!existsSync(dir)) return [];
  const out: Saved[] = [];
  for (const name of readdirSync(dir)) {
    const sha = name.replace(/\.json$/, '');
    if (sha === except || !wanted.has(sha)) continue;
    const review = loadReview(repo, sha);
    if (review) out.push({ head: sha, review });
  }
  return out;
}

/**
 * The saved reviews of `head`'s change, oldest first by ancestry: records of `head`'s commits that
 * aren't on the merge target and were saved on the checked-out branch. A change is its branch, so
 * a PR stacked below keeps its own records. A record whose tree is on the target (a squash merge) has
 * landed, and so have the records below it. With no merge target, no earlier records count.
 */
function changeReviews(repo: string, head: string, base?: string) {
  const target = landing(repo, base);
  if (!target) return { target, records: [] as Saved[] };
  // Newest first, every commit before its parents.
  const listed = gitRun(repo, ['log', '--topo-order', '--format=%H %T', head, '--not', target]);
  const order = new Map<string, number>();
  const treeOf = new Map<string, string>();
  for (const [index, line] of listed.stdout.split('\n').entries()) {
    const [sha, tree] = line.trim().split(' ');
    if (!sha || !tree) continue;
    order.set(sha, index);
    treeOf.set(sha, tree);
  }
  const mine = savedReviews(repo, new Set(order.keys()), head);
  const trees = new Set(
    gitRun(repo, ['log', '--format=%T', '-n', '1000', target]).stdout.split('\n'),
  );
  const landed = mine.filter((item) => trees.has(treeOf.get(item.head) ?? '-'));
  const branch = checkedOut(repo);
  const records = mine
    .filter(
      (item) =>
        (item.review.branch ?? '') === branch &&
        !landed.includes(item) &&
        !landed.some((done) => isAncestor(repo, item.head, done.head)),
    )
    .sort((a, b) => (order.get(b.head) ?? 0) - (order.get(a.head) ?? 0));
  return { target, records };
}

/** Saved reviews of this change's commits below `head`, nearest first. */
function reviewsBelow(repo: string, head: string, base?: string) {
  const found: { head: string; after: number; review: Review }[] = [];
  for (const item of changeReviews(repo, head, base).records) {
    const after = commitsAfter(repo, item.head, head);
    if (after !== undefined) found.push({ ...item, after });
  }
  return found.sort((a, b) => a.after - b.after);
}

/** The saved review nearest below `head`, for saying which commits still need one. */
export function lastReviewedBefore(repo: string, head: string, base?: string) {
  const nearest = reviewsBelow(repo, head, base)[0];
  return nearest && { head: nearest.head, after: nearest.after };
}

/** The refusal for a review that sits below the head being merged. */
export function unreviewedCommits(reviewed: string, after: number, head: string): string {
  const range = `${reviewed.slice(0, 12)}..${head.slice(0, 12)}`;
  return `${after} commit${after === 1 ? '' : 's'} after the reviewed head ${reviewed.slice(0, 12)} ${after === 1 ? 'has' : 'have'} no review: review ${range} (the fix diff), then record it with \`solo review --reviewed-head ${head} --level <level> --scope fix-diff ...\``;
}

/**
 * Why `solo merge` can't rely on a saved record: the level and reviewer its diff calls for, unless
 * the owner's recorded approval covers that decision. Records saved before this rule existed are
 * held to it too.
 */
export function savedLevelProblems(
  repo: string,
  review: Review,
  base?: string,
  policy?: ReviewPolicy,
): string[] {
  const head = review.head ?? '';
  if (!FULL_SHA.test(head)) return [];
  const { target, records } = changeReviews(repo, head, base);
  const refusals = levelRefusals(repo, head, review, target, records, policy);
  const covered = (overrode: string) =>
    approvals(review).some((given) => (given.decision ?? '').split('; ').includes(overrode));
  if (refusals.every((item) => covered(item.overrode))) return [];
  return [`the review saved for ${short(head)}: ${refusals.map((item) => item.reason).join('; ')}`];
}
