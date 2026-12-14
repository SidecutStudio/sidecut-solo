---
name: solo-review-screens
description: "Reviews rendered screens for concrete design improvements. Use when the user asks about layout, clarity or accessibility of a screen. Not for testing behavior (use solo-test-product) or rewriting its words (use solo-write)."
argument-hint: "[URL, PR, branch or mockup]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" config *)
  - mcp__plugin_sidecut-solo_solo__get_settings
  - mcp__plugin_sidecut-solo_solo__get_user_facing_changes
---

# Review screens

Start project work with `get_settings` as `references/settings.md` from the loaded plugin root says.

Review what people actually see and explain the most useful improvements. Report findings without editing the product.

## Steps

1. Identify the URL, commit, account and fixture data. Prefer a rendered preview or running page over screenshots and inspect the product's design guidance.
2. Gather what is already known about the surface: earlier review findings, open issues, roadmap or plan items and user reports, including notes kept outside the repository. Each one is re-checked and reported as fixed, still open or not reached, never dropped.
3. For a PR, use `get_user_facing_changes` to locate affected surfaces. Review them at the requested head.
4. Use `references/screen-walkthrough.md` from the loaded plugin root for browser setup, viewport and captures. Inspect relevant themes and states. Open a disclosure beside closed neighbors to see how the full layout responds.
5. Keep production read-only. Open safe navigation and disclosure controls, but do not send, save, publish, pay, invite, delete or change settings.
6. Consider first impression, the main job, hierarchy, consistency, words and accessibility. Look beyond the main content to navigation, headers and small print. Check that UI copy uses the words in `docs/domain.md` when the repo has one. Judge each screen with Check the rendered screen below.
7. Collect broad candidate findings before selecting them. Do not invent a quota when the surface is small.
8. Try to disprove every claim cheaply. Test hidden controls, inspect destination code, measure contrast and target sizes and compare neighboring screens.
9. Reload suspicious capture artifacts. Drop disproven claims, narrow partial claims and label consequential findings that cannot be checked.
10. Get a cold second look before the challenge. A read-only verifier (a general subagent started with solo-test-product's verifier prompt) walks the same surfaces, widths and themes with only the URL and the step 2 list, never your findings, and reports what it sees. Its findings stand until disproved.
11. Challenge surprising findings and findings feeding a merge or build. Use a refuter (solo-review-code's refuter prompt) for code claims and a read-only verifier for rendered claims.
12. Pass exact head and file lines for code claims, or URL, width, theme and observation for rendered claims. Permit no new effects during challenge.
13. Classify confirmed findings as Critical, Moderate or Minor.
14. Write the report as Write the report below describes. Start with first impression and plain-language fixes, then provide implementation evidence separately. Use `references/visual-reports.md` from the loaded plugin root for the HTML report while preserving this skill's findings and handoff requirements.

## Check the rendered screen

Use the product's design system and the user's intended task to judge what needs to change.

- Check hierarchy, neighboring states and responsiveness. When overflow is suspected, compare the document's scroll width with its client width and locate the element causing the issue.
- Look for overlap between neighbouring elements, clipped or crowded text, content bleeding out of its frame, misaligned edges and uneven spacing.
- Measure contrast against the rendered background and check touch target size and spacing. Apply the project's accessibility target and the relevant WCAG criterion ([contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)) rather than treating one numerical threshold as universal.
- Check keyboard focus, names and control behavior where they affect access. Use accessibility inspection or an audit alongside direct observation. Test the actual interaction before claiming a user is blocked.
- Compare the reference and implementation in the same viewport, theme and state. A screenshot can support a visual finding. Use a real interaction for claims about hover, focus or touch.
- On visual READMEs and SVGs, inspect both light and dark themes at desktop and phone widths for cramped pill or badge padding, overlapping boxes, wide horizontal diagrams shrinking past legibility, and horizontal table clipping.

## Write the report

Omit empty sections. Use plain language in the owner report and put measurements and code locations in the handoff.

In the owner report:

1. Give the overall impression in one or two sentences.
2. Group findings by usability, layout, consistency, words and accessibility where relevant.
3. For each finding, state what people notice, why it matters, severity and the recommended fix.
4. Describe hierarchy, reading order and phone scrolling with familiar comparisons.
5. Name strengths to preserve and worries checked and ruled out.
6. List each already-known item with its status: fixed, still open or not reached, and say why for the last two.
7. Separate unchecked limitations from confirmed findings.
8. Finish with priority fixes and any open Critical finding.

Avoid token names, file paths and numeric contrast ratios in the owner's explanation. Say too faint to read comfortably when that describes the measured result.

In the implementation handoff, record URL, commit, account or fixture, widths, themes, the known-items list, the cold look and the challenge method. Mark each finding as found by the reviewer or by the cold look. For every retained finding, provide its component and file line, current behavior or measurement and target behavior. Prefer existing design tokens and components. Include affected hover, focus, touch, empty, loading and error states. Specify an observable completion check for every fix.

When sharing a functional verification walk, put its pass, fail, blocked and not-run results before this report. An untried journey is not checked and fine.

An example finding, for "Does the settings page feel cramped on a phone?" on an isolated preview with sample data at 390 and 768 pixels: at 390 pixels, the section heading and preceding help text sit closer together than the labels inside that section, so the heading looks like a continuation of the previous section. Increase the space above the heading using the product's section spacing token. The form stayed readable and every control could be reached, so the finding is about clarity.

## Rules

`solo COMMAND` means `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" COMMAND`. When a plugin path in this skill isn't absolute, follow `references/helper-launcher.md` from the loaded plugin root.

Critical findings prevent the page's main job or exclude users. Moderate findings confuse or slow people; Minor findings improve polish.

A screenshot cannot prove interaction behavior.

Code review remains `solo-review-code`'s job. Name any missing code coverage when reviewing a PR. If requested follow-through depends on a design choice, show the relevant screens before asking. Follow `references/user-input.md` from the loaded plugin root.

When testing the same flow, follow the shared walkthrough and report from `references/screen-walkthrough.md` at the loaded plugin root.

## Red flags

- Hands the verifier the reviewer's findings to confirm instead of asking for a cold look (0.31.0).
- Starts without the surface's known items, or drops one from the report (0.31.0).
- Checks every finding inline itself when the review feeds a merge, a build or a fix decision (0.14.2).
- Writes the report from memory instead of following Write the report (0.14.2).

## Rationalizations

| What the agent tells itself | What's true |
| --- | --- |
| "The verifier can double-check my list." | A verifier handed the findings missed a card-grid gap the user's screenshots had flagged weeks before. |
| "Start fresh." | That same review skipped the method and lost an issue already reported. Every known item gets a status. |
| "Verify and design were both loaded, so I checked as I went." | A consequential review needs the refuter or verifier challenge, or a labelled same-agent pass. |

## Resolve design review problems

- **There is no rendered page, preview or mockup to look at:** say why design was not reviewed instead of critiquing the diff, and name what would let it run.
- **No verifier or refuter can run:** make the cold look and the challenge as separate same-agent passes in a different order, and label each one same-agent.
- **Checking a finding would send, save, publish or change something on production:** leave it unchecked. Mark the finding or known item not reached and say which effect stopped it.

## Done when

- [ ] The report gives first impression, checked findings, strengths and priority fixes.
- [ ] It gives each known item's status.
- [ ] It names coverage limits, the cold look and the challenge method.
- [ ] It names any open Critical finding affecting delivery.
