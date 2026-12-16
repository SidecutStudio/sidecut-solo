import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { git, gitRun, inventory } from '../../src/helper/git/git.ts';
import { stubHome } from '../env.ts';
import { cli, commit, fakeGh, makeRepo, type Rule, scratch, settingsPath } from './fixture.ts';
import { PR, provider, restPr } from './gh-replies.ts';

beforeEach(() => stubHome(scratch()));
afterEach(() => vi.unstubAllEnvs());

describe('saved reviews and stacked PRs', () => {
  const OPEN_LIST = 'repos/{owner}/{repo}/pulls?state=open&per_page=100';
  const flags = ['--authorized', '--publication-effect', 'none', '--host-scope', 'allowed'];
  const review = (repo: string, head: string, count = '0') =>
    cli([
      ...['--repo', repo, 'review', '--reviewed-head', head, '--reviewer', 'independent'],
      ...['--level', 'standard', '--review-notes', 'Read the diff and tests'],
      ...['--blocking-findings', count],
    ]);

  test('merge uses the review saved for HEAD, and a merge leaves one behind', () => {
    const { repo } = makeRepo();
    const head = inventory(repo).head;
    const saved = review(repo, head);
    expect(saved.code).toBe(0);
    expect(JSON.parse(saved.stdout).path).toContain(join('solo-reviews', `${head}.json`));
    fakeGh(provider(head));
    const merged = cli(['--repo', repo, 'merge', '1', ...flags]);
    expect(merged.stderr).not.toContain('Blocked');
    expect(JSON.parse(merged.stdout).state).toBe('MERGED');

    // An inline review that merges is saved too.
    const other = makeRepo().repo;
    const otherHead = inventory(other).head;
    fakeGh(provider(otherHead));
    const inline = cli([
      ...['--repo', other, 'merge', '1', '--reviewed-head', otherHead, '--reviewer', 'user'],
      ...['--review-notes', 'x', '--blocking-findings', '0', ...flags],
    ]);
    expect(inline.code).toBe(0);
    const record = join(git(other, ['rev-parse', '--git-common-dir']), 'solo-reviews');
    expect(
      JSON.parse(readFileSync(join(other, record, `${otherHead}.json`), 'utf8')).reviewer,
    ).toBe('user');
  });

  test('an inline or file review passes the solo review rules before merge relies on it', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    commit(repo, 'change.ts', 'change\n', 'the change');
    expect(review(repo, inventory(repo).head).code).toBe(0);
    const deep = cli([
      ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
      ...['--reviewer', 'independent', '--level', 'deep', '--review-notes', 'Read it'],
      ...['--blocking-findings', '2'],
    ]);
    expect(deep.code).toBe(0);
    commit(repo, 'fix.ts', 'fixed\n', 'fix the blockers');
    const head = inventory(repo).head;
    const calls = fakeGh(provider(head));
    const inline = cli([
      ...['--repo', repo, 'merge', '1', '--reviewed-head', head, '--reviewer', 'user'],
      ...['--review-notes', 'x', '--blocking-findings', '0', ...flags],
    ]);
    expect(inline.code).toBe(2);
    expect(inline.stderr).toContain('must be a deep review of the whole change');
    expect(inline.stderr).toContain('Record the review with `solo review`');
    const file = join(repo, '..', 'review.json');
    writeFileSync(
      file,
      JSON.stringify({ head, reviewer: 'user', notes: 'x', blocking_findings: 0, level: 'light' }),
    );
    expect(cli(['--repo', repo, 'merge', '1', '--review', file, ...flags]).stderr).toContain(
      'must be a deep review of the whole change',
    );
    expect(calls()).toEqual([]);
  });

  test('a merge keeps the record already saved for its head', () => {
    const { repo } = makeRepo();
    const head = inventory(repo).head;
    const saved = cli([
      ...['--repo', repo, 'review', '--reviewed-head', head, '--reviewer', 'independent'],
      ...['--level', 'deep', '--review-notes', 'Read the whole change', '--blocking-findings', '0'],
    ]);
    expect(saved.code).toBe(0);
    fakeGh(provider(head));
    const merged = cli([
      ...['--repo', repo, 'merge', '1', '--reviewed-head', head, '--reviewer', 'user'],
      ...['--review-notes', 'x', '--blocking-findings', '0', ...flags],
    ]);
    expect(merged.code).toBe(0);
    const dir = join(repo, git(repo, ['rev-parse', '--git-common-dir']), 'solo-reviews');
    const record = JSON.parse(readFileSync(join(dir, `${head}.json`), 'utf8'));
    expect(record).toMatchObject({ level: 'deep', notes: 'Read the whole change' });
  });

  test("merge accepts a record saved with the owner's approval, and keeps the approval", () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    commit(repo, 'change.ts', 'change\n', 'the change');
    const deep = (count: string, extra: string[] = []) =>
      cli([
        ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
        ...['--reviewer', 'independent', '--level', 'deep', '--review-notes', 'Read it'],
        ...['--blocking-findings', count, ...extra],
      ]);
    expect(deep('1').code).toBe(0);
    commit(repo, 'fix.ts', 'fixed\n', 'fix the major');
    const head = inventory(repo).head;
    const words = 'Review just the fix for the major';
    expect(deep('0', ['--scope', 'fix-diff', '--owner-approved', words]).code).toBe(0);
    fakeGh(provider(head));
    const merged = cli(['--repo', repo, 'merge', '1', ...flags]);
    expect(merged.stderr).not.toContain('Blocked');
    expect(JSON.parse(merged.stdout).state).toBe('MERGED');
    const dir = join(repo, git(repo, ['rev-parse', '--git-common-dir']), 'solo-reviews');
    const record = JSON.parse(readFileSync(join(dir, `${head}.json`), 'utf8'));
    expect(record.owner_approval.words).toBe(words);
  });

  const inlineMerge = (repo: string) => {
    const head = inventory(repo).head;
    fakeGh(provider(head));
    return cli([
      ...['--repo', repo, 'merge', '1', '--reviewed-head', head, '--reviewer', 'independent'],
      ...['--review-notes', 'x', '--blocking-findings', '0', ...flags],
    ]);
  };
  const saveAt = (repo: string, level: string, count: string, extra: string[] = []) =>
    cli([
      ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
      ...['--reviewer', 'independent', '--level', level, '--review-notes', 'Read it'],
      ...['--blocking-findings', count, ...extra],
    ]);
  const featureRepo = () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    commit(repo, 'a.ts', 'a\n', 'the change');
    return repo;
  };

  test('review handoff pins the independent range without copying the change', () => {
    const repo = featureRepo();
    const base = git(repo, ['rev-parse', 'main']);
    const first = inventory(repo).head;
    expect(saveAt(repo, 'standard', '0').code).toBe(0);
    commit(repo, 'b.ts', 'sensitive contents'.repeat(2000), 'fix');
    const head = inventory(repo).head;
    const file = join(repo, '.git', 'checks.json');
    writeFileSync(file, JSON.stringify({ head, risks: [], checks: { focused: 'pass' } }));
    for (const [scope, start] of [
      ['whole', base],
      ['fix-diff', first],
    ] as const) {
      const out = cli([
        '--repo',
        repo,
        'review-ready',
        '--level',
        'standard',
        '--scope',
        scope,
        '--checks',
        file,
      ]);
      expect(out.code, out.stderr).toBe(0);
      expect(JSON.parse(out.stdout).range).toEqual({ base: start, head, scope, level: 'standard' });
      expect(out.stdout).not.toContain('sensitive contents');
    }
  });

  test('review handoff allows light fix-diff after same-agent review and blocks unstable ranges', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    commit(repo, 'notes.md', 'first\n', 'doc change');
    const first = inventory(repo).head;
    const saved = cli([
      '--repo',
      repo,
      'review',
      '--reviewed-head',
      first,
      '--reviewer',
      'same-agent',
      '--level',
      'light',
      '--scope',
      'whole',
      '--blocking-findings',
      '1',
      '--review-notes',
      'Fixed a typo to recheck on the next commit.',
    ]);
    expect(saved.code, saved.stderr).toBe(0);

    commit(repo, 'notes.md', 'second\n', 'doc fix');
    const second = inventory(repo).head;
    const file = join(repo, '.git', 'checks.json');
    writeFileSync(file, JSON.stringify({ head: second, risks: [], checks: { focused: 'pass' } }));

    const lightOk = cli([
      '--repo',
      repo,
      'review-ready',
      '--level',
      'light',
      '--scope',
      'fix-diff',
      '--checks',
      file,
    ]);
    expect(lightOk.code, lightOk.stderr).toBe(0);
    expect(JSON.parse(lightOk.stdout).range).toEqual({
      base: first,
      head: second,
      scope: 'fix-diff',
      level: 'light',
    });

    const missingIndependent = cli([
      '--repo',
      repo,
      'review-ready',
      '--level',
      'standard',
      '--scope',
      'fix-diff',
      '--checks',
      file,
    ]);
    expect(missingIndependent.code).toBe(2);
    expect(missingIndependent.stderr).toContain('No stable independent range');

    // Moving the merge-base after an independent review invalidates fix-diff range pinning.
    const movedRepo = featureRepo();
    expect(saveAt(movedRepo, 'standard', '0').code).toBe(0);
    git(movedRepo, ['checkout', '-q', 'main']);
    commit(movedRepo, 'main-update.ts', 'm\n', 'main advances');
    git(movedRepo, ['checkout', '-q', 'feature']);
    git(movedRepo, ['merge', '-q', '--no-edit', 'main']);
    commit(movedRepo, 'b.ts', 'b\n', 'fix after merge');
    const movedHead = inventory(movedRepo).head;
    const movedFile = join(movedRepo, '.git', 'checks.json');
    writeFileSync(
      movedFile,
      JSON.stringify({ head: movedHead, risks: [], checks: { focused: 'pass' } }),
    );
    const movedOut = cli([
      '--repo',
      movedRepo,
      'review-ready',
      '--level',
      'standard',
      '--scope',
      'fix-diff',
      '--checks',
      movedFile,
    ]);
    expect(movedOut.code).toBe(2);
    expect(movedOut.stderr).toContain('No stable independent range');
  });

  test("an inline merge review takes the deep level of the head's saved record", () => {
    const repo = featureRepo();
    expect(saveAt(repo, 'deep', '2').code).toBe(0);
    commit(repo, 'b.ts', 'b\n', 'fix');
    expect(saveAt(repo, 'deep', '0').code).toBe(0);
    const merged = inlineMerge(repo);
    expect(merged.stderr).not.toContain('Blocked');
    expect(merged.code).toBe(0);
  });

  test("an inline merge review after a fix-diff review with a major takes the head's saved level", () => {
    const repo = featureRepo();
    expect(saveAt(repo, 'standard', '0').code).toBe(0);
    commit(repo, 'b.ts', 'b\n', 'fix');
    expect(saveAt(repo, 'standard', '1', ['--scope', 'fix-diff']).code).toBe(0);
    commit(repo, 'c.ts', 'c\n', 'fix again');
    expect(saveAt(repo, 'standard', '0').code).toBe(0);
    const merged = inlineMerge(repo);
    expect(merged.stderr).not.toContain('Blocked');
    expect(merged.code).toBe(0);
  });

  test('an inline merge review of an owner-approved extra deep round merges', () => {
    const repo = featureRepo();
    for (let i = 0; i < 3; i++) {
      commit(repo, `r${i}.ts`, `${i}\n`, `round ${i}`);
      expect(saveAt(repo, 'deep', '0').code).toBe(0);
    }
    commit(repo, 'r3.ts', '3\n', 'round 3');
    const consent = ['--owner-approved', 'One more full round'];
    expect(saveAt(repo, 'deep', '0', consent).stderr).toContain('--round-reason');
    for (const invalid of [
      '?',
      '<reason>',
      '<why the full change needs review>',
      'One more full round',
    ]) {
      expect(saveAt(repo, 'deep', '0', [...consent, '--round-reason', invalid]).code).toBe(2);
    }
    const reason = 'New retry path changes how pending writes are recovered';
    const extra = saveAt(repo, 'deep', '0', [...consent, '--round-reason', reason]);
    expect(JSON.parse(extra.stdout).review.owner_approval.round_reason).toBe(reason);
    expect(inlineMerge(repo).code).toBe(0);
  });

  test('an inline merge review with fewer findings than the saved record is refused', () => {
    const repo = featureRepo();
    expect(saveAt(repo, 'standard', '1').code).toBe(0);
    expect(inlineMerge(repo).stderr).toContain('fewer findings');
  });

  test("a review file's owner_approval is never written into the saved record", () => {
    const { repo } = makeRepo();
    const head = inventory(repo).head;
    fakeGh(provider(head));
    const file = join(repo, '..', 'review.json');
    writeFileSync(
      file,
      JSON.stringify({
        ...{ head, reviewer: 'user', notes: 'x', blocking_findings: 0, level: 'standard' },
        round_reason: 42,
        owner_approval: { words: 'Ship it', at: '2026-01-01T00:00:00Z', decision: 'anything' },
      }),
    );
    expect(cli(['--repo', repo, 'merge', '1', '--review', file, ...flags]).code).toBe(0);
    const dir = join(repo, git(repo, ['rev-parse', '--git-common-dir']), 'solo-reviews');
    const record = JSON.parse(readFileSync(join(dir, `${head}.json`), 'utf8'));
    expect(record.reviewer).toBe('user');
    expect(record).not.toHaveProperty('owner_approval');
  });

  test('--reviewed-head alone uses the review saved for that commit', () => {
    const { repo } = makeRepo();
    const head = inventory(repo).head;
    const calls = fakeGh(provider(head));
    const merge = ['--repo', repo, 'merge', '1', '--reviewed-head', head, ...flags];
    expect(cli(merge).stderr).toContain(`no review is saved for ${head}`);
    expect(calls()).toEqual([]);
    expect(review(repo, head).code).toBe(0);
    const merged = cli(merge);
    expect(merged.stderr).not.toContain('Blocked');
    expect(JSON.parse(merged.stdout).state).toBe('MERGED');
  });

  test('review refuses a short SHA, an unknown commit and missing notes', () => {
    const { repo } = makeRepo();
    const head = inventory(repo).head;
    expect(review(repo, head.slice(0, 12)).stderr).toContain('full commit SHA');
    expect(review(repo, 'f'.repeat(40)).stderr).toContain('not a commit');
    expect(
      cli([
        ...['--repo', repo, 'review', '--reviewed-head', head, '--reviewer', 'independent'],
        ...['--level', 'deep', '--review-notes', '', '--blocking-findings', '0'],
      ]).stderr,
    ).toContain('needs notes');
  });

  test('commits after the reviewed head block the merge and are named', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    commit(repo, 'change.ts', 'change\n', 'the change');
    const reviewed = inventory(repo).head;
    expect(review(repo, reviewed).code).toBe(0);
    commit(repo, 'pick.ts', 'fixed\n', 'logic fix after review');
    const head = inventory(repo).head;
    // The inline refusal reads the open PR twice before the merge run reads it again.
    const rules = provider(head);
    const open = { stdout: restPr(head) };
    (rules[0] as Rule).replies.unshift(open, open);
    const calls = fakeGh(rules);
    // No review for HEAD: the saved one below it is named before the network is touched.
    let result = cli(['--repo', repo, 'merge', '1', ...flags]);
    expect(result.stderr).toContain(`1 commit after the reviewed head ${reviewed.slice(0, 12)}`);
    expect(calls()).toEqual([]);
    // The same review given inline is refused with the same reason, not a generic one.
    result = cli([
      ...['--repo', repo, 'merge', '1', '--reviewed-head', reviewed, '--reviewer', 'independent'],
      ...['--review-notes', 'x', '--blocking-findings', '0', ...flags],
    ]);
    expect(result.stderr).toContain('1 commit after the reviewed head');
    expect(result.stderr).not.toContain('review does not cover current HEAD');
    expect(calls().some((call) => call[1] === '--method')).toBe(false);
    // Reviewing the new head clears it.
    expect(review(repo, head).code).toBe(0);
    result = cli(['--repo', repo, 'merge', '1', ...flags]);
    expect(result.code).toBe(0);
  });

  test("a review of a commit already on the base branch isn't named for a new branch", () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo), 'base_branch = "main"\n');
    writeFileSync(join(repo, '.git/info/exclude'), '.solo/\n');
    expect(review(repo, inventory(repo).head).code).toBe(0);
    git(repo, ['switch', '-c', 'next']);
    commit(repo, 'new.txt', 'new\n', 'a new change');
    const result = cli(['--repo', repo, 'merge', '1', ...flags]);
    expect(result.stderr).toContain('needs a review');
    expect(result.stderr).not.toContain('after the reviewed head');
  });

  test('a stacked PR waits for the one below it, and a merge names the PRs stacked on it', () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo), 'base_branch = "main"\n');
    writeFileSync(join(repo, '.git/info/exclude'), '.solo/\n');
    const head = inventory(repo).head;
    expect(review(repo, head).code).toBe(0);
    const here = { full_name: 'o/r' };
    const fork = { full_name: 'someone/r' };
    const side = (ref: string, repo = here) => ({ ref, repo });
    const pr = (base: string, merged = false) => ({
      ...restPr(head, merged),
      head: { sha: head, ...side('step-2') },
      base: side(base),
    });
    const open = (number: number, headRef: string, base: string, repo = here) => ({
      number,
      head: side(headRef, repo),
      base: side(base),
    });
    const list = [
      open(1, 'step-1', 'main'),
      open(2, 'step-2', 'step-1'),
      open(3, 'step-3', 'step-2'),
      open(4, 'release', 'main', fork),
    ];
    const rules = (base: string, pages = [list]) => [
      { args: ['api', OPEN_LIST], replies: [{ stdout: pages }] },
      {
        args: ['api', PR],
        replies: [{ stdout: pr(base) }, { stdout: pr(base) }, { stdout: pr(base, true) }],
      },
      ...provider(head).slice(1),
    ];
    let calls = fakeGh(rules('step-1'));
    const refused = cli(['--repo', repo, 'merge', '1', ...flags]);
    expect(refused.stderr).toContain('is stacked on PR 1 (step-1): merge PR 1 first');
    expect(calls().some((call) => call[1] === '--method')).toBe(false);

    // A fork's branch named like this PR's base is not a PR below it.
    fakeGh(rules('release', [[open(4, 'release', 'main', fork)]]));
    expect(cli(['--repo', repo, 'merge', '1', ...flags]).stderr).not.toContain('stacked');

    calls = fakeGh(rules('main'));
    const merged = cli(['--repo', repo, 'merge', '1', ...flags]);
    expect(merged.code).toBe(0);
    const stacked = JSON.parse(merged.stdout).stacked_prs;
    expect(stacked).toEqual([
      expect.objectContaining({
        pr: 3,
        retarget: 'gh api -X PATCH repos/{owner}/{repo}/pulls/3 -f base=main',
      }),
    ]);
  });

  test('brief names the helper, the required checks and the follow-up rule', () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo), 'required_checks = ["gate", "e2e"]\n');
    const out = cli(['--repo', repo, 'brief']);
    expect(out.code).toBe(0);
    expect(out.stdout).toContain('scripts/solo');
    expect(out.stdout).toContain('gate, e2e');
    expect(out.stdout).toContain('solo review --reviewed-head');
    expect(out.stdout).toContain('follow-ups');
    expect(out.stdout).toContain('--no-verify');
    expect(out.stdout).toContain('solo automerge <pr>');
    expect(out.stdout).toContain('After 3 deep rounds');
    expect(out.stdout).toContain('review-ready');
    expect(out.stdout).toContain('--owner-approved');
    expect(out.stdout).toContain('never after a fix-diff review that left them');
    expect(out.stdout).toContain("style of the repo's last 20 commit subjects");
    // The paragraph goes to stdout alone, and says what to do when its launcher path goes stale.
    expect(out.stderr).toBe('');
    expect(out.stdout).toContain('ask your parent for a fresh `solo brief`');
  });

  test('brief asks for Conventional Commits when commit_style says so', () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo), 'commit_style = "conventional"\n');
    const out = cli(['--repo', repo, 'brief']);
    expect(out.code).toBe(0);
    expect(out.stdout).toContain('`type(scope): summary`');
    expect(out.stdout).not.toContain('last 20 commit subjects');
  });
});

describe('deep review rounds', () => {
  const save = (repo: string, level: string, count: string, scope?: string) =>
    cli([
      ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
      ...['--reviewer', 'independent', '--level', level, '--review-notes', 'Read the change'],
      ...['--blocking-findings', count, ...(scope ? ['--scope', scope] : [])],
    ]);
  let n = 0;
  const fix = (repo: string) => commit(repo, `fix${++n}.ts`, `${n}\n`, `fix ${n}`);

  test('a fourth deep round on the same change is refused with the two choices', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    for (const round of [1, 2, 3]) {
      fix(repo);
      const saved = save(repo, 'deep', round < 3 ? '1' : '0');
      expect(saved.code).toBe(0);
      expect(JSON.parse(saved.stdout).deep_rounds).toEqual({ used: round, cap: 3 });
    }
    fix(repo);
    const fourth = save(repo, 'deep', '0');
    expect(fourth.code).toBe(2);
    expect(fourth.stderr).toContain('3 deep review rounds');
    expect(fourth.stderr).toContain('rethink the design, accept the remaining minor findings');
    expect(fourth.stderr).toContain('--owner-approved');
    // After a round with no blocker or major findings, lighter reviews still record.
    expect(save(repo, 'standard', '0').code).toBe(0);
    // And after that one, the fix diff alone is reviewed.
    fix(repo);
    expect(save(repo, 'deep', '0', 'fix-diff').code).toBe(0);
  });

  test.each(['0', '1'])('at the cap, stop before dispatch with %s findings', (count) => {
    const { repo, tmp } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    writeFileSync(join(repo, '.git', 'info', 'exclude'), '.solo/config.local.toml\n');
    writeFileSync(settingsPath(repo, 'config.local.toml'), 'deep_review_rounds = 1\n');
    fix(repo);
    const saved = save(repo, 'deep', count);
    if (count === '1') expect(JSON.parse(saved.stdout).next).toContain('Stop before');
    const preflight = () => {
      const file = join(tmp, 'checks.json');
      writeFileSync(
        file,
        JSON.stringify({ head: inventory(repo).head, checks: { focused: 'pass' }, risks: [] }),
      );
      return cli(['--repo', repo, 'review-ready', '--level', 'deep', '--checks', file]);
    };
    expect(preflight().stderr).toContain(count === '1' ? 'new commit' : 'saved review');
    fix(repo);
    const ready = preflight();
    expect(ready.stderr).toContain('deep_review_rounds allows (1)');
    expect(ready.stderr).toContain(count + ' blocker or major findings');
    expect(ready.stderr).toContain('file changed');
    expect(ready.stderr).toContain('--round-reason');
    expect(ready.code).toBe(2);
  });

  test('the cap comes from deep_review_rounds, and a bad value is refused', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    writeFileSync(settingsPath(repo, 'config.local.toml'), 'deep_review_rounds = 1\n');
    fix(repo);
    expect(save(repo, 'deep', '0').code).toBe(0);
    fix(repo);
    expect(save(repo, 'deep', '0').stderr).toContain('the most deep_review_rounds allows (1)');
    writeFileSync(settingsPath(repo, 'config.local.toml'), 'deep_review_rounds = 0\n');
    expect(save(repo, 'deep', '0').stderr).toContain('whole number of at least 1');
  });

  test('rounds count only on this change: reviews already on the base branch belong to earlier PRs', () => {
    const { repo } = makeRepo();
    for (let i = 0; i < 3; i++) {
      fix(repo);
      expect(save(repo, 'deep', '0').code).toBe(0);
    }
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    writeFileSync(settingsPath(repo, 'config.local.toml'), 'base_branch = "main"\n');
    expect(JSON.parse(save(repo, 'deep', '0').stdout).deep_rounds.used).toBe(1);
  });

  test("a change's earlier reviews are those saved on its branch, until it lands", () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo, 'config.local.toml'), 'base_branch = "main"\n');
    git(repo, ['checkout', '-q', '-b', 'feature']);
    for (let i = 0; i < 3; i++) {
      fix(repo);
      expect(save(repo, 'deep', '0').code).toBe(0);
    }
    fix(repo);
    expect(save(repo, 'deep', '0').stderr).toContain('3 deep review rounds');
    // Once the change is on the base branch, its reviews don't count for the next change.
    git(repo, ['checkout', '-q', 'main']);
    git(repo, ['merge', '-q', '--ff-only', 'feature']);
    git(repo, ['checkout', '-q', '-b', 'next']);
    fix(repo);
    expect(JSON.parse(save(repo, 'deep', '0').stdout).deep_rounds.used).toBe(1);
  });

  test('a saved record of a head is never replaced by a weaker one without the owner', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    expect(save(repo, 'standard', '0').code).toBe(0);
    fix(repo);
    expect(save(repo, 'deep', '1').code).toBe(0);
    for (const [level, count, scope, why] of [
      ['standard', '1', undefined, 'a lower level'],
      ['deep', '0', undefined, 'fewer findings'],
      ['deep', '1', 'fix-diff', 'a narrower scope'],
    ] as const) {
      const refused = save(repo, level, count, scope);
      expect(refused.code).toBe(2);
      expect(refused.stderr).toContain(why);
      expect(refused.stderr).toContain('the stronger record stays');
    }
    // The same or a stronger record may replace it.
    expect(save(repo, 'deep', '1').code).toBe(0);
    expect(save(repo, 'deep', '2').code).toBe(0);
    const approved = cli([
      ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
      ...['--reviewer', 'independent', '--level', 'standard', '--review-notes', 'Read it'],
      ...['--blocking-findings', '2', '--owner-approved', 'Record the standard review instead'],
    ]);
    expect(approved.code).toBe(0);
    expect(JSON.parse(approved.stdout).owner_approval.overrode).toContain('replacing the deep');
    // The owner's approval never lowers a head's findings: fixed findings need a new commit.
    const lowered = cli([
      ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
      ...['--reviewer', 'independent', '--level', 'deep', '--review-notes', 'Read it'],
      ...['--blocking-findings', '0', '--owner-approved', 'Those are fixed, go ahead'],
    ]);
    expect(lowered.code).toBe(2);
    expect(lowered.stderr).toContain('fixed findings need a new commit');
    // A stronger re-save keeps the approvals given on this head before.
    const stronger = save(repo, 'deep', '2');
    expect(stronger.code).toBe(0);
    expect(JSON.parse(stronger.stdout).review.earlier_approvals).toEqual([
      expect.objectContaining({ words: 'Record the standard review instead' }),
    ]);
  });

  test('after a deep fix-diff review with blocker or major findings, the next review is a deep whole one', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    expect(save(repo, 'deep', '0').code).toBe(0);
    fix(repo);
    expect(save(repo, 'deep', '1', 'fix-diff').code).toBe(0);
    fix(repo);
    expect(save(repo, 'standard', '0').stderr).toContain(
      'must be a deep review of the whole change',
    );
    expect(save(repo, 'deep', '0', 'fix-diff').stderr).toContain(
      'review the full change again at deep',
    );
    expect(save(repo, 'deep', '0').code).toBe(0);
  });

  test('a fix-diff review needs an earlier review that left no blocker or major findings', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    expect(save(repo, 'deep', '0', 'fix-diff').stderr).toContain('no earlier review');
    expect(save(repo, 'deep', '2').code).toBe(0);
    fix(repo);
    expect(save(repo, 'deep', '0', 'fix-diff').stderr).toContain('left 2 blocker or major');
    expect(
      cli([
        ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
        ...['--reviewer', 'user', '--review-notes', 'x', '--blocking-findings', '0'],
      ]).stderr,
    ).toContain('--level is required');
  });

  test('a fix-diff review after a light or standard review with blocker or major findings is recorded', () => {
    for (const level of ['light', 'standard']) {
      const { repo } = makeRepo();
      git(repo, ['checkout', '-q', '-b', 'feature']);
      fix(repo);
      expect(save(repo, level, '2').code).toBe(0);
      fix(repo);
      const saved = save(repo, level, '0', 'fix-diff');
      expect(saved.stderr).toBe('');
      expect(JSON.parse(saved.stdout).review.scope).toBe('fix-diff');
    }
  });

  test('a fix-diff review after a fix-diff review with blocker or major findings is refused', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    expect(save(repo, 'standard', '0').code).toBe(0);
    fix(repo);
    expect(save(repo, 'standard', '1', 'fix-diff').code).toBe(0);
    fix(repo);
    const refused = save(repo, 'standard', '0', 'fix-diff');
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain('review of only a fix diff');
    expect(refused.stderr).toContain('review the full change again at its own level');
  });

  test('a fix-diff review after a deep review with blocker or major findings names the deep rule', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    expect(save(repo, 'deep', '1').code).toBe(0);
    fix(repo);
    const refused = save(repo, 'deep', '0', 'fix-diff');
    expect(refused.stderr).toContain('deep review');
    expect(refused.stderr).toContain('review the full change again at deep');
    expect(refused.stderr).toContain('--owner-approved');
  });

  test('an older record without a level keeps the strict fix-diff rule', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    const old = inventory(repo).head;
    const dir = join(repo, git(repo, ['rev-parse', '--git-common-dir']), 'solo-reviews');
    mkdirSync(dir, { recursive: true });
    const record = { head: old, reviewer: 'user', blocking_findings: 1, notes: 'x' };
    writeFileSync(join(dir, `${old}.json`), JSON.stringify({ ...record, branch: 'feature' }));
    fix(repo);
    const refused = save(repo, 'standard', '0', 'fix-diff');
    expect(refused.stderr).toContain('states no level');
    expect(refused.stderr).toContain('--scope whole');
  });

  test("--owner-approved lets one refused record through and stores the owner's words", () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    const approved = (level: string, count: string, words: string, scope?: string) =>
      cli([
        ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
        ...['--reviewer', 'independent', '--level', level, '--review-notes', 'Read the change'],
        ...['--blocking-findings', count, '--owner-approved', words],
        ...(!scope && count === '0'
          ? ['--round-reason', 'Fixes changed the guard shared by all callers']
          : []),
        ...(scope ? ['--scope', scope] : []),
      ]);
    fix(repo);
    // Nothing to override: the flag is refused rather than stored on an ordinary record.
    expect(approved('deep', '1', 'go ahead').stderr).toContain('nothing here needs');
    // No earlier review: the owner can't approve a fix diff against nothing.
    expect(approved('deep', '0', 'go ahead', 'fix-diff').stderr).toContain('no earlier review');
    for (let round = 1; round <= 3; round++) {
      expect(save(repo, 'deep', '1').code).toBe(0);
      fix(repo);
    }
    // A fix diff after a deep review with a major, approved by the owner.
    expect(approved('deep', '0', '   ', 'fix-diff').stderr).toContain("the owner's words");
    const fixDiff = approved('deep', '1', 'Deep review of only the fixes', 'fix-diff');
    expect(fixDiff.code).toBe(0);
    const out = JSON.parse(fixDiff.stdout);
    expect(out.review.owner_approval.words).toBe('Deep review of only the fixes');
    expect(out.review.owner_approval.at).toEqual(expect.any(String));
    expect(out.owner_approval.overrode).toContain('fix diff');
    // The approval never lowers the record: it still carries its unresolved finding.
    expect(out.review.blocking_findings).toBe(1);
    // One more full deep round past the cap, approved; each extra round needs its own approval.
    fix(repo);
    expect(save(repo, 'deep', '0').stderr).toContain('3 deep review rounds');
    const fourth = approved('deep', '0', 'One more full round');
    expect(fourth.code).toBe(0);
    expect(JSON.parse(fourth.stdout).review.owner_approval.round_reason).toContain('guard shared');
    expect(JSON.parse(fourth.stdout).deep_rounds).toEqual({ used: 4, cap: 3 });
    expect(JSON.parse(fourth.stdout).owner_approval.overrode).toContain('past deep_review_rounds');
    fix(repo);
    expect(save(repo, 'deep', '0').stderr).toContain('4 deep review rounds');
    // A new decision may get the same reply: each round still needs its own approval.
    expect(
      JSON.parse(approved('deep', '0', ' one more FULL round! ').stdout).deep_rounds.used,
    ).toBe(5);
  }, 60_000);

  test('after a deep review with blocker or major findings, the next whole review stays deep', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    expect(save(repo, 'deep', '1').code).toBe(0);
    fix(repo);
    // Relabelling the next whole review as standard would open the fix-diff path.
    for (const level of ['standard', 'light']) {
      const refused = save(repo, level, '0');
      expect(refused.code).toBe(2);
      expect(refused.stderr).toContain('must be a deep review of the whole change');
    }
    const approved = cli([
      ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
      ...['--reviewer', 'independent', '--level', 'standard', '--review-notes', 'Read it'],
      ...['--blocking-findings', '0', '--owner-approved', 'A standard review is fine now'],
    ]);
    expect(approved.code).toBe(0);
    expect(JSON.parse(approved.stdout).owner_approval.overrode).toContain('standard review');
    // A deep review that left only minors doesn't hold the next one at deep.
    fix(repo);
    expect(save(repo, 'deep', '0').code).toBe(0);
    fix(repo);
    expect(save(repo, 'standard', '0').code).toBe(0);
  });

  const stacked = (squashed: boolean, deleted = false) => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo, 'config.local.toml'), 'base_branch = "main"\n');
    git(repo, ['checkout', '-q', '-b', 'p1']);
    for (let i = 0; i < 3; i++) {
      fix(repo);
      expect(save(repo, 'deep', '0').code).toBe(0);
    }
    git(repo, ['checkout', '-q', '-b', 'p2']);
    fix(repo);
    if (squashed) {
      git(repo, ['checkout', '-q', 'main']);
      commit(repo, 'other.txt', 'other\n', 'other work');
      git(repo, ['merge', '-q', '--squash', 'p1']);
      git(repo, ['commit', '-q', '-m', 'p1, squashed']);
      git(repo, ['checkout', '-q', 'p2']);
      git(repo, ['merge', '-q', '--no-edit', 'main']);
      if (deleted) git(repo, ['branch', '-q', '-D', 'p1']);
    }
    return JSON.parse(save(repo, 'deep', '0').stdout).deep_rounds.used;
  };

  test("a PR stacked on another doesn't inherit the lower PR's deep rounds", () => {
    expect(stacked(false)).toBe(1);
  });

  test('a stacked PR keeps its own rounds after the PR below is squash-merged and main merged in', () => {
    expect(stacked(true)).toBe(1);
  });

  test('a stacked PR keeps its own rounds after the PR below is squash-merged and deleted', () => {
    expect(stacked(true, true)).toBe(1);
  });

  test("a deep review with majors on the PR below doesn't hold the stacked PR at deep", () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'p1']);
    fix(repo);
    expect(save(repo, 'deep', '2').code).toBe(0);
    git(repo, ['checkout', '-q', '-b', 'p2']);
    fix(repo);
    expect(save(repo, 'standard', '0').code).toBe(0);
  });

  test('a branch name reused after a squash merge starts a new change', () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo, 'config.local.toml'), 'base_branch = "main"\n');
    git(repo, ['checkout', '-q', '-b', 'feature']);
    for (let i = 0; i < 3; i++) {
      fix(repo);
      expect(save(repo, 'deep', '0').code).toBe(0);
    }
    // Other work lands first, so the squash commit's tree matches no reviewed commit.
    git(repo, ['checkout', '-q', 'main']);
    commit(repo, 'other.txt', 'other\n', 'other work');
    git(repo, ['merge', '-q', '--squash', 'feature']);
    git(repo, ['commit', '-q', '-m', 'feature, squashed']);
    git(repo, ['branch', '-q', '-D', 'feature']);
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    expect(JSON.parse(save(repo, 'deep', '0').stdout).deep_rounds.used).toBe(1);
  });

  test('without a remote or base_branch, local main is the merge target', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    for (let i = 0; i < 3; i++) {
      fix(repo);
      expect(save(repo, 'deep', '0').code).toBe(0);
    }
    git(repo, ['checkout', '-q', 'main']);
    git(repo, ['merge', '-q', '--no-ff', '--no-edit', 'feature']);
    git(repo, ['checkout', '-q', '-b', 'next']);
    fix(repo);
    expect(JSON.parse(save(repo, 'deep', '0').stdout).deep_rounds.used).toBe(1);
  });

  test('with no merge target, earlier reviews are not counted and the result says so', () => {
    const { repo } = makeRepo();
    git(repo, ['branch', '-q', '-m', 'main', 'trunk']);
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    const first = save(repo, 'deep', '1');
    expect(JSON.parse(first.stdout).note).toContain('no merge target found');
    fix(repo);
    const refused = save(repo, 'deep', '0', 'fix-diff');
    expect(refused.stderr).toContain('no earlier review of this change is saved');
    expect(refused.stderr).toContain('set base_branch');
  });

  test('the newest review is judged by ancestry, so re-saving an older head opens nothing', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    const first = inventory(repo).head;
    expect(save(repo, 'light', '0').code).toBe(0);
    fix(repo);
    expect(save(repo, 'light', '1', 'fix-diff').code).toBe(0);
    fix(repo);
    expect(save(repo, 'light', '0', 'fix-diff').stderr).toContain('review of only a fix diff');
    const resaved = cli([
      ...['--repo', repo, 'review', '--reviewed-head', first, '--reviewer', 'independent'],
      ...['--level', 'standard', '--review-notes', 'Read it again', '--blocking-findings', '0'],
    ]);
    expect(resaved.code).toBe(0);
    expect(save(repo, 'light', '0', 'fix-diff').stderr).toContain('review of only a fix diff');
  });

  test('landed work is judged by the remote-tracking base, not a moved local branch', () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo, 'config.local.toml'), 'base_branch = "main"\n');
    git(repo, ['update-ref', 'refs/remotes/origin/main', 'main']);
    git(repo, ['checkout', '-q', '-b', 'feature']);
    for (let i = 0; i < 3; i++) {
      fix(repo);
      expect(save(repo, 'deep', '0').code).toBe(0);
    }
    fix(repo);
    git(repo, ['branch', '-f', 'main', 'feature']);
    expect(save(repo, 'deep', '0').stderr).toContain('3 deep review rounds');
  });

  test("a squash-merged lower branch's reviews stop counting for the branch above it", () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo, 'config.local.toml'), 'base_branch = "main"\n');
    git(repo, ['checkout', '-q', '-b', 'lower']);
    for (let i = 0; i < 2; i++) {
      fix(repo);
      expect(save(repo, 'deep', '0').code).toBe(0);
    }
    git(repo, ['checkout', '-q', '-b', 'upper']);
    fix(repo);
    git(repo, ['checkout', '-q', 'main']);
    git(repo, ['merge', '-q', '--squash', 'lower']);
    git(repo, ['commit', '-q', '-m', 'lower, squashed']);
    git(repo, ['checkout', '-q', 'upper']);
    git(repo, ['merge', '-q', '--no-edit', 'main']);
    expect(JSON.parse(save(repo, 'deep', '0').stdout).deep_rounds.used).toBe(1);
  });

  test('a side branch merged in with its own lighter review leaves the deep rule in force', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    expect(save(repo, 'deep', '1').code).toBe(0);
    fix(repo);
    git(repo, ['checkout', '-q', '-b', 'side', 'main']);
    // Enough side commits that its review sits nearest the merge.
    for (let i = 0; i < 3; i++) fix(repo);
    // Three source files call for a standard review, still short of the deep rule.
    expect(save(repo, 'standard', '0').code).toBe(0);
    git(repo, ['checkout', '-q', 'feature']);
    git(repo, ['merge', '-q', '--no-edit', 'side']);
    expect(save(repo, 'light', '0').stderr).toContain('must be a deep review of the whole change');
  });

  test('after a fix-diff review with blocker or major findings, the whole change is reviewed at its own level', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    fix(repo);
    expect(save(repo, 'standard', '0').code).toBe(0);
    fix(repo);
    expect(save(repo, 'standard', '1', 'fix-diff').code).toBe(0);
    fix(repo);
    expect(save(repo, 'light', '0').stderr).toContain('at its own level (--level standard)');
    expect(save(repo, 'standard', '0').code).toBe(0);
  });

  test('the same words for the same decision on another head are a copy', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    const resave = (words: string) =>
      cli([
        ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
        ...['--reviewer', 'independent', '--level', 'standard', '--review-notes', 'Read it'],
        ...['--blocking-findings', '1', '--owner-approved', words],
      ]);
    fix(repo);
    expect(save(repo, 'deep', '1').code).toBe(0);
    expect(resave('Keep the standard one').code).toBe(0);
    fix(repo);
    expect(save(repo, 'deep', '1').code).toBe(0);
    expect(resave('keep the STANDARD one.').stderr).toContain('the same decision on another head');
    // Replies with no letters compare as typed.
    expect(resave('👍').code).toBe(0);
    fix(repo);
    expect(save(repo, 'deep', '1').code).toBe(0);
    expect(resave('👌').code).toBe(0);
  });

  test('review says it saved, refuses placeholder notes and names what comes next', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    commit(repo, 'change.ts', 'change\n', 'the change');
    const save = (level: string, count: string, notes: string, scope = 'whole') =>
      cli([
        ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
        ...['--reviewer', 'independent', '--level', level, '--scope', scope],
        ...['--review-notes', notes, '--blocking-findings', count],
      ]);
    for (const notes of ['x', 'ok', 'lgtm', '...', 'x y', 'ok ok'])
      expect(save('standard', '0', notes).stderr).toContain('not a placeholder');
    const whole = save('standard', '1', 'Read the diff and tests');
    expect(whole.code).toBe(0);
    const first = JSON.parse(whole.stdout);
    expect(first.status).toBe('saved');
    expect(first.next).toContain('--scope fix-diff is enough');
    expect(first.covers.commits).toEqual([expect.stringContaining('the change')]);
    expect(first.covers.check).toContain('only for the commits its reviewer read');
    commit(repo, 'fix.ts', 'fixed\n', 'fix the major');
    const fixDiff = JSON.parse(save('standard', '1', 'Read the fix diff', 'fix-diff').stdout);
    expect(fixDiff.next).toContain('the whole change needs review again');
    expect(fixDiff.next).toContain('--level standard --scope whole');
    expect(fixDiff.covers.commits).toEqual([expect.stringContaining('fix the major')]);
    commit(repo, 'fix2.ts', 'fixed\n', 'fix it again');
    const clean = JSON.parse(save('standard', '0', 'Read the whole change again').stdout);
    expect(clean.next).toContain('solo checks <pr>');
    expect(clean.covers.since).toContain('the review of');
    // A full note in a script without spaces is no placeholder.
    commit(repo, 'fix3.ts', 'fixed\n', 'one more');
    expect(save('standard', '0', '問題なし').code).toBe(0);
  });

  test("after a deep review's findings, next asks for a deep whole review whatever came between", () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    commit(repo, 'change.ts', 'change\n', 'the change');
    const save = (level: string, count: string, extra: string[] = []) =>
      cli([
        ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
        ...['--reviewer', 'independent', '--level', level, '--review-notes', 'Read the diff'],
        ...['--blocking-findings', count, ...extra],
      ]);
    expect(save('deep', '1').code).toBe(0);
    commit(repo, 'fix.ts', 'fixed\n', 'fix');
    const lighter = save('standard', '1', ['--owner-approved', 'A standard one is fine']);
    expect(lighter.code).toBe(0);
    expect(JSON.parse(lighter.stdout).next).toContain('--level deep --scope whole');
  });

  test('with no merge target, an independent review lists no commits', () => {
    const { repo } = makeRepo();
    git(repo, ['branch', '-m', 'trunk']);
    const saved = cli([
      ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
      ...['--reviewer', 'independent', '--level', 'standard', '--review-notes', 'Read the diff'],
      ...['--blocking-findings', '0'],
    ]);
    const out = JSON.parse(saved.stdout);
    expect(out.covers.commits).toBeUndefined();
    expect(out.covers.check).toBeDefined();
  });
});

// Records showed same-agent reviews passing the gate on changes the rules rate standard or deep.
describe('the level and reviewer a diff calls for', () => {
  const save = (repo: string, reviewer: string, level: string, extra: string[] = []) =>
    cli([
      ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
      ...['--reviewer', reviewer, '--level', level, '--review-notes', 'Read the change'],
      ...['--blocking-findings', '0', ...extra],
    ]);
  const code = (repo: string, count: number) => {
    for (let i = 0; i < count; i++) commit(repo, `part${i}.ts`, `${i}\n`, `part ${i}`);
  };

  test('a same-agent review of a change that calls for standard is refused', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    code(repo, 3);
    const refused = save(repo, 'same-agent', 'standard');
    expect(refused.code).not.toBe(0);
    expect(refused.stderr).toContain('needs an independent reviewer');
    // Calling it light doesn't get past it either.
    const light = save(repo, 'same-agent', 'light');
    expect(light.stderr).toContain('calls for a standard review');
    expect(light.stderr).toContain('needs an independent reviewer');
    expect(save(repo, 'independent', 'standard').code).toBe(0);
  });

  test('a deep review says its deep areas were covered at deep, and user-facing lists the areas', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    code(repo, 3);
    mkdirSync(join(repo, '.husky'), { recursive: true });
    commit(repo, '.husky/pre-push', 'bun run check\n', 'hook');
    commit(repo, 'notes.md', 'Some words.\n', 'notes');
    const facing = cli(['--repo', repo, 'user-facing', '--base', 'main', '--head', 'HEAD']);
    const { review } = JSON.parse(facing.stdout);
    expect(review.level).toBe('deep');
    expect(review.areas.map((a: { level: string }) => a.level)).toEqual([
      'deep',
      'standard',
      'light',
    ]);
    expect(review.areas[0].files).toEqual([
      { path: '.husky/pre-push', reason: 'delivery and its guards' },
    ]);
    const vague = save(repo, 'independent', 'deep');
    expect(vague.code).not.toBe(0);
    expect(vague.stderr).toContain('every deep area was covered at deep');
    expect(vague.stderr).toContain('.husky/pre-push (delivery and its guards)');
    const named = cli([
      ...['--repo', repo, 'review', '--reviewed-head', inventory(repo).head],
      ...['--reviewer', 'independent', '--level', 'deep', '--blocking-findings', '0'],
      ...[
        '--review-notes',
        '.husky/pre-push covered at deep; the parts at standard; notes.md light',
      ],
    ]);
    expect(named.code).toBe(0);
  }, 30_000);

  test("merge relies on a deep record as saved, without asking its notes for 'at deep' again", () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    mkdirSync(join(repo, '.husky'), { recursive: true });
    commit(repo, '.husky/pre-push', 'bun run check\n', 'hook');
    const head = inventory(repo).head;
    const saved = cli([
      ...['--repo', repo, 'review', '--reviewed-head', head, '--reviewer', 'independent'],
      ...['--level', 'deep', '--blocking-findings', '0', '--review-notes', 'Hook read at deep'],
    ]);
    expect(saved.code).toBe(0);
    // A record saved before the rule, whose notes don't say it.
    const path = JSON.parse(saved.stdout).path as string;
    const record = JSON.parse(readFileSync(path, 'utf8'));
    writeFileSync(path, JSON.stringify({ ...record, notes: 'Read the hook and its callers' }));
    fakeGh(provider(head));
    const flags = ['--authorized', '--publication-effect', 'none', '--host-scope', 'allowed'];
    const merged = cli(['--repo', repo, 'merge', '1', '--reviewed-head', head, ...flags]);
    expect(merged.stderr).not.toContain('at deep');
    expect(JSON.parse(merged.stdout).state).toBe('MERGED');
  }, 30_000);

  test('an independent review below the level the change calls for is refused', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    code(repo, 3);
    expect(save(repo, 'independent', 'light').stderr).toContain('review it at --level standard');
  });

  test('a same-agent light review of a prose-only change is saved', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    commit(repo, 'notes.md', 'Some words.\n', 'notes');
    expect(save(repo, 'same-agent', 'light').code).toBe(0);
  });

  test('a fix diff is judged on its own lines, not the whole change', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    code(repo, 3);
    expect(save(repo, 'independent', 'standard').code).toBe(0);
    commit(repo, 'part0.ts', '0 fixed\n', 'fix');
    expect(save(repo, 'same-agent', 'light', ['--scope', 'fix-diff']).code).toBe(0);
  });

  test('review = "light" lets a same-agent pass cover a change below deep', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    mkdirSync(join(repo, '.solo'), { recursive: true });
    writeFileSync(join(repo, '.solo', 'config.toml'), 'review = "light"\n');
    code(repo, 3);
    expect(save(repo, 'same-agent', 'light').code).toBe(0);
  });

  test("the owner's approval lets the review through and is kept on the record", () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    code(repo, 3);
    const saved = save(repo, 'same-agent', 'standard', ['--owner-approved', 'Skip the reviewer']);
    expect(saved.code).toBe(0);
    expect(JSON.parse(saved.stdout).owner_approval.overrode).toContain('same-agent review');
  });

  test("a fix diff after merging the base in is held to the change, not the base's own files", () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    commit(repo, 'notes.md', 'Some words.\n', 'notes');
    expect(save(repo, 'same-agent', 'light').code).toBe(0);
    git(repo, ['checkout', '-q', 'main']);
    code(repo, 4);
    git(repo, ['checkout', '-q', 'feature']);
    git(repo, ['merge', '-q', '--no-edit', 'main']);
    commit(repo, 'notes.md', 'Some more words.\n', 'fix');
    expect(save(repo, 'same-agent', 'light', ['--scope', 'fix-diff']).code).toBe(0);
  });

  test("after an independent review, merging the base in doesn't count the base's files in the fix diff", () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    code(repo, 3);
    expect(save(repo, 'independent', 'standard').code).toBe(0);
    git(repo, ['checkout', '-q', 'main']);
    commit(repo, 'main1.ts', '1\n', 'main 1');
    commit(repo, 'main2.ts', '2\n', 'main 2');
    git(repo, ['checkout', '-q', 'feature']);
    git(repo, ['merge', '-q', '--no-edit', 'main']);
    expect(save(repo, 'same-agent', 'light', ['--scope', 'fix-diff']).code).toBe(0);
    commit(repo, 'part0.ts', '0 fixed\n', 'fix');
    expect(save(repo, 'same-agent', 'light', ['--scope', 'fix-diff']).code).toBe(0);
    // The agent's own second file still counts.
    commit(repo, 'part1.ts', '1 fixed\n', 'another fix');
    commit(repo, 'extra.ts', 'x\n', 'extra');
    expect(save(repo, 'same-agent', 'light', ['--scope', 'fix-diff']).stderr).toContain(
      'needs an independent reviewer',
    );
  });

  test('a conflicted merge of the base counts only its resolution, with no Git identity set', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    commit(repo, 'shared.ts', 'feature\n', 'shared on feature');
    code(repo, 2);
    expect(save(repo, 'independent', 'standard').code).toBe(0);
    git(repo, ['checkout', '-q', 'main']);
    commit(repo, 'shared.ts', 'main\n', 'shared on main');
    commit(repo, 'main1.ts', '1\n', 'main 1');
    commit(repo, 'main2.ts', '2\n', 'main 2');
    git(repo, ['checkout', '-q', 'feature']);
    gitRun(repo, ['merge', '-q', '--no-edit', 'main']);
    writeFileSync(join(repo, 'shared.ts'), 'feature and main\n');
    git(repo, ['add', 'shared.ts']);
    git(repo, ['commit', '-q', '--no-edit']);
    git(repo, ['config', 'user.useConfigOnly', 'true']);
    git(repo, ['config', '--unset', 'user.name']);
    git(repo, ['config', '--unset', 'user.email']);
    expect(save(repo, 'same-agent', 'light', ['--scope', 'fix-diff']).code).toBe(0);
  });

  test('same-agent fix-diff passes add up until the change calls for an independent reviewer', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    commit(repo, 'a.ts', '1\n', 'a');
    expect(save(repo, 'same-agent', 'light').code).toBe(0);
    // b.ts and c.ts alone would be a light fix diff; with a.ts, which no independent reviewer read,
    // it isn't.
    commit(repo, 'b.ts', '1\n', 'b');
    commit(repo, 'c.ts', '1\n', 'c');
    const chained = save(repo, 'same-agent', 'light', ['--scope', 'fix-diff']);
    expect(chained.stderr).toContain('needs an independent reviewer');
    expect(save(repo, 'independent', 'standard', ['--scope', 'fix-diff']).code).toBe(0);
  });

  test("a shallow clone that can't show the diff is refused until the history is fetched", () => {
    const { repo, tmp } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    code(repo, 3);
    const shallow = join(tmp, 'shallow');
    git(tmp, ['clone', '-q', '--depth', '1', '--branch', 'feature', `file://${repo}`, shallow]);
    git(shallow, ['fetch', '-q', '--depth', '1', 'origin', 'main:refs/remotes/origin/main']);
    const refused = save(shallow, 'same-agent', 'light');
    expect(refused.code).not.toBe(0);
    expect(refused.stderr).toContain('git fetch --unshallow');
  });

  test('automerge refuses a saved same-agent record of a standard change', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    code(repo, 3);
    const head = inventory(repo).head;
    const saved = save(repo, 'same-agent', 'standard', ['--owner-approved', 'Skip the reviewer']);
    expect(saved.code).toBe(0);
    // Drop the approval, as a record from an older helper would lack it.
    const file = JSON.parse(saved.stdout).path as string;
    const record = JSON.parse(readFileSync(file, 'utf8'));
    delete record.owner_approval;
    writeFileSync(file, JSON.stringify(record));
    fakeGh(provider(head));
    const handed = cli([
      ...['--repo', repo, 'automerge', '1', '--no-wait'],
      ...['--authorized', '--publication-effect', 'none', '--host-scope', 'allowed'],
    ]);
    expect(handed.stdout + handed.stderr).toContain('needs an independent reviewer');
  });

  test('merge refuses a saved same-agent record of a standard change, even one an older helper saved', () => {
    const { repo } = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    code(repo, 3);
    const head = inventory(repo).head;
    const dir = join(resolve(repo, git(repo, ['rev-parse', '--git-common-dir'])), 'solo-reviews');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, `${head}.json`),
      JSON.stringify({
        head,
        reviewer: 'same-agent',
        level: 'standard',
        scope: 'whole',
        blocking_findings: 0,
        notes: 'Read the change',
        branch: 'feature',
      }),
    );
    fakeGh(provider(head));
    const merged = cli([
      ...['--repo', repo, 'merge', '1', '--reviewed-head', head],
      ...['--authorized', '--publication-effect', 'none', '--host-scope', 'allowed'],
    ]);
    expect(merged.stderr).toContain('needs an independent reviewer');
  });
});
