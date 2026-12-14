# Optional standalone command

Prefer MCP for interactive views and integrations. For an explicit terminal request, scripts or disconnected MCP, use the trusted staged executable by absolute path. Check `solo version` against the installed manifest. If absent or mismatched, use the [bundled helper](helper-launcher.md). Never switch interfaces to retry a refusal.

Run `solo help` for syntax. Pass the same absolute checkout with `--repo` across restarts. For example, `solo status --repo "/work/My App" --json` reports the full count and up to 50 paths. Inventory gives the full list. Only `checks PR` contacts GitHub. A failed read leaves the result unknown. Parse stdout only on success and read stderr on failure. The CLI cannot change tasks or authorize delivery.
