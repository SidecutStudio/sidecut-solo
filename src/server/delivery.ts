import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadReview } from '../helper/review/reviews.ts';

type Gate = {
  head: string;
  pr: { baseRepo: string; headRefOid: string; state: string; mergeCommit?: { oid: string } };
  required_checks: { name: string; bucket: string; state: string }[];
};
type Market = { repository: string; plugin: string };
const repository = /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export { repository };

async function github(path: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
  );
  try {
    const { stdout } = await promisify(execFile)('gh', ['api', path], {
      timeout: 15000,
      maxBuffer: 2 * 1024 * 1024,
      env,
    });
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

export async function publication(
  repo: string,
  merged: string | undefined,
  tag?: string,
  market?: Market,
  read = github,
) {
  if (!repository.test(repo) || !merged || !/^[a-f0-9]{40}$/.test(merged))
    return { release: 'unknown', marketplace: 'unknown' };
  let release = 'unknown';
  let marketplace = 'unknown';
  if (tag) {
    const [data, commit] = await Promise.all([
      read('repos/' + repo + '/releases/tags/' + tag),
      read('repos/' + repo + '/commits/refs/tags/' + tag),
    ]);
    if (data?.tag_name === tag && data.draft === false && data.published_at && commit?.sha)
      release = commit.sha === merged ? 'published' : 'different commit';
  }
  if (market) {
    const data = await read('repos/' + market.repository + '/contents/bundled/sources.json');
    try {
      const entry = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'))[market.plugin];
      if (entry?.repo && entry.commit)
        marketplace =
          entry.repo === repo && entry.commit === merged && (!tag || entry.ref === tag)
            ? 'matched'
            : 'different';
    } catch {}
  }
  return { release, marketplace };
}
export async function delivery(root: string, gate: Gate, tag?: string, market?: Market) {
  const { head, pr, required_checks: checks } = gate;
  if (!head || pr.headRefOid !== head || !Array.isArray(checks))
    throw new Error('Missing or inconsistent pull request head.');
  const review = loadReview(root, head);
  const merged = pr.state === 'MERGED' ? pr.mergeCommit?.oid : undefined;
  return {
    head,
    review:
      review?.head === head
        ? { level: review.level, scope: review.scope, blockingFindings: review.blocking_findings }
        : null,
    checks,
    merge: pr.state,
    mergeCommit: merged ?? null,
    tag: tag ?? null,
    ...(await publication(pr.baseRepo, merged, tag, market)),
  };
}
