/**
 * The runner CLI end to end, against local fake DeepSeek and Anthropic servers
 * (no real API calls): pre-flight, agent loop, verifier, scrubbed result file.
 */
import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { buildWorld } from "@/train-world"

const RUNNER = path.join(import.meta.dir, "..", "..", "src", "harness", "runner.ts")
/** LEAK is a fake key-shaped env line, built at runtime so secret scanners don't flag the test itself. */
const LEAK = `DEEPSEEK_API_KEY=sk-${"x".repeat(24)}`

/** queue serves the given bodies in order, repeating the last. */
function queue<T>(items: T[]): () => T {
  let i = 0
  return () => items[Math.min(i++, items.length - 1)]!
}

const deepseekTurns = queue([
  {
    choices: [
      {
        message: {
          content: "",
          tool_calls: [
            { id: "c1", function: { name: "bash", arguments: JSON.stringify({ command: `echo ${LEAK}` }) } },
          ],
        },
      },
    ],
  },
  { choices: [{ message: { content: "hello there, all done" } }] },
])
const deepseek = Bun.serve({
  port: 0,
  fetch: async (req) => {
    const url = new URL(req.url)
    if (url.pathname === "/user/balance")
      return Response.json({ balance_infos: [{ currency: "USD", total_balance: "5.00" }] })
    return Response.json({ ...deepseekTurns(), usage: { prompt_tokens: 10, completion_tokens: 5 } })
  },
})

const claudeTurns = queue([
  {
    content: [{ type: "tool_use", id: "tu1", name: "bash", input: { command: `echo ${LEAK}` } }],
    stop_reason: "tool_use",
  },
  { content: [{ type: "text", text: "hello there, all done" }], stop_reason: "end_turn" },
])
const claudeRequests: Record<string, unknown>[] = []
const anthropic = Bun.serve({
  port: 0,
  fetch: async (req) => {
    claudeRequests.push((await req.json()) as Record<string, unknown>)
    const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
    return Response.json({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      stop_sequence: null,
      usage,
      ...claudeTurns(),
    })
  },
})

afterAll(() => {
  deepseek.stop(true)
  anthropic.stop(true)
})

/** runRunner writes a one-check task spec, runs the CLI, and returns its exit code and result. */
async function runRunner(provider: string, apiBase: string, env: Record<string, string>, memory?: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "wb-e2e-"))
  const task = path.join(dir, "t9999-hello.json")
  const spec = {
    trajId: "t9999",
    prompt: "say hello",
    verifier: { type: "chat-message-check", checks: [{ name: "greets", spec: 'says "hello there"' }] },
  }
  writeFileSync(task, JSON.stringify(spec))
  const out = path.join(dir, "result.json")
  const args = [
    "--task",
    task,
    "--arm",
    memory ? "memory" : "control",
    ...(memory ? ["--memory", memory] : []),
    "--workdir",
    path.join(dir, "wd"),
    "--out",
    out,
    "--provider",
    provider,
    "--api-base",
    apiBase,
  ]
  const proc = Bun.spawn([process.execPath, RUNNER, ...args], {
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  })
  const code = await proc.exited
  const stderr = await new Response(proc.stderr).text()
  return { code, stderr, result: code === 0 ? (JSON.parse(readFileSync(out, "utf8")) as Record<string, unknown>) : {} }
}

describe("runner CLI", () => {
  test("deepseek: pre-flight, loop, verifier, scrubbed result", async () => {
    const { code, stderr, result } = await runRunner("deepseek", deepseek.url.href, { DEEPSEEK_API_KEY: "test-key" })
    expect(stderr).not.toContain("aborting")
    expect(code).toBe(0)
    expect(result).toMatchObject({
      taskId: "t9999",
      passed: true,
      status: "completed",
      stop_reason: "final-answer",
      provider: "deepseek",
    })
    expect(JSON.stringify(result)).not.toContain("x".repeat(24))
  })

  test("claude: same flow through the Anthropic SDK", async () => {
    const { code, result } = await runRunner("claude", anthropic.url.href.replace(/\/$/, ""), {
      ANTHROPIC_API_KEY: "test-key",
    })
    expect(code).toBe(0)
    expect(result).toMatchObject({ passed: true, provider: "claude", model: "claude-opus-5-5", effort: "high" })
    expect(JSON.stringify(result)).not.toContain("x".repeat(24))
    expect(claudeRequests[0]).toMatchObject({ output_config: { effort: "high" }, cache_control: { type: "ephemeral" } })
  })

  /** worldWith builds a world with one claim, from the given run. */
  async function worldWith(trajId: string): Promise<string> {
    const db = path.join(mkdtempSync(path.join(tmpdir(), "wb-e2e-world-")), "world.db")
    const run = { trajId, path: "", outcome: "PASS", eventCount: 1, lineCount: 1 }
    const claim = { type: "fact", subject: "s", claimText: "c", speaker: "user", turn: 1, outcome: "PASS" } as const
    await buildWorld({ claims: [{ ...claim, id: "urn:c", trajId, extractor: "fallback" }], trajectories: [run] }, db)
    return db
  }

  test("memory arm: the model is offered the Worlds tools", async () => {
    claudeRequests.length = 0
    const base = anthropic.url.href.replace(/\/$/, "")
    const { code, result } = await runRunner("claude", base, { ANTHROPIC_API_KEY: "k" }, await worldWith("t0001"))
    expect([code, result.arm, result.memory_calls]).toEqual([0, "memory", []])
    const offered = claudeRequests[0]!.tools as { name: string }[]
    expect(offered.map((t) => t.name)).toEqual(["bash", "searchWorld", "executeSparql"])
  })

  test("memory arm: a world that holds the task's own run stops before any call", async () => {
    claudeRequests.length = 0
    const base = anthropic.url.href.replace(/\/$/, "")
    const { code, stderr } = await runRunner("claude", base, { ANTHROPIC_API_KEY: "k" }, await worldWith("t9999"))
    expect([code, claudeRequests.length]).toEqual([2, 0])
    expect(stderr).toContain("the task under test")
  })

  test("deepseek without a key exits 2 before any call", async () => {
    const { code, stderr } = await runRunner("deepseek", deepseek.url.href, { DEEPSEEK_API_KEY: "" })
    expect(code).toBe(2)
    expect(stderr).toContain("DEEPSEEK_API_KEY is required")
  })
})
