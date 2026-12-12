import { defineConfig } from 'vitest/config';

// Only this repo's tests: worktrees under .claude/worktrees hold other checkouts' copies.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', '.claude/**'],
    setupFiles: ['./tests/setup.ts'],
    // Starting a process costs several times more on Windows, and most tests start Git many times.
    testTimeout: process.platform === 'win32' ? 120000 : 30000,
    hookTimeout: process.platform === 'win32' ? 120000 : 30000,
  },
});
