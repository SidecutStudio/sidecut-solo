import type { Inventory } from './helper/git/git.ts';

export function summary(state: Inventory, root: string, runtime: string) {
  return {
    repo: root,
    branch: state.branch ?? '(detached)',
    head: state.head ?? '',
    changes: state.status.length,
    changedFiles: state.status.slice(0, 50),
    warnings: state.warnings.slice(0, 10),
    branches: state.branches.length,
    worktrees: state.worktrees.length,
    runtime,
    checkedAt: new Date().toISOString(),
  };
}
