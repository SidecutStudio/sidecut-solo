# Repository context

Start here when changing this plugin. [AGENTS.md](../AGENTS.md) owns commands and delivery rules; the linked sources own implementation details.

| Area | Source of truth |
| --- | --- |
| Public use and settings | [README](../README.md), [usage](usage.md) |
| Domain and terminology | [Domain](domain.md), [approved terminology rules](terms.json) |
| Repository architecture | [Module map](module-map.md) |
| Rules selected by changed files | [Context packs](context-packs/README.md) |
| Installed skills and references | [Plugin directory](../plugins/sidecut-solo/) |
| Package and version | [Release process](../RELEASING.md), [package.json](../package.json) |
| Authoring voice | [VOICE](../VOICE.md) |
| Delivery helper and gates | [Helper source](../src/helper/), [specification](specification.md) |
| MCP server and hooks | [Server](../src/server/), [hooks](../plugins/sidecut-solo/hooks/) |
| Verification | [Tests](../tests/), [CI](../.github/workflows/check.yml) |

Read the narrow source and relevant context pack before edits. Keep released artifacts and generated files tied to their inputs. The repo's rules are not authorization to publish or change a user's host settings.
