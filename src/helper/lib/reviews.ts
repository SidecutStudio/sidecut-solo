// Saved review records, one per reviewed commit, under the Git common directory at
// solo-reviews/<sha>.json. `solo review` writes them; `solo merge` and `solo automerge` read them.
// Each states its level and whether it covered the whole change or only a fix diff, so the helper
// counts a PR's deep rounds (deep reviews of the whole change on its commits) and refuses one past
// deep_review_rounds: the session reports to the owner instead of looping. When the owner chooses
// a review the helper would refuse, the record keeps their words as owner_approval.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commonDir, gitRun, WorkflowError } from './git.ts';
import { atomicJson, now } from './state.ts';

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
  deep_round?: number;
  owner_approval?: { words: string; at: string };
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
const RANK: Record<string, number> = { light: 1, standard: 2, deep: 3 };

type Saved = { head: string; review: Review };

/** Approval words compared without case, punctuation or spacing, so a retyped copy still matches. */
function sameWords(a: string, b: string): boolean {
  const plain = (text: string) =>
    text
      .toLowerCase()
      .replace(/[\p{P}\p{S}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return plain(a) === plain(b);
}

/**
 * Why a fix-diff review can't follow `last`, or nothing when it can. After a light or standard
 * review of the whole change, the fix diff alone is enough. `owner` says whether the owner's
 * approval can lift the refusal; an older record without a level keeps the strict rule.
 */
function fixDiffRefusal(last: Saved) {
  const found = last.review.blocking_findings;
  if (found === 0) return undefined;
  const at = `the review of ${last.head.slice(0, 12)}`;
  const left = `left ${String(found)} blocker or major findings`;
  const level = last.review.level;
  if (!level)
    return {
      reason: `${at} states no level and ${left}, so this head needs a review of the whole change (--scope whole)`,
      owner: false,
    };
  if (level === 'deep')
    return {
      reason: `${at} was a deep review that ${left}: review the full change again at deep (--level deep --scope whole). ${APPROVE}`,
      owner: true,
    };
  if ((last.review.scope ?? 'whole') === 'fix-diff')
    return {
      reason: `${at} was a review of only a fix diff and ${left}: review the full change again at its own level (--scope whole). ${APPROVE}`,
      owner: true,
    };
  return undefined;
}

/** Why `review` can't replace the record already saved for its head: it would say less. */
function weakerThanSaved(saved: Review, review: Review, scope: string) {
  const old = `${saved.level ?? 'unlevelled'} ${saved.scope ?? 'whole'} review with ${String(saved.blocking_findings)} blocker or major findings`;
  const weaker: string[] = [];
  if ((RANK[review.level ?? ''] ?? 0) < (RANK[saved.level ?? ''] ?? 0))
    weaker.push('a lower level');
  if (scope === 'fix-diff' && (saved.scope ?? 'whole') === 'whole') weaker.push('a narrower scope');
  const before = saved.blocking_findings;
  const after = review.blocking_findings;
  if (typeof before === 'number' && typeof after === 'number' && after < before)
    weaker.push('fewer findings');
  if (!weaker.length) return undefined;
  return {
    reason: `a ${old} is already saved for this head, and this one has ${weaker.join(', ')}, so the stronger record stays. Review a new head, or save the same or a stronger review. ${APPROVE}`,
    overrode: `replacing the ${old} saved for this head`,
  };
}

/**
 * Saves a review of one commit. A review with blocking findings is kept too: it is the record.
 * `solo review` must state the level; a merge keeps the review it relied on as it was given.
 * `approved` is the owner's words letting this one record past the fix-diff rule, the deep rule,
 * the deep-round cap or a weaker re-save; it lifts nothing else, and the record keeps its findings.
 */
export function saveReview(
  repo: string,
  review: Review,
  cap = 3,
  base?: string,
  asked = true,
  approved?: string,
) {
  const head = review.head ?? '';
  if (!FULL_SHA.test(head))
    throw new WorkflowError('review: --reviewed-head must be the full commit SHA you reviewed');
  if (gitRun(repo, ['cat-file', '-e', `${head}^{commit}`]).code)
    throw new WorkflowError(`review: ${head} is not a commit in this repository; fetch it first`);
  const problems = reviewProblems(review).filter((reason) => !/unresolved blocking/.test(reason));
  if (asked && !(REVIEW_LEVELS as readonly string[]).includes(review.level ?? ''))
    problems.push('review must state its level (--level light, standard or deep)');
  const scope = review.scope ?? 'whole';
  if (!(REVIEW_SCOPES as readonly string[]).includes(scope))
    problems.push('--scope must be whole or fix-diff');
  const words = approved?.trim();
  if (approved !== undefined && !words)
    problems.push("--owner-approved needs the owner's words, as they gave them");
  if (problems.length) throw new WorkflowError(`review: ${problems.join('; ')}`);
  // The change is the commits below the head that aren't on the base branch yet, whatever branch
  // (or detached HEAD) is checked out.
  const below = reviewsBelow(repo, head, base);
  const saved = loadReview(repo, head);
  // Each refusal the owner's approval would lift, and what it would override.
  const refusals: { reason: string; overrode: string }[] = [];
  const last = below[0];
  const lastFound = last?.review.blocking_findings;
  if (asked && scope === 'fix-diff') {
    if (!last)
      throw new WorkflowError(
        'review: no earlier review of this change is saved, so this head needs a review of the whole change (--scope whole)',
      );
    const refused = fixDiffRefusal(last);
    if (refused && !refused.owner) throw new WorkflowError(`review: ${refused.reason}`);
    if (refused)
      refusals.push({
        reason: refused.reason,
        overrode: `a review of only the fix diff, after the review of ${last.head.slice(0, 12)} left ${String(lastFound)} blocker or major findings`,
      });
  } else if (asked && review.level !== 'deep' && last?.review.level === 'deep' && lastFound !== 0) {
    // After any deep review that left blockers or majors, the next review is a whole deep one, so
    // relabelling it lighter can't open the fix-diff path.
    refusals.push({
      reason: `the deep review of ${last.head.slice(0, 12)} left ${String(lastFound)} blocker or major findings, so the next review must be a deep review of the whole change (--level deep). ${APPROVE}`,
      overrode: `a ${String(review.level)} review of the whole change, after the deep review of ${last.head.slice(0, 12)} left ${String(lastFound)} blocker or major findings`,
    });
  }
  let round: number | undefined;
  if (asked && review.level === 'deep' && scope === 'whole') {
    const done = below.filter(
      (item) => item.review.level === 'deep' && (item.review.scope ?? 'whole') === 'whole',
    ).length;
    if (done >= cap)
      refusals.push({
        reason: `this change has had ${done} deep review rounds, the most deep_review_rounds allows (${cap}). Stop and ask the owner to choose: rethink the design, accept the remaining minor findings, a review of just the fixes, or one more full round. Record a review or round the helper refuses with --owner-approved "<their words>"; never raise deep_review_rounds to get past this`,
        overrode: `deep round ${done + 1}, past deep_review_rounds (${cap})`,
      });
    round = done + 1;
  }
  const weaker = asked && saved ? weakerThanSaved(saved, review, scope) : undefined;
  if (weaker) refusals.push(weaker);
  if (refusals.length && !words)
    throw new WorkflowError(`review: ${refusals.map((item) => item.reason).join('; ')}`);
  if (words && !refusals.length)
    throw new WorkflowError(
      "review: --owner-approved: nothing here needs the owner's approval, so record the review without it",
    );
  const earlier = [...below.map((item) => item.review), ...(saved ? [saved] : [])];
  if (
    words &&
    earlier.some((item) => item.owner_approval && sameWords(item.owner_approval.words, words))
  )
    throw new WorkflowError(
      'review: --owner-approved: these words already approved an earlier review of this change. Each extra round needs its own approval: ask the owner and quote their reply to this decision exactly',
    );
  const approval = words ? { words, at: now() } : asked ? undefined : review.owner_approval;
  const record = {
    head,
    reviewer: review.reviewer,
    blocking_findings: review.blocking_findings,
    notes: review.notes,
    ...(review.level ? { level: review.level, scope } : {}),
    ...(round ? { deep_round: round } : {}),
    ...(approval ? { owner_approval: approval } : {}),
    at: now(),
  };
  const path = join(reviewDir(repo), `${head}.json`);
  atomicJson(path, record);
  return {
    path,
    review: record,
    ...(round ? { deep_rounds: { used: round, cap } } : {}),
    ...(words && refusals.length
      ? { owner_approval: { words, overrode: refusals.map((item) => item.overrode).join('; ') } }
      : {}),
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

/**
 * Saved reviews of commits below `head` on its own line of work, nearest first. Reviews of
 * commits already on the base branch belong to earlier PRs, so they never count.
 */
function reviewsBelow(repo: string, head: string, base?: string) {
  const dir = reviewDir(repo);
  if (!existsSync(dir)) return [];
  // Without base_branch, the clone's own record of the remote default branch.
  const target =
    base ||
    gitRun(repo, ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD'])
      .stdout.trim()
      .replace(/^origin\//, '');
  const baseRefs = target
    ? [`refs/remotes/origin/${target}`, `refs/heads/${target}`].filter(
        (ref) => !gitRun(repo, ['rev-parse', '--verify', '--quiet', ref]).code,
      )
    : [];
  const found: { head: string; after: number; review: Review }[] = [];
  for (const name of readdirSync(dir)) {
    const sha = name.replace(/\.json$/, '');
    if (baseRefs.some((ref) => !gitRun(repo, ['merge-base', '--is-ancestor', sha, ref]).code))
      continue;
    const after = commitsAfter(repo, sha, head);
    const review = after === undefined ? undefined : loadReview(repo, sha);
    if (after !== undefined && review) found.push({ head: sha, after, review });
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
