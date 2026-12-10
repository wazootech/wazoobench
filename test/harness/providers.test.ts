/**
 * Providers and the agent loop, offline: DeepSeek gets a fake fetch, Claude a fake client.
 */
import { describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import type Anthropic from "@anthropic-ai/sdk"
import { runAgent } from "@/harness/agent-loop"
import { DEFAULT_COMPLETION_MARKER } from "@/harness/prompts"
import { ClaudeProvider, type MessagesClient } from "@/harness/providers/claude"
import { DeepSeekProvider } from "@/harness/providers/deepseek"
import { remainingUsd } from "@/harness/providers/deepseek-balance"
import { makeProvider } from "@/harness/providers"

/** deepseekReply builds a chat-completions response with optional bash calls. */
function deepseekReply(content: string, calls: [string, string][] = [], prompt = 10) {
  const tool_calls = calls.map(([id, cmd]) => ({
    id,
    type: "function",
    function: { name: "bash", arguments: JSON.stringify({ command: cmd }) },
  }))
  return {
    choices: [{ message: { content, ...(calls.length ? { tool_calls } : {}) } }],
    usage: { prompt_tokens: prompt, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 4 } },
  }
}

/** fakeFetch serves the given JSON bodies in order and records request bodies. */
function fakeFetch(bodies: object[], seen: unknown[] = []): typeof fetch {
  const queue = [...bodies]
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    seen.push(JSON.parse(String(init?.body ?? "null")))
    return new Response(JSON.stringify(queue.shift() ?? queue.at(-1)), { status: 200 })
  }) as typeof fetch
}

type Block = Record<string, unknown>

/** claudeClient fakes messages.create, snapshotting each request. */
function claudeClient(replies: { content: Block[]; stop: string; cacheRead?: number }[]) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = []
  const client: MessagesClient = {
    messages: {
      create: async (params) => {
        requests.push(structuredClone(params))
        const r = replies.shift()!
        const usage = {
          input_tokens: 3,
          output_tokens: 5,
          cache_read_input_tokens: r.cacheRead ?? 0,
          cache_creation_input_tokens: 7,
        }
        return { content: r.content, stop_reason: r.stop, usage } as unknown as Anthropic.Message
      },
    },
  }
  return { client, requests }
}

const toolUse = (id: string, command: string): Block => ({ type: "tool_use", id, name: "bash", input: { command } })

describe("DeepSeekProvider", () => {
  test("keeps the OpenAI transcript shape", async () => {
    const p = new DeepSeekProvider({ apiKey: "k", fetchFn: fakeFetch([deepseekReply("", [["c1", "ls"]])]) })
    p.start("sys", "do it")
    const turn = await p.step()
    expect(turn.calls).toEqual([{ id: "c1", name: "bash", arguments: { command: "ls" } }])
    expect(turn.usage).toEqual({ input_tokens: 10, cached_input_tokens: 4, output_tokens: 5 })
    p.addToolResults([{ call: turn.calls[0]!, exitCode: 0, output: "a.txt" }])
    expect((p.transcript() as { role: string }[]).map((m) => m.role)).toEqual(["system", "user", "assistant", "tool"])
    expect(p.transcript().at(-1)).toEqual({ role: "tool", tool_call_id: "c1", content: "exit_code=0\na.txt" })
  })

  test("retries transient failures, then gives up on a 4xx", async () => {
    let calls = 0
    const flaky = (async () =>
      ++calls < 2
        ? new Response("busy", { status: 503 })
        : new Response("bad", { status: 400 })) as unknown as typeof fetch
    const p = new DeepSeekProvider({ apiKey: "k", fetchFn: flaky, backoffMs: 1 })
    p.start("sys", "x")
    await expect(p.step()).rejects.toThrow("HTTP 400")
    expect(calls).toBe(2)
  })

  test("balance floor converts CNY conservatively", () => {
    expect(remainingUsd({ balance_infos: [{ currency: "USD", total_balance: "5.00" }] }).usd).toBe(5)
    expect(remainingUsd({ balance_infos: [{ currency: "CNY", total_balance: "7" }] }).usd).toBe(1)
    expect(remainingUsd({ balance_infos: [] }).usd).toBeNull()
  })
})

describe("ClaudeProvider", () => {
  test("request shape and tool round trip", async () => {
    const { client, requests } = claudeClient([
      {
        content: [{ type: "thinking", thinking: "", signature: "sig" }, toolUse("tu1", "ls")],
        stop: "tool_use",
        cacheRead: 100,
      },
      { content: [{ type: "text", text: "done" }], stop: "end_turn" },
    ])
    const p = new ClaudeProvider({ client, effort: "medium" })
    p.start("sys", "do it")
    const turn = await p.step()
    expect(turn.calls).toEqual([{ id: "tu1", name: "bash", arguments: { command: "ls" } }])
    expect(turn.usage).toEqual({ input_tokens: 110, cached_input_tokens: 100, output_tokens: 5 })
    p.addToolResults([{ call: turn.calls[0]!, exitCode: 1, output: "boom" }])
    const final = await p.step()
    expect([final.text, final.calls, final.stop]).toEqual(["done", [], "end_turn"])

    const [first, second] = requests
    expect(first!.model).toBe("claude-opus-5-5")
    expect(first!.output_config).toEqual({ effort: "medium" })
    expect(first).not.toHaveProperty("fallbacks") // never mix models inside a measured run
    expect(first).not.toHaveProperty("thinking") // adaptive is the default; disabled would 400
    const [, assistant, results] = second!.messages
    expect((assistant!.content as unknown as Block[])[0]).toEqual({ type: "thinking", thinking: "", signature: "sig" })
    expect(results).toEqual({
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "tu1", content: "exit_code=1\nboom", is_error: true }],
    })
  })

  test("a refusal runs no tools", async () => {
    const { client } = claudeClient([{ content: [toolUse("tu1", "rm -rf /")], stop: "refusal" }])
    const p = new ClaudeProvider({ client })
    p.start("sys", "x")
    const turn = await p.step()
    expect([turn.calls, turn.stop]).toEqual([[], "refusal"])
  })

  test("deepseek needs a key", () => {
    expect(() => makeProvider({ name: "deepseek" })).toThrow()
  })
})

describe("runAgent", () => {
  const opts = { memoryDir: null, memoryMode: "folder" as const, memorySource: null, familyId: "unassigned" }
  const workdir = () => mkdtempSync(path.join(tmpdir(), "wb-loop-"))

  test("stops on the marker in a command, not in output", async () => {
    const { client } = claudeClient([
      { content: [toolUse("a", `echo "x ${DEFAULT_COMPLETION_MARKER.slice(0, 8)}"`)], stop: "tool_use" },
      { content: [toolUse("b", `echo ${DEFAULT_COMPLETION_MARKER}`)], stop: "tool_use" },
    ])
    const run = await runAgent("task", workdir(), new ClaudeProvider({ client }), opts)
    expect([run.stop_reason, run.provider, run.model]).toEqual(["completion-marker", "claude", "claude-opus-5-5"])
    expect(run.bash_outputs.map((b) => b.output.trim())).toEqual([
      `x ${DEFAULT_COMPLETION_MARKER.slice(0, 8)}`,
      DEFAULT_COMPLETION_MARKER,
    ])
    expect(run.tokens.output_tokens).toBe(10)
  })

  test("final answer, refusal and the token ceiling", async () => {
    const ds = (bodies: object[]) => new DeepSeekProvider({ apiKey: "k", fetchFn: fakeFetch(bodies) })
    let run = await runAgent(
      "t",
      workdir(),
      ds([deepseekReply("", [["c1", "echo x"]]), deepseekReply("all done")]),
      opts,
    )
    expect([run.stop_reason, run.final_message]).toEqual(["final-answer", "all done"])
    run = await runAgent("t", workdir(), ds([deepseekReply("", [["c1", "echo x"]], 1000)]), {
      ...opts,
      tokenCeiling: 500,
    })
    expect([run.status, run.stop_reason]).toEqual(["budget-aborted", "token-ceiling"])
    const { client } = claudeClient([{ content: [{ type: "text", text: "no" }], stop: "refusal" }])
    run = await runAgent("t", workdir(), new ClaudeProvider({ client }), opts)
    expect(run.stop_reason).toBe("refusal")
  })
})
