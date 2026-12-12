// A likely answer to "does merging publish?", read from the repository's workflows: one that runs
// on a push to the base branch, or after a workflow on it finishes, and tags, releases, publishes
// or deploys. It is evidence for the agent to check, never the answer itself: the publication
// effect is still given with --publication-effect or the setting, and permission by the user. With
// no such workflow the answer is unknown, never none: what it can't see may still publish.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';

type Evidence = { workflow: string; trigger: string; publishes: string[] };
export type PublicationInference = {
  likely: 'automatic' | 'unknown';
  evidence: Evidence[];
  note: string;
};

/** Steps that make a release, tag, package or deployment, by what they run or use. */
const PUBLISHES: [string, RegExp][] = [
  [
    'publishes a package',
    /\b(npm|pnpm|yarn|bun)\s+publish\b|\b(twine upload|cargo publish|gem push|poetry publish|uv publish)\b/i,
  ],
  [
    'makes a release',
    /\bgh\s+release\s+create\b|softprops\/action-gh-release|release-please|semantic-release|changesets\/action|goreleaser/i,
  ],
  [
    'pushes a tag',
    /\bgit\s+tag\b|\bgit\s+push\b[^\n]*(--tags|refs\/tags)|\/git\/refs\b[^\n]*tags/i,
  ],
  [
    'deploys',
    /\bdeploy\b|actions\/deploy-pages|\bwrangler\s+(deploy|publish)\b|\bvercel\b[^\n]*--prod|\bfly(ctl)?\s+deploy\b|\bnetlify\s+deploy\b|\bdocker\s+push\b|gh-pages/i,
  ],
];

/** A GitHub Actions branch filter pattern as a regex: `**` crosses slashes, `*` doesn't. */
function glob(pattern: string): RegExp {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i] as string;
    if (c === '*' && pattern[i + 1] === '*') {
      out += '.*';
      i++;
    } else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '.';
    else out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
}

const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : typeof value === 'string' ? [value] : [];

/** Whether a trigger's branch filters let `branch` through; no filter lets every branch through. */
function onBranch(filter: Record<string, unknown> | null | undefined, branch: string): boolean {
  if (!filter || typeof filter !== 'object') return true;
  const ignore = list(filter['branches-ignore']);
  if (ignore.some((p) => glob(p).test(branch))) return false;
  const branches = list(filter.branches);
  if (!branches.length) {
    // Tags alone and no branches: a push of a tag only, never the merge itself.
    return !list(filter.tags).length || ignore.length > 0;
  }
  let match = false;
  for (const pattern of branches)
    if (pattern.startsWith('!')) {
      if (glob(pattern.slice(1)).test(branch)) match = false;
    } else if (glob(pattern).test(branch)) match = true;
  return match;
}

/** The triggers of one workflow that a merge into `branch` sets off. */
function mergeTriggers(on: unknown, branch: string): string[] {
  const events: Record<string, unknown> =
    typeof on === 'string'
      ? { [on]: null }
      : Array.isArray(on)
        ? Object.fromEntries(on.map((name) => [String(name), null]))
        : on && typeof on === 'object'
          ? (on as Record<string, unknown>)
          : {};
  const found: string[] = [];
  if ('push' in events && onBranch(events.push as Record<string, unknown>, branch))
    found.push(`push to ${branch}`);
  if ('workflow_run' in events) {
    const run = (events.workflow_run ?? {}) as Record<string, unknown>;
    if (onBranch(run, branch))
      found.push(
        `workflow_run after ${list(run.workflows).join(', ') || 'another workflow'} on ${branch}`,
      );
  }
  return found;
}

/** The text a workflow's jobs run or use, step by step. */
function jobTexts(jobs: unknown): string[] {
  if (!jobs || typeof jobs !== 'object') return [];
  return Object.values(jobs as Record<string, unknown>).flatMap((job) => {
    if (!job || typeof job !== 'object') return [];
    const { uses, steps } = job as { uses?: unknown; steps?: unknown };
    const parts = typeof uses === 'string' ? [uses] : [];
    for (const step of Array.isArray(steps) ? steps : [])
      if (step && typeof step === 'object')
        for (const key of ['uses', 'run', 'name'])
          if (typeof (step as Record<string, unknown>)[key] === 'string')
            parts.push((step as Record<string, string>)[key] as string);
    return parts;
  });
}

/** Reads `.github/workflows/` in the checkout for workflows a merge into `branch` would start. */
export function inferPublication(repo: string, branch: string | undefined): PublicationInference {
  const note =
    "Inferred from the workflows in this checkout, so it is evidence, not the answer: check it, then pass --publication-effect (or set publication_effect). It never grants publication; that stays the user's to allow. It can't see reusable workflows from other repositories, scripts a step runs, or deploys a hosting service makes from its own Git integration (Vercel, Netlify and the like), so finding nothing is unknown, not none.";
  const dir = join(repo, '.github', 'workflows');
  if (!branch || !existsSync(dir)) return { likely: 'unknown', evidence: [], note };
  const evidence: Evidence[] = [];
  for (const name of readdirSync(dir)
    .filter((f) => /\.ya?ml$/i.test(f))
    .sort()) {
    let parsed: Record<string, unknown>;
    try {
      parsed = parseYaml(readFileSync(join(dir, name), 'utf8')) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    // YAML 1.1 readers turn a bare `on` key into true.
    const triggers = mergeTriggers(parsed.on ?? (parsed as Record<string, unknown>).true, branch);
    if (!triggers.length) continue;
    const texts = jobTexts(parsed.jobs);
    const publishes = PUBLISHES.filter(([, re]) => texts.some((text) => re.test(text))).map(
      ([what]) => what,
    );
    if (publishes.length)
      evidence.push({
        workflow: `.github/workflows/${name}`,
        trigger: triggers.join('; '),
        publishes,
      });
  }
  return { likely: evidence.length ? 'automatic' : 'unknown', evidence, note };
}
