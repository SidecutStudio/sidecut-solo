// Versioned task records, exclusive writers and conservative crash recovery. Records live under
// the Git common directory at solo-workflow/<task>/.
import { createHash, randomBytes } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import {
  commonDir,
  git,
  gitPath,
  type Inventory,
  inventory,
  shellQuote,
  WorkflowError,
} from '../git/git.ts';
import { launcher } from '../git/paths.ts';

const RECORD_DIRS = ['solo-workflow'];
const OWNER_MARKERS = RECORD_DIRS.map((name) => `${name}-owner`);
const PHASES = ['explore', 'investigate', 'plan', 'build', 'verify', 'review', 'finish'];
// Phase names older records and habits still use.
const PHASE_ALIASES: Record<string, string> = {
  brainstorm: 'explore',
  inspect: 'investigate',
  qa: 'verify',
};
const OPEN = new Set(['started', 'uncertain']);

export function now(): string {
  return new Date().toISOString();
}

export function atomicJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = join(dirname(path), `.write-${randomBytes(6).toString('hex')}`);
  try {
    const fd = openSync(temp, 'wx', 0o600);
    try {
      writeSync(fd, `${JSON.stringify(value, null, 2)}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

export type OwnedWorktree = {
  path: string;
  created_from: string;
  status: string;
  at: string;
  creation_token: string;
  preserved_at?: string;
  removed_at?: string;
  /** Recorded by `worktree --adopt` rather than created by the helper. */
  adopted?: boolean;
};

export type Action = {
  signature: string;
  argv: string[];
  status: string;
  started_at: string;
  before: Inventory;
  after?: Inventory;
  finished_at?: string;
  returncode?: number | null;
  stdout?: string;
  stderr?: string;
  error?: string;
  resolution?: string;
};

export type MergeIntent = {
  pr: string;
  head: string;
  reviewer: string;
  status: string;
  at: string;
  error?: string;
  resolution?: string;
  after?: unknown;
  /** Who merged it, when not this record's own `solo merge`: auto-merge, a label, someone else. */
  by?: string;
};

export type Task = {
  schema_version: 1;
  repo: string;
  goal: string;
  constraints: string[];
  budget_increments: number | null;
  phase: string;
  next_action: string;
  created_at: string;
  updated_at: string;
  snapshot: Inventory;
  increments: { phase: string; next_action: string; acceptance: string; at: string }[];
  actions: Record<string, Action>;
  evidence: unknown[];
  owned_worktrees: OwnedWorktree[];
  reconciliations: Record<string, unknown>[];
  end_state: string;
  /** Set when `merge` or `worktree` started the record on its own because there was none. */
  auto_started?: boolean;
  /** Created solely to remove worktrees made outside Solo. */
  adoption_only?: boolean;
  merge_intent?: MergeIntent;
  merge_history?: MergeIntent[];
  /** Merge permission answers the user gave when starting a named task, for every merge under it. */
  gate_answers?: GateAnswers;
};

export type GateAnswers = {
  authorized?: true;
  publication_authorized?: true;
  publication_effect?: string;
  at: string;
  /** After this the answers no longer count: a later run under the same name asks again. */
  until: string;
  goal: string;
};

/** How long merge permission answers kept on a task count: one hands-off run, not a standing grant. */
const GATE_ANSWERS_MS = 12 * 60 * 60 * 1000;

/** The task's kept merge permission answers while they still count, else undefined. */
export function liveGate(data: Task, at = Date.now()): GateAnswers | undefined {
  const kept = data.gate_answers;
  return kept && Date.parse(kept.until) > at ? kept : undefined;
}

/** The Solo ownership marker in a worktree's Git folder, if it has one. Throws if Git can't read it. */
export function ownerMarker(worktree: string): { path: string; token: string | null } {
  const admin = gitPath(worktree, ['rev-parse', '--path-format=absolute', '--git-dir']);
  const found = OWNER_MARKERS.map((name) => join(admin, name)).find((path) => existsSync(path));
  return found
    ? { path: found, token: readFileSync(found, 'ascii') }
    : { path: join(admin, OWNER_MARKERS[0] as string), token: null };
}

/** Whether the worktree at a task's record is still the one that task created. */
export function owns(record: OwnedWorktree): boolean {
  const stat = lstatSync(record.path, { throwIfNoEntry: false });
  if (!record.creation_token || !stat || stat.isSymbolicLink() || !stat.isDirectory()) return false;
  try {
    return ownerMarker(record.path).token === record.creation_token;
  } catch {
    return false;
  }
}

/**
 * Whether a task record belongs to the worktree at `root`, directly or through one it created. An
 * adopted worktree only lets the record clean it up: its own sessions keep their own records.
 */
function belongsTo(data: Task, root: string): boolean {
  return (
    root === data.repo ||
    data.owned_worktrees.some(
      (item) => item.path === root && item.status === 'created' && !item.adopted && owns(item),
    )
  );
}

/**
 * The task ID used when no --task is given. Each worktree gets its own, so a record another
 * worktree left under the default name (even one long gone) never blocks this one. A `default`
 * record this worktree already uses keeps working.
 */
export function defaultTask(repo: string): string {
  const root = realpathSync(git(repo, ['rev-parse', '--show-toplevel']));
  const legacy = join(commonDir(repo), RECORD_DIRS[0] as string, 'default', 'task.json');
  try {
    if (belongsTo(JSON.parse(readFileSync(legacy, 'utf8')) as Task, root)) return 'default';
  } catch {
    // No legacy record, or an unreadable one: use this worktree's own name.
  }
  const digest = createHash('sha256').update(root).digest('hex');
  return `default-${digest.slice(0, 12)}`;
}

/** Whether a record still holds a live worktree it created or adopted. */
function holdsWorktree(data: Task): boolean {
  return data.owned_worktrees.some((item) => item.status === 'created' && owns(item));
}

function uncertain(data: Task): boolean {
  return (
    Object.values(data.actions).some((action) => OPEN.has(action.status)) ||
    OPEN.has(data.merge_intent?.status ?? '')
  );
}

/** The end state a record needing reconciliation had before its last unresolved resume. */
function priorEndState(data: Task): string {
  // Repeated resumes must not erase the state that first needed inspection. Stop at the last
  // resolution: older merges cannot complete newer work.
  for (const item of [...data.reconciliations].reverse()) {
    if ('resolution' in item) break;
    const prior = item.prior_end_state as string | undefined;
    if (prior && prior !== 'needs_reconciliation') return prior;
  }
  return 'in_progress';
}

/**
 * A task whose merge was verified and that has nothing uncertain left: finished history. Its
 * snapshot going stale (main moved, another branch checked out) is expected, not a risk, so it
 * never blocks a later merge, here or under another task record. A record an older helper left
 * in `needs_reconciliation` only because it went stale after its merge counts too.
 */
export function finished(data: Task): boolean {
  if (uncertain(data)) return false;
  if (data.end_state === 'merged') return true;
  return data.end_state === 'needs_reconciliation' && priorEndState(data) === 'merged';
}

/**
 * A record `merge` or `worktree` started on its own under which no work ran: no merge intent or
 * history, no actions, increments or evidence, at most the worktrees it created, adopted or
 * removed. Each worktree keeps its own proofs, so the record's snapshot protects nothing and it
 * must not hold up later merges.
 */
export function unstartedMerge(data: Task): boolean {
  return (
    (data.auto_started || /^Merge PR \S+$/.test(data.goal)) &&
    !data.merge_intent &&
    !data.merge_history?.length &&
    Object.keys(data.actions).length === 0 &&
    data.increments.length === 0 &&
    data.evidence.length === 0
  );
}

function adoptionComplete(data: Task): boolean {
  return (
    !!data.adoption_only &&
    !!data.auto_started &&
    unstartedMerge(data) &&
    data.owned_worktrees.length > 0 &&
    data.owned_worktrees.every(
      (item) => item.adopted && (item.status === 'removed' || item.status === 'superseded'),
    )
  );
}

function reopenCleanup(data: Task): void {
  if (data.end_state === 'cleaned_up') data.end_state = 'in_progress';
  if (data.phase === 'finish' && !data.increments.length) {
    data.phase = 'investigate';
    data.next_action = 'Choose one bounded increment';
  }
}

export class Store {
  readonly repo: string;
  readonly directory: string;
  readonly others: string[];
  readonly path: string;
  readonly lock: string;
  /** The helper command using this record, named in refusals. */
  readonly command: string | undefined;

  constructor(repo: string, task: string, command?: string) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(task)) {
      throw new WorkflowError('Task ID must be a bounded filename, not a path');
    }
    this.repo = existsSync(repo) ? realpathSync(repo) : resolve(repo);
    const common = commonDir(repo);
    const candidates = RECORD_DIRS.map((name) => join(common, name, task));
    const existing = candidates.filter((path) => existsSync(path));
    if (existing.length > 1) {
      throw new WorkflowError(
        'Ambiguous task records: current and older record directories both exist',
      );
    }
    this.directory = existing[0] ?? (candidates[0] as string);
    this.others = candidates.filter((path) => path !== this.directory);
    this.path = join(this.directory, 'task.json');
    this.lock = join(this.directory, 'writer.lock');
    this.command = command;
  }

  /** The task ID, as given to --task. */
  get name(): string {
    return basename(this.directory);
  }

  private acquire(): void {
    if (this.others.some((path) => existsSync(path))) {
      throw new WorkflowError(
        'Task directory changed or is ambiguous; inspect both records before resuming',
      );
    }
    mkdirSync(this.directory, { recursive: true });
    let fd: number;
    try {
      fd = openSync(this.lock, 'wx', 0o600);
    } catch {
      throw new WorkflowError(
        `Writer lock exists: ${this.lock}. Verify the owner stopped before removing it.`,
      );
    }
    try {
      writeSync(fd, JSON.stringify({ pid: process.pid, created_at: now() }));
    } finally {
      closeSync(fd);
    }
  }

  private release(): void {
    rmSync(this.lock, { force: true });
  }

  writer<T>(body: () => T): T {
    this.acquire();
    try {
      return body();
    } finally {
      this.release();
    }
  }

  async writerAsync<T>(body: () => Promise<T>): Promise<T> {
    this.acquire();
    try {
      return await body();
    } finally {
      this.release();
    }
  }

  exists(): boolean {
    return existsSync(this.path);
  }

  /** Every other task record here, by name; `null` for one that can't be read. */
  private otherRecords(): [string, Task | null][] {
    const common = commonDir(this.repo);
    const records: [string, Task | null][] = [];
    for (const dir of RECORD_DIRS) {
      const base = join(common, dir);
      if (!existsSync(base)) continue;
      for (const name of readdirSync(base)) {
        const path = join(base, name, 'task.json');
        if (path === this.path || !existsSync(path)) continue;
        try {
          records.push([name, JSON.parse(readFileSync(path, 'utf8')) as Task]);
        } catch {
          records.push([name, null]);
        }
      }
    }
    return records.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  }

  /**
   * Notes a merge Solo didn't make itself but saw at a reviewed head (auto-merge or a merge label
   * after `solo automerge`, or a merge made elsewhere), so this record is finished and stops
   * holding up later merges. Uncertain work, or drift `resume` found, still needs `reconcile`.
   */
  recordMerged(entry: { pr: string; head: string; by: string; merge_commit?: string }): Task {
    return this.writer(() => {
      const data = this.load();
      const history = data.merge_history ?? [];
      if (!history.some((item) => item.pr === entry.pr && item.head === entry.head)) {
        const { merge_commit, ...rest } = entry;
        data.merge_history = [
          ...history,
          {
            ...rest,
            reviewer: 'saved review',
            status: 'verified',
            at: now(),
            ...(merge_commit ? { after: { mergeCommit: { oid: merge_commit } } } : {}),
          },
        ];
      }
      // Drift `resume` found still needs a look; the merge history lets `reconcile` finish it.
      if (!uncertain(data) && data.end_state !== 'needs_reconciliation')
        Object.assign(data, { end_state: 'merged', snapshot: inventory(this.repo) });
      data.updated_at = now();
      this.save(data);
      return data;
    });
  }

  /** Other task records here with an uncertain action or merge, or awaiting reconciliation. */
  openElsewhere(): string[] {
    return this.otherRecords()
      .filter(
        ([, data]) =>
          !data ||
          (!finished(data) &&
            !unstartedMerge(data) &&
            (data.end_state === 'needs_reconciliation' || uncertain(data))),
      )
      .map(([name]) => name);
  }

  /**
   * Other task records whose own checkout is `path` and whose work there isn't done: not merged,
   * not at its finish checkpoint, or with something uncertain. An unreadable record counts.
   */
  workingIn(path: string): string[] {
    return this.otherRecords()
      .filter(
        ([, data]) =>
          !data ||
          (data.repo === path &&
            !finished(data) &&
            // An auto-started record still holding a worktree it made is live work.
            !(unstartedMerge(data) && !holdsWorktree(data)) &&
            (data.phase !== 'finish' ||
              data.end_state === 'needs_reconciliation' ||
              uncertain(data))),
      )
      .map(([name]) => name);
  }

  /** Another task record here that has `path` as a worktree it created or adopted, and its entry. */
  ownerElsewhere(path: string): { name: string; data: Task; entry: OwnedWorktree } | undefined {
    for (const [name, data] of this.otherRecords()) {
      const entry = data?.owned_worktrees?.find(
        (item) => item.path === path && item.status === 'created',
      );
      if (data && entry) return { name, data, entry };
    }
    return undefined;
  }

  /** The real path of the top of the checkout this record is used from. */
  root(): string {
    return realpathSync(git(this.repo, ['rev-parse', '--show-toplevel']));
  }

  load(): Task {
    let text: string;
    try {
      text = readFileSync(this.path, 'utf8');
    } catch {
      const name = this.name;
      const needs = this.command ? `\`solo ${this.command}\` needs` : 'This command needs';
      throw new WorkflowError(
        `No task record for '${name}'. ${needs} task state even for a short task. If the ` +
          'task already exists, use its original --task ID and resume; otherwise run:\n' +
          [
            'sh',
            launcher,
            '--repo',
            this.repo,
            '--task',
            name as string,
            'start',
            'Describe this task',
          ]
            .map(shellQuote)
            .join(' '),
      );
    }
    const data = JSON.parse(text) as Task;
    if (data.schema_version !== 1) {
      throw new WorkflowError('Unsupported task schema; preserve and migrate explicitly');
    }
    const root = inventory(this.repo).root;
    if (!belongsTo(data, root)) {
      const cleanup =
        this.command === 'cleanup'
          ? ' To remove that worktree from here, record it in this checkout first: run ' +
            '`solo worktree --adopt PATH` here without --task, then ' +
            '`solo cleanup PATH --preserved-ref BRANCH_OR_TAG` without --task.'
          : '';
      throw new WorkflowError(
        `Task record '${this.name}' belongs to another worktree (${data.repo}), not ${root}. ` +
          `Run the command from there, or pick a new --task ID for work in this worktree.${cleanup}`,
      );
    }
    return data;
  }

  save(data: Task): void {
    // Cleanup and reconciliation can both settle the last adoption. A later use
    // of this ID must not inherit the synthetic finish checkpoint.
    if (data.adoption_only) {
      if (!adoptionComplete(data)) reopenCleanup(data);
      else if (data.end_state === 'in_progress') {
        data.phase = 'finish';
        data.end_state = 'cleaned_up';
        data.next_action = 'Cleanup complete';
        data.updated_at = now();
      }
    }
    atomicJson(this.path, data);
  }

  start(
    goal: string,
    constraints: string[],
    budget?: number,
    auto: boolean | 'adopt' = false,
  ): Task {
    return this.writer(() => {
      if (!goal.trim() || (budget !== undefined && budget < 1)) {
        throw new WorkflowError('Goal required and increment budget must be positive');
      }
      const actual = inventory(this.repo);
      if (existsSync(this.path)) {
        // A record `merge` or `worktree` started on its own, with nothing run under it, becomes
        // this task's record and keeps its worktrees.
        const prior = this.load();
        if (auto || !prior.auto_started || !unstartedMerge(prior)) {
          const kept = liveGate(prior);
          throw new WorkflowError(
            `Task exists; use resume instead of overwriting${kept ? `. It keeps merge permission answers given at ${kept.at} for "${kept.goal}" until ${kept.until}: use another task name for other work` : ''}`,
          );
        }
        const { auto_started: _, adoption_only: _adoption, ...kept } = prior;
        if (prior.adoption_only) reopenCleanup(kept);
        const data: Task = {
          ...kept,
          goal,
          constraints,
          budget_increments: budget ?? null,
          updated_at: now(),
          snapshot: actual,
          end_state: 'in_progress',
          reconciliations: [
            ...prior.reconciliations,
            {
              at: now(),
              resolution: 'superseded',
              note: `${prior.goal} was started on its own; this record now serves: ${goal}`,
            },
          ],
        };
        this.save(data);
        return data;
      }
      const data: Task = {
        schema_version: 1,
        repo: actual.root,
        goal,
        constraints,
        budget_increments: budget ?? null,
        phase: 'investigate',
        next_action: 'Choose one bounded increment',
        created_at: now(),
        updated_at: now(),
        snapshot: actual,
        increments: [],
        actions: {},
        evidence: [],
        owned_worktrees: [],
        reconciliations: [],
        end_state: 'in_progress',
        ...(auto ? { auto_started: true } : {}),
        ...(auto === 'adopt' ? { adoption_only: true } : {}),
      };
      this.save(data);
      return data;
    });
  }

  /** Keep the merge permission answers given at start on the record. */
  rememberGate(answers: Omit<GateAnswers, 'at' | 'until' | 'goal'>): Task {
    return this.writer(() => {
      const data = this.load();
      data.gate_answers = {
        ...answers,
        at: now(),
        until: new Date(Date.now() + GATE_ANSWERS_MS).toISOString(),
        goal: data.goal,
      };
      data.updated_at = now();
      this.save(data);
      return data;
    });
  }

  /** What `resume` would record, worked out from the saved record without changing it. */
  private compare(data: Task) {
    const actual = inventory(this.repo);
    const stale = actual.fingerprint !== data.snapshot.fingerprint;
    const pending = Object.entries(data.actions)
      .filter(([, action]) => OPEN.has(action.status))
      .map(([key]) => key);
    const intent = data.merge_intent;
    const uncertainMerge = Boolean(intent && OPEN.has(intent.status));
    const reconciliation = {
      at: now(),
      prior_end_state: data.end_state,
      stale,
      uncertain_actions: pending,
      uncertain_merge: uncertainMerge ? { ...intent } : null,
      prior_head: data.snapshot.head,
      actual_head: actual.head,
      ci: 'unknown; re-check CI',
    };
    const needs =
      stale || pending.length > 0 || uncertainMerge || data.end_state === 'needs_reconciliation';
    return { actual, reconciliation, needs };
  }

  resume() {
    return this.writer(() => {
      const data = this.load();
      const { actual, reconciliation, needs } = this.compare(data);
      data.reconciliations.push(reconciliation);
      data.snapshot = actual;
      data.updated_at = now();
      if (needs) data.end_state = 'needs_reconciliation';
      this.save(data);
      return { reconciliation, task: data };
    });
  }

  /** `resume` without saving: takes no lock, creates no folder and leaves the record as it is. */
  peek() {
    const data = this.load();
    const { reconciliation, needs } = this.compare(data);
    return { reconciliation, task: data, saved: false, needs_reconciliation: needs };
  }

  reconcile(evidence: string): Task {
    if (!evidence.trim()) throw new WorkflowError('Describe observed effects and preserved work');
    return this.writer(() => {
      const data = this.load();
      let endState = data.end_state;
      if (endState === 'needs_reconciliation') endState = priorEndState(data);
      endState = endState === 'merged' && !uncertain(data) ? 'merged' : 'in_progress';
      for (const action of Object.values(data.actions)) {
        if (OPEN.has(action.status))
          Object.assign(action, { status: 'reconciled', resolution: evidence });
      }
      const intent = data.merge_intent;
      if (intent && OPEN.has(intent.status)) {
        // The operator has inspected the provider; keep the record, allow a new attempt.
        Object.assign(intent, { status: 'reconciled', resolution: evidence });
        data.merge_history = [...(data.merge_history ?? []), intent];
        delete data.merge_intent;
      }
      data.reconciliations.push({ at: now(), resolution: evidence });
      Object.assign(data, {
        snapshot: inventory(this.repo),
        end_state: endState,
        updated_at: now(),
      });
      this.save(data);
      return data;
    });
  }

  checkpoint(phase: string, nextAction: string, acceptance: string): Task {
    const name = PHASE_ALIASES[phase] ?? phase;
    if (!PHASES.includes(name)) throw new WorkflowError('Unknown phase');
    if (!nextAction.trim() || !acceptance.trim()) {
      throw new WorkflowError('Next action and acceptance criteria required');
    }
    return this.writer(() => {
      const data = this.load();
      if (data.end_state === 'needs_reconciliation' || uncertain(data)) {
        throw new WorkflowError('Reconcile uncertain work before checkpointing');
      }
      if (inventory(this.repo).fingerprint !== data.snapshot.fingerprint) {
        throw new WorkflowError('Working state changed; resume and reconcile before checkpointing');
      }
      const limit = data.budget_increments;
      if (limit !== null && data.increments.length >= limit) {
        throw new WorkflowError('Increment budget exhausted; revisit scope with user');
      }
      data.increments.push({ phase: name, next_action: nextAction, acceptance, at: now() });
      Object.assign(data, {
        phase: name,
        end_state: name === 'build' ? 'in_progress' : data.end_state,
        next_action: nextAction,
        updated_at: now(),
        snapshot: inventory(this.repo),
      });
      this.save(data);
      return data;
    });
  }
}
