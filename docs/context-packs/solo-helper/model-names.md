---
title: Model names live only in the tier table
applies_when:
  - Editing skills, references, docs or helper code that start a reviewer or name a model
  - Changing src/helper/settings/models.ts or scripts/workflows/review-change.js
tags: [models, review, skills, helper]
---

# Model names live only in the tier table

Hosts retire models often, so a model ID written anywhere else goes stale without anyone noticing. Flag any model ID or family name (a Claude, GPT or Gemini model, or a word like `flash`) outside `TIER_TABLE` in `src/helper/settings/models.ts`, tests and their fixtures, and the changelog.

- Skills and references tell agents to run `solo models` and pass what it returns, never a literal name.
- Settings name a tier (`review_tier`, `deep_review_tier`); a pin is the user's own choice and is checked against the host's live list.
- The deep-review workflow takes its models as inputs; its fallbacks are Claude Code aliases, which always resolve to the newest model.

## How to check

`grep -rnE "gpt-[0-9]|gemini-[0-9]|claude-(opus|sonnet|haiku)|\"flash\"" plugins docs src` finds no hits outside `src/helper/settings/models.ts`.
