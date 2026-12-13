import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { run } from '../../src/helper/task/execution.ts';
import { atomicJson, Store } from '../../src/helper/task/state.ts';
import { makeRepo } from './fixture.ts';

describe('run', () => {
  for (const status of ['started', 'uncertain']) {
    test(`a ${status} merge intent blocks execution before resume`, async () => {
      const { repo } = makeRepo();
      const store = new Store(repo, 'merge-intent');
      const data = store.start('Reconcile interrupted merge', []);
      data.merge_intent = { status } as never;
      atomicJson(store.path, data);
      await expect(run(store, 'blocked', ['touch', 'unexpected'])).rejects.toThrow('Reconcile');
      expect(existsSync(join(repo, 'unexpected'))).toBe(false);
    });
  }

  for (const parentWait of [0, 30]) {
    // Windows keeps no link from a child to a parent that already exited, so once the shell is
    // gone there is no tree left to stop: a descendant it started in the background runs on.
    test.skipIf(process.platform === 'win32' && parentWait === 0)(
      `a timeout stops descendants before recording effects (parent waits ${parentWait}s)`,
      async () => {
        const { repo } = makeRepo();
        const store = new Store(repo, 'timeout-tree');
        store.start('Stop command descendants on timeout', []);
        const script = `(touch child-started; sleep 2; touch late-write) & sleep ${parentWait}`;
        const action = await run(store, 'timeout', ['sh', '-c', script], 1);
        expect(action.status).toBe('uncertain');
        expect((action as { error?: string }).error).toBe('TimeoutExpired');
        expect(store.load().end_state).toBe('needs_reconciliation');
        expect(existsSync(join(repo, 'child-started'))).toBe(true);
        await sleep(1500);
        expect(existsSync(join(repo, 'late-write'))).toBe(false);
      },
    );
  }

  test('large output is bounded without deadlocking', async () => {
    const { repo } = makeRepo();
    const store = new Store(repo, 'large-output');
    store.start('Keep only bounded command output', []);
    const code =
      "process.stdout.write('a'.repeat(3000000) + 'VISIBLE_OUT'); process.stderr.write('b'.repeat(3000000) + 'VISIBLE_ERR')";
    const action = (await run(store, 'large', [process.execPath, '-e', code], 15)) as {
      status: string;
      stdout: string;
      stderr: string;
    };
    expect(action.status).toBe('passed');
    expect(action.stdout.endsWith('VISIBLE_OUT')).toBe(true);
    expect(action.stderr.endsWith('VISIBLE_ERR')).toBe(true);
    expect(action.stdout.length).toBeLessThanOrEqual(20000);
    expect(action.stderr.length).toBeLessThanOrEqual(20000);
  });

  test('npm, a .cmd file on Windows, runs like any other command', async () => {
    const { repo } = makeRepo();
    const store = new Store(repo, 'npm');
    store.start('Run npm', []);
    const action = await run(store, 'npm', ['npm', '--version'], 60);
    expect(action.status, action.stderr).toBe('passed');
    expect(String(action.stdout).trim()).toMatch(/^\d+\.\d+\.\d+/);
  });

  test.runIf(process.platform === 'win32')(
    'a .cmd command gets each argument whole, spaces and quotes included',
    async () => {
      const { repo, tmp } = makeRepo();
      writeFileSync(
        join(repo, 'args.js'),
        'process.stdout.write(JSON.stringify(process.argv.slice(2)))',
      );
      writeFileSync(join(repo, 'args.cmd'), `@"${process.execPath}" "%~dp0args.js" %*\r\n`);
      const store = new Store(repo, 'cmd-args');
      store.start('Pass arguments through cmd.exe', []);
      const words = ['plain', 'two words', 'say "hi"', 'a&b|c', 'C:\\my dir\\', 'a\\"b', ''];
      // A path is found from the repo the command runs in, not the folder the helper started in.
      const action = await run(store, 'args', ['./args', ...words], 60);
      expect(action.status, action.stderr).toBe('passed');
      expect(JSON.parse(String(action.stdout))).toEqual(words);
      // cmd.exe would expand %NAME% or stop at a line break, so those are refused before anything runs.
      for (const word of ['%USERNAME%', 'line1\nline2'])
        await expect(run(store, `refused-${word.length}`, ['./args', word], 60)).rejects.toThrow(
          /can't pass %, or a line break/,
        );
      expect(store.load().actions?.['refused-10']).toBeUndefined();
      // The same goes for a .cmd file found in a folder whose name holds %NAME%.
      const odd = join(tmp, 'p%OS%q');
      mkdirSync(odd);
      writeFileSync(
        join(odd, 'odd.cmd'),
        `@"${process.execPath}" "${join(repo, 'args.js')}" %*\r\n`,
      );
      vi.stubEnv('PATH', `${odd}${delimiter}${process.env.PATH}`);
      try {
        await expect(run(store, 'odd', ['odd', 'plain'], 60)).rejects.toThrow(/can't pass %/);
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  test('a failing command is recorded as failed', async () => {
    const { repo } = makeRepo();
    const store = new Store(repo, 'fails');
    store.start('Record failures', []);
    const action = await run(store, 'fail', ['sh', '-c', 'echo nope >&2; exit 3']);
    expect(action.status).toBe('failed');
    expect(action.returncode).toBe(3);
    expect(action.stderr).toBe('nope\n');
  });
});
