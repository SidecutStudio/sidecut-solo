// Merges that must wait for another repository's release: `--requires-tag OWNER/REPO@TAG` names a
// tag that has to exist on GitHub first, such as the pack tag a pin moves to. Read over REST
// (`gh api`), which every host allows; GraphQL and `gh release` are refused in some.
import { spawn, WorkflowError } from '../git/git.ts';

const SPEC = /^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)@([A-Za-z0-9][\w./+-]*)$/;

/** The owner, repository and tag a `--requires-tag` value names; refuses anything else. */
export function parseRequiredTag(value: string) {
  const match = SPEC.exec(value);
  if (!match || value.includes('..') || value.endsWith('/') || value.endsWith('.lock'))
    throw new WorkflowError(
      `--requires-tag ${JSON.stringify(value)}: give it as OWNER/REPO@TAG, such as acme/rules@v1.2.0`,
    );
  const [, owner, name, tag] = match as unknown as [string, string, string, string];
  return { owner, name, tag, repository: `${owner}/${name}` };
}

/** The REST call that finds one tag. */
export function tagCommand(value: string): string[] {
  const { repository, tag } = parseRequiredTag(value);
  const path = tag.split('/').map(encodeURIComponent).join('/');
  return ['gh', 'api', `repos/${repository}/git/ref/tags/${path}`, '--jq', '.ref'];
}

/**
 * Why each required tag doesn't hold yet, with the step that clears it; empty when every one
 * exists. A tag GitHub can't be asked about blocks too, since a merge must not guess.
 */
export function requiredTagProblems(repo: string, values: string[]): string[] {
  const problems: string[] = [];
  for (const value of [...new Set(values)]) {
    const { repository, tag } = parseRequiredTag(value);
    const argv = tagCommand(value);
    const check = argv.slice(0, 3).join(' ');
    let found: ReturnType<typeof spawn>;
    try {
      found = spawn(argv, repo, undefined, 30_000);
    } catch (error) {
      problems.push(
        `couldn't ask GitHub whether ${repository} has tag ${tag} (${(error as Error).message}): check with \`${check}\`, then run this again`,
      );
      continue;
    }
    const out = `${found.stdout}\n${found.stderr}`;
    if (!found.code && found.stdout.trim() === `refs/tags/${tag}`) continue;
    if (
      /HTTP 404|Not Found/i.test(out) ||
      (!found.code && found.stdout.trim() !== `refs/tags/${tag}`)
    )
      problems.push(
        `this merge waits for ${repository} to publish tag ${tag}, which GitHub doesn't have yet: wait until ${repository} releases it (\`${check}\` finds it then), then run this again with the same --requires-tag`,
      );
    else
      problems.push(
        `couldn't ask GitHub whether ${repository} has tag ${tag} (${out.trim().split('\n')[0]?.slice(0, 200) || `exit ${found.code}`}): check with \`${check}\`, then run this again`,
      );
  }
  return problems;
}
