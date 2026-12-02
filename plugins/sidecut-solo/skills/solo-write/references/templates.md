# Homepage and listing copy templates

Use these shapes for homepage and listing copy. For READMEs and technical docs, follow README and technical doc shape in [SKILL.md](../SKILL.md) and write directly from the code instead.

Fill each slot with facts from the product's own repo. The examples below are for an invented tool, Preflight, that checks a branch before release. They show the shape; never reuse their wording.

## Core habits

1. **Say what it is before what it does.** Open with a plain category noun the reader already knows ("the release check", "a CLI and library"), not a vague claim.
2. **Make the reader the subject.** Use verbs they already do rather than stacking what the software does internally.
3. **One fact per sentence.** Stop instead of joining three or four clauses with commas and colons.
4. **Name the bad default, then the change.** Use the reader's frustration in their own words ("You tag the release, then the build breaks.").
5. **Machinery goes last.** Save implementation words (`worktree`, `MCP`, `manifest`, `CI`, `trace`, `harness`, `orchestration`, `pipeline`, `workflow`, `lifecycle`) and vanity counts (tests, PRs, skills, tools) for later on the page, after the reader knows what the tool does for them.
6. **Take a stance.** Open with a point of view the reader can agree or disagree with ("A release should never surprise the person who cut it.").
7. **Show the prompt the reader would type.** Real lowercase requests or before-and-after lines sell faster than describing mechanics.
8. **Rhythm and a wink.** Use a short contrast pair once or twice a page ("Tag less. Ship more."), never in every section.
9. **Fail the competitor-swap test and rewrite.** Avoid generic stats, job-title blocks and boilerplate that could sit unchanged on a competitor's site. "Trusted by teams worldwide" fails; "Finds the broken check before you tag" passes.

## 1. Homepage hero

Choose one shape:

- **Thesis shape** (good for a multi-product site or methodology): state the stance as the headline, add two or three short sentences on why it is true, then show what you built about it.

  ```text
  A release should never surprise the person who cut it.
  Most release failures were visible an hour earlier. Nobody looked, because looking meant six tabs. We built the one look.
  ```

- **Category shape:**
  - **Headline** (at most 8 words): `The [category] for [who]` or `[Thing it does], [the twist]`. Plain nouns only ("The release check for one-person teams").
  - **Line 2** (one or two sentences): `[Verb the reader does] [their real tools], and [what they get back]. [The surprising convenience].` ("Point it at a branch, and see every check that would fail. It runs on your laptop, before you push.")
  - **One action:** one install command or download button, not three.

Watch for: headlines that name only the company or stack three jobs in a row. Ask whether someone hearing only the headline can tell what the thing is.

## 2. Product section

For one product on a multi-product page:

- **Name and status pill:** a two- or three-word status ("Open source", "Opens with v2").
- **Headline** (at most 8 words): what changes for the reader, never a slogan.
- **Body** (at most two sentences): the bad default, then what the product does as a scene with real tools ("You ask for X. Normally Y. With this, Z.").
- **Up to two labelled lines:** `**Bold label.** One plain sentence.`
- **Proof:** a screenshot or worked example, plus one install action.

Every section on the page must open differently (a question, a scene, a bad default, a command). Check each section's first move so no two match.

## 3. Feature blurb

```markdown
### Plain title, 2 to 4 words

[Reader verb] [object], and [result]. [Optional: where else it works.]
```

```markdown
### Branch check

Point at a branch, and see every check that would fail. Works offline.
```

Use a noun phrase for the title, not a slogan. Stop after two sentences; if a blurb needs a third, split it into two features.

## 4. How it works

Pick either shape:

- **Three-step shape:**
  1. "Use your agent normally": the reader changes nothing.
  2. Where the tool steps in, and what the reader sees.
  3. What flows back, plus one line on the effort saved ("No copy-pasting, no retyping.").
- **Story shape:** four or five short paragraphs in time order led by time words ("It starts when…", "Once…", "After you've…", "Next…"), ending with one line on how little the reader has to do. ("It starts when you ask for a release. Once the branch is clean, Preflight runs every check. After you've read the one red line, you fix it. Next, it tags. You typed one sentence.")

## 5. Why it exists

Numbered problems phrased the way a user complains:

1. **"The build broke after I tagged"**
   - **The problem:** two sentences naming the bad default.
   - **The fix:** what changes and which feature or skill handles it, plus a short `BEFORE` and `AFTER` line where it clarifies the difference.

## 6. Example prompts

Two or three real requests in fenced code blocks, written the way the reader actually types: lowercase, impatient, specific. Put each prompt right after the feature it demonstrates, grounded in what the product really does.

```text
check this branch before i tag 2.1
```

## 7. Closing line

One line with a touch of personality, followed immediately by the install command or main action ("Your next release deserves one boring minute.").

## 8. Status

State coming-soon items, previews or caveats once, as a two- or three-word pill ("Developer preview") or a single plain sentence. Never apologize in captions for earlier names or explain in prose why something is not out yet.
