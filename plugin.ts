// IndenturedSubagents - lets models that don't support subagents natively use them anyway.
//
// Registers a `delegate` tool that spawns a real subagent (a separate LLM session
// parented to the current one) via the local opencode server and returns its final
// text. Also serializes parallel built-in `task`/`delegate` calls so free-tier models
// with a concurrency limit of 1 don't get concurrent requests.
//
// The lock is fail-open: if it can't be acquired within LOCK_TIMEOUT_MS (e.g. a nested
// subagent calls delegate again) the call proceeds anyway, so it can never deadlock.
//
// Pair with the `subagent-fallback` skill (see ~/.config/opencode/skill/subagent-fallback).
// Load from config: "file:///home/tab/.opencode/indenturedSubagents/plugin.ts"
import { tool, type Plugin } from "@opencode-ai/plugin"

const LOCK_TIMEOUT_MS = 60_000
let lockHeld = false

async function acquireLock(): Promise<boolean> {
  const start = Date.now()
  while (lockHeld) {
    if (Date.now() - start >= LOCK_TIMEOUT_MS) return false
    await new Promise((r) => setTimeout(r, 100))
  }
  lockHeld = true
  return true
}

function releaseLock(): void {
  lockHeld = false
}

function partsToText(parts: Array<{ type: string; text?: string }> | undefined): string {
  if (!Array.isArray(parts)) return ""
  return parts
    .filter((p) => p.type === "text" && typeof p.text === "string")
    .map((p) => (p as { text: string }).text)
    .join("\n")
}

export default (async ({ client }) => {
  async function runSubagent(agent: string, prompt: string, directory: string | undefined, parentID: string): Promise<string> {
    const created: any = await client.session.create({
      body: { parentID, title: `subagent: ${agent}` },
      query: directory ? { directory } : undefined,
    })
    const sessionID = created?.data?.id
    if (!sessionID) throw new Error(`failed to create subagent session: ${JSON.stringify(created?.error ?? created)}`)

    const res: any = await client.session.prompt({
      path: { id: sessionID },
      query: directory ? { directory } : undefined,
      body: {
        agent,
        parts: [{ type: "text", text: prompt }],
      },
    })

    const info = res?.data?.info
    if (info?.error) {
      return `subagent failed: ${JSON.stringify((info.error as any)?.data ?? info.error)}`
    }
    const text = partsToText(res?.data?.parts)
    return text || "subagent returned no text"
  }

  return {
    tool: {
      delegate: tool({
        description:
          "Run a sub-agent (a separate LLM session) on a research task or subtask and return its final answer. Use this when the native task/subagent tool is unavailable to the current model, when a task call fails, or when parallel subagents get rejected (e.g. free-tier concurrency limits).",
        args: {
          prompt: tool.schema.string().describe("The task or research question to give the subagent."),
          agent: tool.schema.string().optional().describe("Agent to run: general, build, plan, explore, or a custom agent. Defaults to general."),
        },
        async execute(args, ctx) {
          const acquired = await acquireLock()
          try {
            const agent = args.agent ?? "general"
            return await runSubagent(agent, args.prompt, ctx.directory, ctx.sessionID)
          } finally {
            if (acquired) releaseLock()
          }
        },
      }),
    },
    "tool.execute.before": async (input) => {
      if (input.tool === "task") await acquireLock()
    },
    "tool.execute.after": async (input) => {
      if (input.tool === "task") releaseLock()
    },
  }
}) satisfies Plugin
