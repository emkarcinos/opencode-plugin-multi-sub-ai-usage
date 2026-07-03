# opencode-ai-usage-widget

OpenCode usage widget for:

- GitHub Copilot monthly cost from OpenCode SQLite data.
- ChatGPT Codex `/status` limits: weekly and 5h remaining.

The widget renders in the OpenCode TUI sidebar.

```text
Copilot:
  m: $179.74
ChatGPT:
  w: 70% 5h: 0%
```

## Requirements

- OpenCode with `tui.json` plugin support.
- `sqlite3` available on `PATH`.
- `expect` available on `PATH` for driving `codex /status`.
- Codex CLI authenticated.

## Local Install

Clone or copy this repo, then add both plugins.

`~/.config/opencode/opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": ["/absolute/path/to/opencode-ai-usage-widget/src/server.js"]
}
```

`~/.config/opencode/tui.json`:

```json
{
  "$schema": "https://opencode.ai/tui.json",
  "plugin": ["/absolute/path/to/opencode-ai-usage-widget/src/tui.js"]
}
```

Restart OpenCode.

## NPM Package Install

After publishing, use package entrypoints:

`~/.config/opencode/opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": ["opencode-ai-usage-widget"]
}
```

`~/.config/opencode/tui.json`:

```json
{
  "$schema": "https://opencode.ai/tui.json",
  "plugin": ["opencode-ai-usage-widget/tui"]
}
```

## Data

State file defaults to:

`~/.config/opencode/ai-usage.json`

Override with:

`OPENCODE_AI_USAGE_STATE=/path/to/ai-usage.json`

OpenCode database defaults to:

`~/.local/share/opencode/opencode.db`

Override with:

`OPENCODE_DB=/path/to/opencode.db`

## Polling

Defaults:

- Copilot cost: every 30 seconds.
- Codex `/status`: every 5 minutes.

Override:

```sh
OPENCODE_AI_USAGE_COPILOT_INTERVAL_MS=30000
OPENCODE_AI_USAGE_CODEX_INTERVAL_MS=300000
```

## Notes

- Copilot cost comes from OpenCode's local message database, summing current-month assistant messages with provider `github-copilot` or `copilot`.
- Codex status comes from launching `codex --no-alt-screen`, sending `/status`, and parsing `5h limit` and `Weekly limit` lines.
- Claude Code is not tracked. Its local CLI does not expose a machine-readable quota endpoint.
