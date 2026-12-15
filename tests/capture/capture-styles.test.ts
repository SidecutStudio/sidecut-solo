import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { enginesProblems } from '../../scripts/engines.ts';
import { parse } from '../../src/capture/capture-styles.ts';

const ROOT = join(import.meta.dirname, '..', '..');

describe('capture-styles', () => {
  test('parses required arguments and optional flags', () => {
    expect(parse(['http://127.0.0.1:3000', '1440x900', 'home-desktop.png'])).toEqual({
      url: 'http://127.0.0.1:3000',
      width: 1440,
      height: 900,
      output: 'home-desktop.png',
      fullPage: false,
      hide: [],
    });
    expect(
      parse([
        'http://127.0.0.1:3000',
        '390x844',
        'home-phone.png',
        '--full-page',
        '--hide',
        '.brand-logo',
        '--hide',
        '.promo',
      ]),
    ).toEqual({
      url: 'http://127.0.0.1:3000',
      width: 390,
      height: 844,
      output: 'home-phone.png',
      fullPage: true,
      hide: ['.brand-logo', '.promo'],
    });
  });

  test('rejects invalid arguments', () => {
    expect(parse([])).toBeNull();
    expect(parse(['http://127.0.0.1:3000', '0x900', 'out.png'])).toBeNull();
    expect(parse(['http://127.0.0.1:3000', '1440x900', 'out.jpg'])).toBeNull();
    expect(parse(['http://127.0.0.1:3000', '1440x900', 'out.png', '--unknown'])).toBeNull();
  });

  test('bundled capture-styles.cjs prints usage on missing args', () => {
    const script = join(ROOT, 'plugins', 'sidecut-solo', 'scripts', 'capture-styles.cjs');
    let stderr = '';
    let status = 0;
    try {
      execFileSync(process.execPath, [script], { encoding: 'utf8', stdio: 'pipe' });
    } catch (error) {
      const e = error as { status?: number; stderr?: string };
      status = e.status ?? 1;
      stderr = e.stderr ?? '';
    }
    expect(status).toBe(2);
    expect(stderr).toContain('Usage: node capture-styles.cjs');
  });

  test('engines lock matches installed src/engines files', () => {
    expect(enginesProblems(ROOT)).toEqual([]);
  });
});
