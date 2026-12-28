---
title: Model names live only in the tier table
applies_when:
  - Editing skills, references, docs or helper code that start a reviewer or name a model
  - Changing src/helper/project/models.ts or scripts/workflows/review-change.js
tags: [models, review, skills, helper]
---

# Model names live only in the tier table

Hosts retire models often, so a model ID written anywhere else goes stale without anyone noticing. Flag any model ID or family name (a Claude, GPT or Gemini model, or a word like `flash`) outside `TIER_TABLE` in `src/helper/project/models.ts`, tests and their fixtures, and the changelog.

- Skills and references tell agents to run `solo models` and pass what it returns, never a literal name.
- `review_tier` and `deep_review_tier` name tiers. A host pin overrides only the standard review selection. Codex and Antigravity keep a pin unverified when the model list is unavailable and fall back to the tier when the list omits it.
- The deep-review workflow takes its models as inputs; its fallbacks are Claude Code aliases, which always resolve to the newest model.

## How to check

`grep -rnE "gpt-[0-9]|gemini-[0-9]|claude-(opus|sonnet|haiku)|\"flash\"" plugins docs src` finds no hits outside `src/helper/project/models.ts`.
