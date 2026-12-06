---
title: A new settings key raises the template version
applies_when:
  - Adding or renaming a key in KEYS in src/helper/settings/config.ts
  - Editing plugins/sidecut-solo/assets/settings/config.template.toml
tags: [settings, template, helper]
---

# A new settings key raises the template version

Users only hear about a new key through `new_settings`, which lists keys newer than their file's template version. A key added without a newer version arrives silently, as `plans_dir` and `commit_style` once did.

- Give the key a `KEY_ARRIVALS` entry with the next template version and the release it ships in; `TEMPLATE_VERSION` follows the newest entry.
- Update the template's first line to that version and add the key, commented, with its default.
- When a template line changes, add the old line to `PREVIOUS_TEMPLATE_LINES` in `src/helper/settings/settings-file.ts` so a rebuild replaces it.

## How to check

`tests/helpers/models.test.ts` fails when a key has no arrival entry or the template's version line differs from `TEMPLATE_VERSION`.
