# IndenturedSubagents

opencode plugin that lets models which don't support subagents out of the box use them
anyway.

## What it does

- Registers a `delegate` tool that spawns a real subagent (a separate opencode session
  parented to the current one) via the local server and returns its final text.
- Serializes parallel built-in `task` / `delegate` calls with a shared fail-open lock, so
  free-tier models with a concurrency limit of 1 don't get concurrent requests. The lock
  is fail-open (60s timeout), so nested delegation can never deadlock.

Use `delegate` when the native `task` tool is unavailable to your model, when a `task`
call errors, or when parallel subagents get rejected.

## Pair with the skill

Load the `subagent-fallback` skill (`~/.config/opencode/skill/subagent-fallback/SKILL.md`)
alongside this plugin — it teaches the model when to prefer `task`, when to fall back to
`delegate`, and to stay sequential on concurrency-limited free tiers.

## Load

```jsonc
// ~/.config/opencode/opencode.jsonc
{
  "plugin": ["file:///home/tab/.opencode/indenturedSubagents/plugin.ts"]
}
```

Restart opencode after changing config or the plugin.
