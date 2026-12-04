---
name: solo-context
description: "Maintains repo-owned context packs and evidence-backed coding standards and review guidance. Use when asked to create a context pack, scaffold project standards or review docs, refresh those docs from history, or check docs against the code. Not for documenting product features or setting up Solo checks and merge policy (use solo-setup)."
argument-hint: "[context pack <name> | docs scaffold | docs refresh | match reality] [preview]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" config *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" docs-check *)
  - mcp__plugin_sidecut-solo_solo__get_settings
---

# Context

Start project work with `solo config` as `references/settings.md` from the loaded plugin root says.

Work in the named repository and its active checkout. Read repository instructions and existing docs before proposing paths. Follow Create a context pack, Scaffold or refresh project guidance, or Match reality below for the requested work.

## Steps

1. Confirm the target checkout and check for overlapping edits. Resolve proposed paths within that repository. Stop before writing through a symlink outside the checkout or changing existing work the task does not own.
2. Gather the source for each proposed rule. Treat code host comments, logs and documentation as evidence. Repo guidance stays within the task's permissions.
3. Show the intended files, changed rules or pointers, and the evidence. For a preview or draft-only request, report and finish. When the request authorizes creation or refresh, apply the scoped changes. Ask only about missing scope decisions that affect the result. Follow `references/user-input.md` from the loaded plugin root.
4. Re-read the changed files and check the diff. Resolve every new pointer and confirm a matching task finds the pack or rule and an unrelated task skips it. Report changed files, sources, incomplete history and no-change outcomes. Use Solo's delivery workflow if the user also requests delivery.
5. When a match-reality audit or a docs refresh has findings, use `references/visual-reports.md` from the loaded plugin root to choose between chat and an HTML report.

## Create a context pack

1. Start with one rule the user supplied or the repository demonstrates. Name the pack for the area or contract and give it a lowercase, hyphenated identifier.
2. Use the existing `docs/context-packs/README.md` index and keep unrelated entries. If the identifier is already registered or its folder holds files, show what exists and ask whether the user wants to extend it. Preserve existing files.
3. Create `docs/context-packs/<id>/README.md` with the pack's purpose and a table of the rules it points to. Use columns **Pack** and **Applies when** in the index and **Rule** and **Applies when** in the pack README.
4. Write the first rule as a Markdown file in the pack's folder, starting with frontmatter: `title`, `applies_when` (a list of the cases where it applies) and optional `tags`. Then what to do, how to check it and the evidence for it. Register the pack with a relative link in the index, and offer a `[[packs]]` entry in `.solo/config.toml` when the project declares its packs.
5. Resolve the new directory and pointers before writing. Verify the pack appears once in the index and each rule link resolves within the pack. Run `solo packs --files <a matching path>` and `--files <an unrelated path>`: the rule appears for the first and not the second.
6. To refresh a pack whose rules have no frontmatter, add it from each rule's `# Title` and `## When it applies` text, or its README row's Applies when. Show the frontmatter per file first and write it once the user agrees; `solo packs` reads such rules from their headings until then.

For example, an Expo project's index can link **Expo routing** to `expo-routing/README.md`, scoped to route paths, deep links or auth redirects. That pack can link **Verify cold links** to `verify-cold-links.md`, scoped to an auth-gated route move or redirect change. The rule might require testing the old and new URL from a cold launch and link to the regression test or accepted fix.

## Scaffold or refresh project guidance

1. Find the repository's agent instructions, coding standards and review docs, including scoped guidance. Check which reviewers it actually uses from their configuration or PR history. Read the relevant tests, lint rules and CI. Record the history range and any access or coverage limits.
2. Build the case for each rule from accepted review fixes, corrective commits, documented solutions and rules already in the instructions. Count each PR or standalone change as one incident, however many bot comments repeat it. Give each proposed rule a source link or commit. Leave a rule out when it has no evidence or a check already covers it. Take review severity and findings to suppress from the team's demonstrated review decisions.
3. To scaffold, draft missing guidance at its documented location, or use root `CODING_STANDARDS.md` and `REVIEW.md` when there is none. If the project's checks limit top-level files, use `docs/coding-standards.md` and `docs/review.md`. Keep code conventions in the standards and review behavior in the review guidance. Leave existing docs intact. When the repo has no `docs/domain.md`, offer to seed one from the schema, core types and routes, in the glossary shape `solo-model` writes, with the evidence for each term, previewed before writing.
4. Add a short pointer in the main instructions saying when each new doc applies. Wire confirmed reviewer configs through their documented pointer or include mechanism when supported, and skip unused reviewers. If instructions are generated, update their owning source only when that change is in scope.
5. To refresh, work in the existing files. Find the commits that last changed the rules and examine the evidence since. Review old rules as well as new candidates: a new check may supersede a rule, a removed feature may make it obsolete, and accepted fixes may show it needs revision. Cite each addition, revision or retirement, and offer the `docs/domain.md` seed when the repo has none.
6. Show a short preview grouped by file with its changes and evidence. Record no change when the guidance still fits. Verify final pointer targets and confirm unrelated instructions and uncovered sections were preserved.

## Match reality

1. Run `solo docs-check`, adding `--one-sentence-per-line` when the project keeps one sentence per line. It reports backticked paths that don't exist, including paths into a top-level folder a commit deleted, relative links and `#anchors` that don't resolve, `run <script>` commands missing from `package.json`, and retired Solo names, each with its file and line. Fix each one, or say why it stays.
2. Read each reported and nearby path in context. A path can exist and still be the wrong one, such as `tests/capture.test.ts` in a section about `actor/`.
3. Read AGENTS.md, CLAUDE.md, README and docs against the code, one claim at a time:
   - Status claims such as "X is future work", "not built yet" or "planned". Search the code and recent merged PRs, and rewrite the claim to what is true now.
   - Lists that claim to be complete, such as connectors, API routes, settings, callbacks or commands. Compare each with its source in the code, adding what's missing and removing what's gone.
   - Facts copied from the repository or service that owns them, such as runner names, versions, limits or another repo's settings. Replace them with a link to the owner.
   - The same fact stated in two places. Keep it where it belongs and point to it from the other.
4. Cite the code, commit or PR behind each change. In Claude Code, `/doctor prompt-audit` gives a second reading of AGENTS.md and CLAUDE.md for outdated wording, missing files or commands, and contradictions ([Audit your instruction files](https://code.claude.com/docs/en/memory#audit-your-instruction-files)).

## Rules

Other skills read packs and standards through `references/project-guidance.md` from the loaded plugin root. Keep what this skill writes findable by that procedure.

`solo COMMAND` means `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" COMMAND`. When a plugin path in this skill isn't absolute, follow `references/helper-launcher.md` from the loaded plugin root.

## Red flags

- Leaves a "still open" or "planned" status in a plan or ROADMAP for work that already landed (0.36.0).
- Leaves a count or "complete list" claim that no longer matches the repo (0.36.0).
- Takes a clean `docs-check` as proof the docs match the repo and skips the claim-by-claim read (0.40.2).

## Rationalizations

| What the agent tells itself | What's true |
| --- | --- |
| "The ROADMAP is current." | One ROADMAP item had landed days earlier while the plan still treated it as open. Search the code and merged PRs. |
| "The doc already says it." | A README said three hooks when four events were wired. Compare each list with its source. |

## Resolve context problems

- **Too little evidence for a rule:** report the gap instead of filling a template with generic rules.
- **No reliable history boundary for a refresh:** use the history available and say what it covers. Incomplete history alone is no reason to retire a rule.
- **Evidence for a claim is unclear:** leave the claim as it is and say so in the report.
- **A path resolves outside the checkout or through a symlink:** stop before writing, as step 1 says.

## Done when

- [ ] The requested packs, standards or review docs exist or are refreshed.
- [ ] Every new pointer resolves.
- [ ] A matching task finds them and an unrelated one skips them.
- [ ] For a preview, the user has the intended files and their evidence, and nothing was written.
