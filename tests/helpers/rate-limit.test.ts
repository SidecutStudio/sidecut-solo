// How the helper copes with GitHub's rate limits: the wait it reads from the headers, the
// escalating default, and the waits that keep waiting through a limit instead of exiting. The
// guidance it follows: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
import { describe, expect, test } from 'vitest';
import {
  collectChecks,
  headerWaitS,
  RateLimitError,
  rateLimitWaitS,
  splitHeaders,
} from '../../src/helper/delivery/delivery.ts';
import { automerge, waitMerge } from '../../src/helper/delivery/handoff.ts';
import { fakeGh, makeRepo, type Rule } from './fixture.ts';
import { NO_STATUSES, PR, PROTECTION, restPr, runs } from './gh-replies.ts';

const HEAD = 'a'.repeat(40);
const LIMITED = 'gh: API rate limit exceeded for user ID 1. (HTTP 403)';
const SECONDARY =
  'gh: You have exceeded a secondary rate limit. Please wait a few minutes before you try again. (HTTP 403)';
const limited = (headers = '', stderr = LIMITED) => ({
  code: 1,
  stderr,
  stdout: `HTTP/2.0 403 Forbidden\r\n${headers}Content-Type: application/json\r\n\r\n{"message":"rate limit"}`,
});

/** A PR GitHub has set to auto-merge, as the REST read shows it. */
const handedOff = (merged = false) => ({
  ...restPr(HEAD, merged),
  auto_merge: merged ? null : { merge_method: 'squash' },
});

/** The answers around the PR read: its required check, passing, and no statuses. */
const around: Rule[] = [
  { args: ['api', '--paginate', '--slurp'], replies: [{ stdout: runs(['tests', 'success']) }] },
  { args: ['api', PROTECTION], replies: [{ stdout: { contexts: ['tests'] } }] },
  NO_STATUSES,
];

/** A wait's sleeps and spoken lines, with no real time passing. */
function io() {
  const slept: number[] = [];
  const said: string[] = [];
  return {
    slept,
    said,
    sleep: async (ms: number) => {
      slept.push(ms);
    },
    say: (line: string) => {
      said.push(line);
    },
  };
}

describe('what GitHub says to wait', () => {
  test('headers split from the body of a gh api --include answer', () => {
    const { headers, body } = splitHeaders(
      'HTTP/2.0 403 Forbidden\r\nRetry-After: 17\r\nX-Ratelimit-Remaining: 0\r\n\r\n{"a":1}',
    );
    expect(headers.get('retry-after')).toBe('17');
    expect(headers.get('x-ratelimit-remaining')).toBe('0');
    expect(body).toBe('{"a":1}');
    // An answer with no headers is all body.
    expect(splitHeaders('{"a":1}')).toEqual({ headers: new Map(), body: '{"a":1}' });
  });

  test('retry-after comes first, then the reset time of an empty quota', () => {
    const at = Date.parse('2026-01-01T00:00:00Z');
    expect(headerWaitS(new Map([['retry-after', '17']]), at)).toBe(17);
    expect(headerWaitS(new Map([['retry-after', '0']]), at)).toBe(1);
    expect(
      headerWaitS(
        new Map([
          ['retry-after', '17'],
          ['x-ratelimit-remaining', '0'],
          ['x-ratelimit-reset', String(at / 1000 + 500)],
        ]),
        at,
      ),
    ).toBe(17);
    const empty = new Map([
      ['x-ratelimit-remaining', '0'],
      ['x-ratelimit-reset', String(at / 1000 + 90)],
    ]);
    expect(headerWaitS(empty, at)).toBe(91);
    // A quota with calls left says nothing about how long to wait.
    expect(headerWaitS(new Map([['x-ratelimit-remaining', '12']]), at)).toBeUndefined();
    expect(headerWaitS(new Map(), at)).toBeUndefined();
  });

  test('with no header the wait is a minute, doubling to four, and never less than the header', () => {
    const plain = new RateLimitError('rate limit');
    expect([1, 2, 3, 4, 9].map((repeats) => rateLimitWaitS(plain, repeats))).toEqual([
      60, 120, 240, 240, 240,
    ]);
    const told = new RateLimitError('rate limit', 17);
    expect([1, 2, 3].map((repeats) => rateLimitWaitS(told, repeats))).toEqual([17, 120, 240]);
    expect(rateLimitWaitS(new RateLimitError('rate limit', 900), 2)).toBe(900);
  });
});

describe('a rate-limited read', () => {
  test('is a typed error carrying the wait GitHub asked for', () => {
    const { repo } = makeRepo();
    fakeGh([{ args: ['api', PR], replies: [limited('Retry-After: 42\r\n')] }]);
    try {
      collectChecks(repo, '1', ['tests']);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(RateLimitError);
      expect((error as RateLimitError).headerWaitS).toBe(42);
      expect((error as Error).message).toContain('GitHub is limiting requests');
    }
  });

  test('the secondary limit, with no header at all, is the same error', () => {
    const { repo } = makeRepo();
    fakeGh([{ args: ['api', PR], replies: [{ code: 1, stderr: SECONDARY }] }]);
    expect(() => collectChecks(repo, '1', ['tests'])).toThrow(RateLimitError);
  });

  test('a wait polls the PR once, and reads the required checks only once', () => {
    const { repo } = makeRepo();
    const calls = fakeGh([{ args: ['api', PR], replies: [{ stdout: handedOff() }] }, ...around]);
    const reads = { single: true };
    collectChecks(repo, '1', [], undefined, reads);
    collectChecks(repo, '1', [], undefined, reads);
    const names = calls().map((call) => call.join(' '));
    expect(names.filter((call) => call.includes(PROTECTION))).toHaveLength(1);
    expect(names.filter((call) => call.startsWith(`api ${PR}`))).toHaveLength(2);
  });
});

describe('wait-merge through a rate limit', () => {
  test('waits as long as it is told, then again twice as long, and finishes', async () => {
    const { repo } = makeRepo();
    fakeGh([
      {
        args: ['api', PR],
        replies: [
          limited('Retry-After: 17\r\n'),
          limited('', SECONDARY),
          { stdout: handedOff() },
          { stdout: handedOff(true) },
        ],
      },
      ...around,
    ]);
    const quiet = io();
    const result = await waitMerge(repo, '1', [], 3600, 30, quiet);
    expect(result.status).toBe('merged');
    // 17s from the header; 120s on the repeat, and the gap between polls doubled with each limit.
    expect(quiet.said).toEqual([
      'GitHub is limiting requests; waiting 17s',
      'GitHub is limiting requests; waiting 120s',
    ]);
    expect(quiet.slept).toEqual([17_000, 120_000, 120_000]);
  });

  test('two limits then success, with no header, waits 60 and 120 seconds', async () => {
    const { repo } = makeRepo();
    fakeGh([
      {
        args: ['api', PR],
        replies: [
          { code: 1, stderr: LIMITED },
          { code: 1, stderr: SECONDARY },
          { stdout: handedOff(true) },
        ],
      },
      ...around,
    ]);
    const quiet = io();
    const result = await waitMerge(repo, '1', [], 3600, 30, quiet);
    expect(result.status).toBe('merged');
    expect(quiet.slept).toEqual([60_000, 120_000]);
  });

  test('ends as a timeout, not a crash, when the limit outlasts the wait', async () => {
    const { repo } = makeRepo();
    fakeGh([{ args: ['api', PR], replies: [{ code: 1, stderr: LIMITED }] }, ...around]);
    const quiet = io();
    const result = await waitMerge(repo, '1', [], 100, 30, quiet);
    expect(result.status).toBe('timeout');
    expect(result.next).toContain('GitHub is limiting requests');
    expect(result.next).toContain('run solo wait-merge again');
    // The first minute fit in the wait; the next two minutes did not.
    expect(quiet.slept).toEqual([60_000]);
  });
});

describe('automerge through a rate limit', () => {
  const options = (extra = {}) => ({
    method: 'squash',
    problems: [],
    require: [],
    wait: true,
    timeoutS: 3600,
    intervalS: 30,
    runsDueS: 180,
    ...extra,
  });

  test('waits out a limit while reading the checks, then carries on to its own answer', async () => {
    const { repo } = makeRepo();
    fakeGh([
      { args: ['api', PR], replies: [{ code: 1, stderr: SECONDARY }, { stdout: restPr(HEAD) }] },
      ...around,
    ]);
    const quiet = io();
    // No review is saved for the head, so it refuses: the point is that it got that far.
    await expect(automerge(repo, '1', options({ io: quiet }))).rejects.toThrow(
      'no review is saved',
    );
    expect(quiet.said).toEqual(['GitHub is limiting requests; waiting 60s']);
    expect(quiet.slept).toEqual([60_000]);
  });

  test('reports the limit when it will not wait, or when the wait would not fit', async () => {
    const { repo } = makeRepo();
    fakeGh([{ args: ['api', PR], replies: [{ code: 1, stderr: LIMITED }] }, ...around]);
    await expect(automerge(repo, '1', options({ wait: false }))).rejects.toThrow(RateLimitError);
    const quiet = io();
    await expect(automerge(repo, '1', options({ timeoutS: 100, io: quiet }))).rejects.toThrow(
      RateLimitError,
    );
    expect(quiet.slept).toEqual([60_000]);
  });
});
