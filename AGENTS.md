# sidecut-solo

Sidecut Solo is an engineering workflow plugin for AI coding agents. Preserve its product contract, host parity and repository integrations.

## Read this when

| You're working on | Read |
| --- | --- |
| What the plugin does, installing it | [README.md](README.md) |
| Where to start changing this repo | [context.md](docs/context.md) |
| Settings, boundaries, and usage | [usage.md](docs/usage.md) |
| Solo's vocabulary, lifecycles, and repo-owned rules | [domain.md](docs/domain.md) and [context packs](docs/context-packs/README.md) |
| Solo's behavior, package boundaries or delivery guarantees | [specification.md](docs/specification.md) |
| Versioning, releasing, the marketplace handoff | [RELEASING.md](RELEASING.md) |
| Wording in skills, docs and product copy | [VOICE.md](VOICE.md) |
| What changed in each version | [CHANGELOG.md](CHANGELOG.md) |

## Commands

| Command | Does |
| --- | --- |
| `npm run fix` | Format files and apply safe lint fixes. |
| `npm run test` | Run helper, package, evidence and release tests. |
| `npm run types` | Check TypeScript types. |
| `npm run package` | Build the local installable archive without publishing. |
| `npm run check` | Run formatting, types, style, tests, package and generated-output checks. |
| `npm run build` | Build the MCP server, helper bundle (`solo.mjs`) and capture script (`capture-styles.cjs`). |
| `npm run engines` | Refresh `src/engines` from the release `engines.json` pins and update its lock. |
| `npm run stage:cli` | Stage the optional read-only standalone `solo` CLI in a new directory. |
| `npm run style` | Check the Sidecut plugin standard. |
| `npm run eval` | Run behavioural evals with Claude Code (explicit, may use model credits). |

## Layout

```text
.github/workflows/
plugins/sidecut-solo/
  assets/           files used as they are: the QA schemas and known-bad example, the report kit, settings
  hooks/
  references/       guides several skills read
  scripts/          the bundled helper (solo, solo.mjs), MCP server (server.mjs) and review workflow
  skills/
src/
  helper/           the helper's TypeScript source
  server/           the MCP server's TypeScript source
docs/               specification.md and the skill pages
scripts/
evals/
tests/
dogfood/            scrubbed example records; the full history is in the private sidecut-evals repo
```

## Rules

- Keep the README centred on the reader's first useful task. Keep the installed copy byte-identical, link detailed guidance rather than repeating it, and check the source before making claims about hosts, permissions, or costs.
- README artwork follows the Builder palette in the shared Sidecut design system; keep light and dark exports in the plugin assets and verify both against the copy.
- Do not repeat a completed check on an unchanged commit solely to duplicate CI evidence. Keep the exact-head merge gate; run affected checks locally and the complete suite when changed package content or broader behaviour needs coverage.

<!-- sidecut:start house-style -->
- Run `npm run build` after changing anything in `src/server/`, and commit what it writes.
- Any change under `plugins/` bumps the version in both manifests and `package.json` and adds a CHANGELOG entry.
- Blocks marked `sidecut:start` and the files sidecut-agentskills owns come from its templates. Change them there, then run `npm exec --no -- sidecut-sync` here; list a deliberate difference under `sidecut.keep` in `package.json` with the reason.
- A bundled registered connector uses `.app.json` and the Codex manifest's `apps` field; any direct MCP fallback uses the same declaration name and stays remote. Verify the connector id and endpoint from its registration.
<!-- sidecut:end house-style -->

- Read the specification and the affected skill before changing behavior.
- Use Node.js 24 and npm; preserve the pinned tools. Keep `package-lock.json` as the only package lockfile.
- Keep runtime source under `src/`. The installed helper launcher is `plugins/sidecut-solo/scripts/solo` and has no runtime dependencies.
- Resolve installed files from the loaded plugin root. MCP tools use fixed argument arrays and keep existing tool outputs. `get_` and `list_` tools stay read-only. Any tool that changes Git runs one helper command with its own checks, and no skill lists it in `allowed-tools`.
- When renaming or retiring a skill, add the old name and its replacement to `SOLO_SKILL_ALIASES` in `src/helper/project/names.ts`. Do the same when renaming the plugin, its repository or the helper path so `solo retired-names` catches them in every project.
- Keep skill procedures in their owning folders. Name other skills instead of linking across their supporting files.
- Subagent prompts live beside the skills that use them: `reviewer-agent.md` and `refuter-agent.md` in solo-review-code's references, `investigator-agent.md` in solo-debug's, `verifier-agent.md` in solo-test-product's. Solo ships no agent types or Codex profiles. After changing the reviewer or refuter prompt, copy its text into `ROLES` in `plugins/sidecut-solo/scripts/workflows/review-change.js`; a test keeps them equal.
- Rebuild bundles and notices after changing their sources. Commit generated output with its source change.
- Follow [RELEASING.md](RELEASING.md) for versioning, artifacts and the marketplace handoff. Keep the copied README and LICENSE aligned for installed-content changes.
- `.solo/config.toml` is the merge gate: keep every required check it lists; missing, skipped, cancelled, queued or failed checks never count as success. Every check must pass on the exact reviewed current PR head before merging.
- Use solo-ship for delivery.
- Preserve unrelated work, unique commits and files. Remove only task-created resources whose content is proven preserved.
- Reuse current-task permission. After `check` and `secrets` pass on main, Release publishes the manifest version if it has no release yet, so a merge of a version bump has publication effect `automatic`. You give standing permission for that release with merge permission here: pass `--publication-authorized`.
- Confirm requested merges, tags, releases, archives, checksums, deployments and installed updates separately before claiming completion.
- Keep `hooks/post-tool-use-skill-log.mjs` identical to the Agentskills template; `agentskills-show-usage` reads its log. Solo keeps no usage report of its own.
- Historical dogfood and session records live in the private sidecut-evals repo (`records/`); keep them unchanged there. `evals/` is generated from the same repo: edit the cases there and sync, and `evals-source.json` makes `npm run check` fail on an edit here. `dogfood/` here holds only scrubbed examples with placeholder names. Save new records there only when requested, and distinguish observations from attribution.
- This repo's settings are in `.solo/config.toml`. Keep personal overrides in ignored `.solo/config.local.toml`. Never write global host configuration through project setup.
- Use Sidecut Studio attribution and `https://sidecut.dev`. After publication, reconcile the shared marketplace bundle as described in `RELEASING.md`.

## Decisions

- The product contract is `docs/specification.md`, beside the code it describes; the plugin ships only what installed agents run and read (skills, references, assets, scripts, hooks). This file holds current guidance only; replace stale text rather than adding status ledgers or migration archives.
- MCP read tools stay read-only. Pushing and deleting merged branches are also MCP tools, so a host whose shell can't reach the remote (Cowork) can use them, but each one only calls the helper, which keeps its own checks. Merging stays a helper command behind Finish.
- CI runs on GitHub-hosted Linux, and `.solo/config.toml` names the required checks. The Windows workflow runs the same check on GitHub-hosted Windows when started by hand; it is never a gate. Actions and downloaded tools stay pinned.
- The cloud-only dependency bootstrap in `.claude/` stays: it is a repository integration, not an installed plugin file.
- Claude plugins install through account-synced marketplaces or user scope, never repository plugin overrides.

<!-- solo-workflow:start -->
## Sidecut Solo

Follow `.solo/config.toml`. Use the relevant Solo skill, or `solo` to route the request.
<!-- solo-workflow:end -->
