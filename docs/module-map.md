# Repository module map

Sidecut Solo is a TypeScript plugin repository. Its source tree owns the helper, MCP server and design-capture command; `plugins/sidecut-solo/` contains the installed plugin and generated bundles. Repository scripts build and package those outputs. The import map and entry-point inventory were checked against the code at this revision.

## Modules

| Module | Responsibility | Evidence |
| --- | --- | --- |
| Root test configuration | Configures Vitest and the repository-wide test environment. | [`vitest.config.ts`](../vitest.config.ts) |
| Remote Claude hook | Installs locked dependencies when a fresh remote Claude Code session starts. | [`.claude/hooks/session-start.sh`](../.claude/hooks/session-start.sh) |
| Review eval fixture | Sets up shell fixture data for the cold-start review eval. | [`evals/solo-review-code-cold-start-setup/fixture.sh`](../evals/solo-review-code-cold-start-setup/fixture.sh) |
| Writing eval fixture | Sets up shell fixture data for the neutral-copy writing eval. | [`evals/solo-write-neutral-copy/fixture.sh`](../evals/solo-write-neutral-copy/fixture.sh) |
| Installed plugin | Contains host hooks, bundled MCP server and helper, skills, references and assets. | [`plugins/sidecut-solo/scripts/server.mjs`](../plugins/sidecut-solo/scripts/server.mjs), [`hooks/lib/session-context.mjs`](../plugins/sidecut-solo/hooks/lib/session-context.mjs) |
| Repository scripts | Builds and packages the plugin, syncs capture engines, stages the CLI and runs behavioural evals. | [`scripts/build-server.ts`](../scripts/build-server.ts), [`scripts/package.ts`](../scripts/package.ts), [`scripts/eval.mjs`](../scripts/eval.mjs) |
| Standalone CLI | Provides read-only Solo status, inventory, settings, diagnostics and PR checks. | [`src/cli.ts`](../src/cli.ts), [`src/summary.ts`](../src/summary.ts) |
| Capture command | Runs design capture and assembles output from the capture engine. | [`src/capture/capture-styles.ts`](../src/capture/capture-styles.ts) |
| Capture engine | Holds the pinned design-capture implementation copied into this repository. | [`src/engines/design-capture/collector/index.ts`](../src/engines/design-capture/collector/index.ts), [`src/engines/design-capture/core/index.ts`](../src/engines/design-capture/core/index.ts) |
| Helper | Implements Solo commands, settings, local Git work, reviews, packs, QA and delivery rules. | [`src/helper/settings/config.ts`](../src/helper/settings/config.ts), [`src/helper/git/git.ts`](../src/helper/git/git.ts), [`src/helper/delivery/delivery.ts`](../src/helper/delivery/delivery.ts) |
| MCP and HTTP server | Exposes helper operations through MCP tools and a local HTTP work view. | [`src/server/index.ts`](../src/server/index.ts), [`src/server/page.ts`](../src/server/page.ts) |
| General tests | Tests the CLI, server, settings, hooks, package and product wording. | [`tests/cli.test.ts`](../tests/cli.test.ts), [`tests/server.test.ts`](../tests/server.test.ts) |
| Capture tests | Checks design-capture command behavior and build integration. | [`tests/capture/capture-styles.test.ts`](../tests/capture/capture-styles.test.ts) |
| Helper tests | Tests helper modules with disposable repositories and scripted GitHub CLI responses. | [`tests/helpers/authorization.test.ts`](../tests/helpers/authorization.test.ts), [`tests/helpers/fixture.ts`](../tests/helpers/fixture.ts) |
| Command probes | Provides shell and process probes for command-guard and platform behavior. | [`tests/probes/fake-gh.mjs`](../tests/probes/fake-gh.mjs), [`tests/probes/probe.sh`](../tests/probes/probe.sh) |

## Entry points

- [`plugins/sidecut-solo/scripts/server.mjs`](../plugins/sidecut-solo/scripts/server.mjs) starts the installed MCP server or local HTTP work view.
- [`scripts/build-capture.ts`](../scripts/build-capture.ts), [`scripts/build-helper.ts`](../scripts/build-helper.ts) and [`scripts/build-server.ts`](../scripts/build-server.ts) build or check installed bundles.
- [`scripts/engines.ts`](../scripts/engines.ts) installs or checks the pinned design-capture engine files.
- [`scripts/eval.mjs`](../scripts/eval.mjs) runs explicit behavioural evaluations.
- [`scripts/package.ts`](../scripts/package.ts) builds or verifies the installable archive.
- [`scripts/stage-cli.ts`](../scripts/stage-cli.ts) stages the optional standalone CLI in a new directory.
- [`src/cli.ts`](../src/cli.ts) starts the standalone read-only CLI.
- [`plugins/sidecut-solo/scripts/solo`](../plugins/sidecut-solo/scripts/solo) is the installed shell launcher for the bundled helper.
- [`plugins/sidecut-solo/hooks.json`](../plugins/sidecut-solo/hooks.json), [`hooks/hooks.json`](../plugins/sidecut-solo/hooks/hooks.json) and [`hooks/codex-hooks.json`](../plugins/sidecut-solo/hooks/codex-hooks.json) register host lifecycle events that invoke installed hook scripts.

## Main flows

- The standalone CLI formats helper inventory into a status summary: `src` → `src/helper` ([`src/summary.ts`](../src/summary.ts)).
- The MCP server and local work view read helper state: `src/server` → `src/helper` ([`src/server/page.ts`](../src/server/page.ts)).
- The capture command calls the design-capture engine: `src/capture` → `src/engines` ([`src/capture/capture-styles.ts`](../src/capture/capture-styles.ts)).

The map describes in-repository imports; packaged files referenced by path and external runtime behavior are documented in the specification and release guide.
