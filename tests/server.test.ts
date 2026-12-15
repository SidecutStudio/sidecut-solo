import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Starts the bundled MCP server over stdio from an unrelated folder, as a host would, and calls it.
import { afterAll, beforeAll, expect, test } from 'vitest';
import { runCommand } from './process.ts';

const BUNDLE = join(import.meta.dirname, '..', 'plugins', 'sidecut-solo', 'scripts', 'server.mjs');
const home = mkdtempSync(join(tmpdir(), 'solo-server-test-'));
const repo = join(home, 'project');
const remote = join(home, 'remote.git');

type Reply = { id: number; result?: Record<string, unknown>; error?: { message: string } };
let proc: ChildProcessWithoutNullStreams;
const pending = new Map<number, (reply: Reply) => void>();
let nextId = 1;
let instructions = '';

function send(message: object) {
  proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
}

function request(method: string, params: object = {}): Promise<Reply> {
  const id = nextId++;
  const reply = new Promise<Reply>((done) => pending.set(id, done));
  send({ id, method, params });
  return reply;
}

async function call(name: string, args: object) {
  const reply = await request('tools/call', { name, arguments: args });
  return reply.result as {
    isError?: boolean;
    content: { text: string }[];
    structuredContent?: Record<string, unknown>;
  };
}

beforeAll(async () => {
  const git = (...args: string[]) => runCommand(['git', '-C', repo, ...args]);
  runCommand(['git', 'init', '-q', '-b', 'main', repo]);
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  mkdirSync(join(repo, '.solo'));
  writeFileSync(join(repo, '.solo/config.toml'), 'base_branch = "main"\n');
  git('add', '.');
  git('commit', '-qm', 'start');
  runCommand(['git', 'init', '-q', '--bare', '-b', 'main', remote]);
  git('remote', 'add', 'origin', remote);
  git('push', '-q', '-u', 'origin', 'main');
  proc = spawn(process.execPath, [BUNDLE], {
    cwd: home,
    stdio: 'pipe',
    env: {
      ...process.env,
    },
  });
  (async () => {
    let buffer = '';
    for await (const chunk of proc.stdout) {
      buffer += new TextDecoder().decode(chunk);
      let at = buffer.indexOf('\n');
      while (at >= 0) {
        const reply = JSON.parse(buffer.slice(0, at)) as Reply;
        buffer = buffer.slice(at + 1);
        pending.get(reply.id)?.(reply);
        at = buffer.indexOf('\n');
      }
    }
  })();
  const init = await request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  });
  instructions = String(init.result?.instructions ?? '');
  send({ method: 'notifications/initialized' });
});

afterAll(async () => {
  // Windows won't delete the folder while the server still runs in it.
  const exited = new Promise((done) => proc.once('exit', done));
  proc.kill();
  if (proc.exitCode === null && proc.signalCode === null) await exited;
  rmSync(home, { recursive: true, force: true });
});

// Hosts show the instructions before any tool is loaded: Codex keeps the first 512 characters
// self-contained and cuts a plugin's at 1,000 bytes, so the preference for tools over the helper's
// read commands has to come early.
test('the instructions send reads to the tools before the helper, early and within 1,000 bytes', () => {
  expect(new TextEncoder().encode(instructions).length).toBeLessThanOrEqual(1000);
  const early = instructions.slice(0, 512);
  for (const tool of [
    'get_settings',
    'get_work_state',
    'get_pr_checks',
    'list_merged_branches',
    'get_user_facing_changes',
  ])
    expect(early).toContain(tool);
  expect(early).toContain(
    "rather than the solo helper's config, inventory, checks, merged or user-facing commands",
  );
});

test('each read tool says when to use it and which helper command it stands in for', async () => {
  const { result } = await request('tools/list');
  const tools = (result?.tools ?? []) as { name: string; description: string }[];
  const helper: Record<string, string> = {
    get_settings: 'config',
    get_work_state: 'inventory',
    get_pr_checks: 'checks',
    list_merged_branches: 'merged',
    get_docs_problems: 'docs-check',
    list_pack_rules: 'packs',
    list_retired_names: 'retired-names',
    get_user_facing_changes: 'user-facing',
    get_review_models: 'models',
    get_task_state: 'resume',
    get_task_authorization: 'authorization',
    get_qa_run_problems: 'qa-check',
    get_subagent_brief: 'brief',
  };
  for (const [name, command] of Object.entries(helper)) {
    const description = tools.find((tool) => tool.name === name)?.description ?? '';
    expect(description.startsWith('Use this')).toBe(true);
    expect(description).toContain(`same data as the helper's \`solo ${command}\``);
  }
});

// Hosts defer plugin tools behind a search by default; the reads Solo always needs load upfront.
test('the settings, work state and PR checks tools ask to load upfront on every host that allows it', async () => {
  const UPFRONT = ['get_pr_checks', 'get_settings', 'get_work_state'];
  const { result } = await request('tools/list');
  const tools = (result?.tools ?? []) as { name: string; _meta?: Record<string, unknown> }[];
  const marked = tools
    .filter((tool) => tool._meta?.['anthropic/alwaysLoad'] === true)
    .map((tool) => tool.name)
    .sort();
  expect(marked).toEqual(UPFRONT);
  const antigravity = JSON.parse(
    readFileSync(
      join(import.meta.dirname, '..', 'plugins', 'sidecut-solo', 'mcp_config.json'),
      'utf8',
    ),
  ) as { mcpServers: { solo: { tools?: Record<string, { eager?: boolean }> } } };
  const eager = Object.entries(antigravity.mcpServers.solo.tools ?? {})
    .filter(([, tool]) => tool.eager)
    .map(([name]) => name)
    .sort();
  expect(eager).toEqual(UPFRONT);
  // Apart from the eager list, the Antigravity file still says what .mcp.json says.
  const claude = JSON.parse(
    readFileSync(join(import.meta.dirname, '..', 'plugins', 'sidecut-solo', '.mcp.json'), 'utf8'),
  ) as { mcpServers: Record<string, { command: string; args: string[] }> };
  const { tools: _eager, ...solo } = antigravity.mcpServers.solo as Record<string, unknown>;
  expect(Object.keys(antigravity.mcpServers)).toEqual(Object.keys(claude.mcpServers));
  expect(solo).toEqual({
    ...claude.mcpServers.solo,
    args: claude.mcpServers.solo?.args.map((arg) =>
      arg.replaceAll('${CLAUDE_PLUGIN_ROOT}', '${PLUGIN_ROOT}'),
    ),
  });
});

test('the get_ and list_ tools are read-only, and the tools that change refs say so', async () => {
  const { result } = await request('tools/list');
  const tools = (result?.tools ?? []) as {
    name: string;
    annotations: Record<string, boolean>;
    outputSchema?: object;
  }[];
  expect(tools.map((t) => t.name).sort()).toEqual([
    'delete_merged_branches',
    'delete_remote_branches',
    'fetch_remote',
    'get_browser_capabilities',
    'get_delivery_status',
    'get_docs_problems',
    'get_plugin_health',
    'get_pr_checks',
    'get_qa_run_problems',
    'get_review_models',
    'get_settings',
    'get_spec_coverage',
    'get_subagent_brief',
    'get_task_authorization',
    'get_task_state',
    'get_user_facing_changes',
    'get_verification_coverage',
    'get_work_state',
    'list_merged_branches',
    'list_pack_rules',
    'list_retired_names',
    'push_branch',
  ]);
  for (const tool of tools) {
    const reads = /^(get|list)_/.test(tool.name);
    expect(tool.annotations.readOnlyHint, tool.name).toBe(reads);
    expect(tool.annotations.destructiveHint, tool.name).toBe(tool.name.startsWith('delete_'));
    expect(typeof tool.annotations.idempotentHint).toBe('boolean');
    expect(typeof tool.annotations.openWorldHint).toBe('boolean');
    expect(tool.outputSchema).toBeDefined();
  }
});

// docs-check and packs exit 1 when they find problems; their report is still the answer.
test('the docs, pack and retired-name tools return the report, problems included', async () => {
  writeFileSync(join(repo, 'AGENTS.md'), 'See [the guide](docs/missing.md).\n');
  try {
    await checkReports();
  } finally {
    rmSync(join(repo, 'AGENTS.md'));
  }
});

async function checkReports() {
  const docs = await call('get_docs_problems', { repo });
  expect(docs.isError).toBeFalsy();
  const report = docs.structuredContent?.result as { ok: boolean; problems: { file: string }[] };
  expect(report.ok).toBe(false);
  expect(report.problems.map((problem) => problem.file)).toContain('AGENTS.md');
  const packs = await call('list_pack_rules', { repo, files: ['src/a.ts'] });
  expect(packs.isError).toBeFalsy();
  expect(packs.structuredContent?.result).toHaveProperty('packs');
  const both = await call('list_pack_rules', { repo, files: ['a.ts'], diffBase: 'main' });
  expect(both.isError).toBe(true);
  const retired = await call('list_retired_names', { repo });
  expect(retired.isError).toBeFalsy();
  expect(retired.structuredContent?.result).toHaveProperty('findings');
  const dashed = await call('list_pack_rules', { repo, files: ['--offline'] });
  expect(dashed.isError).toBe(true);
}

test('get_qa_run_problems returns its report, passing or not', async () => {
  const qa = join(import.meta.dirname, '..', 'plugins', 'sidecut-solo', 'assets', 'qa');
  const run = join(qa, 'known-bad-cli.run.json');
  const scenario = 'known-bad-cli.scenario.json';
  const record = 'known-bad-cli.run.json';
  for (const name of [scenario, record])
    writeFileSync(join(repo, name), readFileSync(join(qa, name)));
  try {
    const coverage = await call('get_verification_coverage', {
      repo,
      scenario,
      run: record,
      targets: [{ kind: 'backend', name: 'sum', checks: ['sum'] }],
    });
    expect(coverage.structuredContent?.result).toMatchObject({
      coverage: [{ covered: false, gaps: ['sum'] }],
    });
  } finally {
    for (const name of [scenario, record]) rmSync(join(repo, name));
  }
  const passing = await call('get_qa_run_problems', {
    repo,
    scenario: join(qa, 'known-bad-cli.scenario.json'),
    run,
  });
  expect(passing.isError).toBeFalsy();
  expect(passing.structuredContent).toMatchObject({ result: { consistent: true, problems: [] } });
  const failing = await call('get_qa_run_problems', {
    repo,
    scenario: join(qa, 'scenario.template.json'),
    run,
  });
  const result = failing.structuredContent?.result as { consistent: boolean; problems: string[] };
  expect(result.consistent).toBe(false);
  expect(result.problems.length).toBeGreaterThan(0);
});

test('get_task_state reads a task without saving, and refuses one with no record', async () => {
  const missing = await call('get_task_state', { repo, task: 'no-such-task' });
  expect(missing.isError).toBe(true);
  const dashed = await call('get_task_state', { repo, task: '--peek' });
  expect(dashed.isError).toBe(true);
});

test('get_subagent_brief returns the paragraph for a sub-agent', async () => {
  const brief = await call('get_subagent_brief', { repo });
  expect(brief.isError).toBeFalsy();
  expect(brief.structuredContent).toMatchObject({
    result: { brief: expect.stringContaining('solo') },
  });
});

test('push_branch pushes a branch and refuses the base branch', async () => {
  const git = (...args: string[]) => runCommand(['git', '-C', repo, ...args]);
  const base = await call('push_branch', { repo });
  expect(base.isError).toBe(true);
  expect(base.content[0]?.text).toContain('base branch');
  git('switch', '-q', '-c', 'feature');
  writeFileSync(join(repo, 'feature.txt'), 'one\n');
  git('add', 'feature.txt');
  git('commit', '-qm', 'feature');
  const out = await call('push_branch', { repo });
  expect(out.isError).toBeFalsy();
  expect(out.structuredContent?.result).toMatchObject({ branch: 'feature', status: 'pushed' });
  git('switch', '-q', 'main');
});

test("a refused push says why, in the remote's own words", async () => {
  const strict = join(home, 'strict.git');
  runCommand(['git', 'init', '-q', '--bare', '-b', 'main', strict]);
  writeFileSync(
    join(strict, 'hooks', 'pre-receive'),
    '#!/bin/sh\necho "this repository is read-only" >&2\nexit 1\n',
    { mode: 0o755 },
  );
  runCommand(['git', '-C', repo, 'remote', 'add', 'strict', strict]);
  runCommand(['git', '-C', repo, 'switch', '-q', 'feature']);
  const out = await call('push_branch', { repo, remote: 'strict' });
  runCommand(['git', '-C', repo, 'switch', '-q', 'main']);
  expect(out.isError).toBe(true);
  expect(out.content[0]?.text).toMatch(/^Push refused \(exit \d+\):\n/);
  expect(out.content[0]?.text).toContain('this repository is read-only');
});

test('fetch_remote and delete_remote_branches clean up a merged branch and keep the rest', async () => {
  runCommand(['git', '-C', repo, 'push', '-q', 'origin', 'main:refs/heads/done']);
  const fetched = await call('fetch_remote', { repo });
  expect(fetched.isError).toBeFalsy();
  const refused = await call('delete_remote_branches', {
    repo,
    into: 'origin/main',
    branches: ['main'],
  });
  expect(refused.isError).toBe(true);
  expect(refused.content[0]?.text).toContain('Deleted nothing');
  const out = await call('delete_remote_branches', {
    repo,
    into: 'origin/main',
    branches: ['done'],
  });
  expect(out.isError).toBeFalsy();
  const result = out.structuredContent?.result as {
    deleted: { branch: string; restore: string }[];
  };
  expect(result.deleted.map((row) => row.branch)).toEqual(['done']);
  expect(result.deleted[0]?.restore).toMatch(
    /^git push 'origin' '[0-9a-f]{40}:refs\/heads\/done'$/,
  );
  const listed = runCommand(['git', '-C', remote, 'branch', '--list']).stdout.toString();
  expect(listed).toContain('feature');
  expect(listed).not.toContain('done');
});

test('branch names and remotes that git would read as flags never reach it', async () => {
  const flag = await call('delete_remote_branches', {
    repo,
    into: 'origin/main',
    branches: ['--all'],
  });
  expect(flag.isError).toBe(true);
  const remoteFlag = await call('push_branch', { repo, remote: '--receive-pack=x' });
  expect(remoteFlag.isError).toBe(true);
  const none = await call('delete_merged_branches', { repo, into: 'main', branches: [] });
  expect(none.isError).toBe(true);
});

test('get_work_state reads the project, not the server folder', async () => {
  const out = await call('get_work_state', { repo });
  expect(out.isError).toBeFalsy();
  const result = out.structuredContent?.result as { branch?: string };
  expect(result.branch).toBe('main');
});

test('without a repo, the folder the host started the server in is the project', async () => {
  const out = await call('get_work_state', {});
  expect(out.isError).toBe(true);
  expect(out.content[0]?.text).toContain('not a git repository');
});

test('get_settings returns merged settings', async () => {
  const out = await call('get_settings', { repo });
  const result = out.structuredContent?.result as { config?: { base_branch?: string } };
  expect(result.config?.base_branch).toBe('main');
});

test('a relative project path is refused', async () => {
  const out = await call('get_work_state', { repo: 'project' });
  expect(out.isError).toBe(true);
  expect(out.content[0]?.text).toBe('Give the project as an absolute path.');
});

test('option values that git would read as flags never reach it', async () => {
  for (const into of ['--upload-pack=touch /tmp/x', '-x', 'main..evil']) {
    const out = await call('list_merged_branches', { repo, into });
    expect(out.isError).toBe(true);
  }
  const nul = await call('get_pr_checks', { repo, pr: 1, requireChecks: ['a\0b'] });
  expect(nul.isError).toBe(true);
  expect(nul.content[0]?.text).toContain('one line');
  const head = await call('get_user_facing_changes', {
    repo,
    base: 'main',
    head: '--output=/tmp/x',
  });
  expect(head.isError).toBe(true);
});

test('a helper refusal comes back as one sentence', async () => {
  const out = await call('list_merged_branches', { repo, into: 'no-such-branch' });
  expect(out.isError).toBe(true);
  expect(out.content[0]?.text).not.toContain('Blocked:');
});

test('list_merged_branches checks only the named branches', async () => {
  const out = await call('list_merged_branches', { repo, into: 'main', branches: ['main'] });
  expect(out.isError).toBeFalsy();
  const result = out.structuredContent?.result as { branches: { branch: string }[] };
  expect(result.branches.map((row) => row.branch)).toEqual(['main']);
});

test('started in its own folder, as Codex does, it asks for the project instead of guessing', async () => {
  const lines = [
    {
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 't', version: '1' },
      },
    },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/call', params: { name: 'get_work_state', arguments: {} } },
  ].map((m) => JSON.stringify({ jsonrpc: '2.0', ...m }));
  const codex = spawn(process.execPath, ['scripts/server.mjs'], {
    cwd: join(BUNDLE, '..', '..'),
    stdio: 'pipe',
  });
  codex.stdin.end(lines.join('\n') + '\n');
  let text = '';
  for await (const chunk of codex.stdout) {
    text += new TextDecoder().decode(chunk);
    if (text.includes('"id":2')) break;
  }
  codex.kill();
  const reply = text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Reply)
    .find((r) => r.id === 2);
  const result = reply?.result as { isError?: boolean; content: { text: string }[] };
  expect(result.isError).toBe(true);
  expect(result.content[0]?.text).toContain("Give the project's absolute path as repo");
});

test('read-only diagnostics work through the installed server', async () => {
  expect((await call('get_plugin_health', {})).structuredContent?.result).toMatchObject({
    healthy: true,
  });
  expect((await call('get_browser_capabilities', {})).structuredContent?.result).toMatchObject({
    launchVerified: false,
  });
  writeFileSync(join(repo, 'coverage.md'), '#### R-1.2 · Open D-2');
  try {
    expect(
      (await call('get_spec_coverage', { repo, spec: 'coverage.md' })).structuredContent?.result,
    ).toMatchObject({ recognized: true });
    expect((await call('get_spec_coverage', { repo, spec: '../outside.md' })).isError).toBe(true);
  } finally {
    rmSync(join(repo, 'coverage.md'));
  }
});

test('a mixed-case marketplace passes host validation before the local project check', async () => {
  const result = await call('get_delivery_status', {
    repo: join(home, 'missing-checkout'),
    pr: 1,
    marketplace: { repository: 'AcmeStudio/Tools', plugin: 'demo' },
  });
  expect(result.content[0]?.text).toContain('No folder at');
});
