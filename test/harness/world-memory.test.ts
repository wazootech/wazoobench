/**
 * The memory arm: a train-only world, queried through the published Worlds tools.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import type { SqliteWorldsSdk } from "@wazootech/worlds-sqlite"
import type { Claim } from "@/extraction"
import { createGraphClient } from "@/graph"
import { runAgent } from "@/harness/agent-loop"
import { type AgentTool, bashTool, recallTools, runTool } from "@/harness/agent-tools"
import { MEMORY_PROMPT } from "@/harness/prompts"
import type { Provider, ToolCall, ToolResult, ToolSpec } from "@/harness/providers"
import { openWorld } from "@/harness/world-memory"
import type { IngestState } from "@/state"
import { buildWorld, trainOnly } from "@/train-world"

const PREFIXES = "PREFIX schema: <https://schema.org/> PREFIX wazoo: <https://schema.wazoo.dev/>"

function claim(trajId: string, claimText: string): Claim {
  return {
    id: `urn:claim:${trajId}`,
    type: "fact",
    subject: "vulture cache",
    claimText,
    action: "",
    object: "",
    speaker: "assistant",
    trajId,
    turn: 1,
    outcome: "PASS",
    extractor: "fallback",
  }
}

const run = (trajId: string) => ({ trajId, path: `${trajId}.json`, outcome: "PASS", eventCount: 1, lineCount: 1 })
const all: IngestState = {
  claims: [claim("t0001", "The vulture cache lives in a pickle file"), claim("t0002", "HELD OUT ANSWER about vulture")],
  trajectories: [run("t0001"), run("t0002")],
}

const dir = mkdtempSync(path.join(tmpdir(), "wb-world-"))
const trainDb = path.join(dir, "train.db")
let world: SqliteWorldsSdk
let tools: AgentTool[]

beforeAll(async () => {
  await buildWorld(trainOnly(all, ["t0001"]), trainDb)
  world = await openWorld(trainDb, "t0002")
  tools = await recallTools(world)
})
afterAll(() => world.close())

/** scripted is a provider that makes the given calls, then answers. */
function scripted(calls: ToolCall[]) {
  const seen = { system: "", tools: [] as ToolSpec[], results: [] as ToolResult[] }
  const usage = { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 }
  const queue = calls.map((call) => ({ text: "", calls: [call], usage, stop: "tool_use" }))
  const provider: Provider = {
    name: "scripted",
    model: "none",
    start: (system, _instruction, specs) => void Object.assign(seen, { system, tools: specs }),
    step: () => Promise.resolve(queue.shift() ?? { text: "done", calls: [], usage, stop: "end_turn" }),
    addToolResults: (results) => void seen.results.push(...results),
    preflight: () => Promise.resolve({ ok: true, detail: "" }),
    transcript: () => [],
  }
  return { provider, seen }
}

describe("train-only world", () => {
  test("leaves out held-out claims and runs", async () => {
    expect(trainOnly(all, ["t0001"])).toEqual({ claims: [all.claims[0]!], trajectories: [run("t0001")] })
    const found = await runTool(tools, "searchWorld", { query: "vulture" })
    expect(found.output).toContain("pickle file")
    expect(found.output).not.toContain("HELD OUT")
  })

  test("refuses to build with no claims", async () => {
    await expect(buildWorld(trainOnly(all, []), path.join(dir, "none.db"))).rejects.toThrow("no training claims")
  })

  test("opening refuses an empty world", async () => {
    const empty = path.join(dir, "empty.db")
    const client = await createGraphClient({ dbPath: empty })
    client.close()
    await expect(openWorld(empty, "t0002")).rejects.toThrow("has no claims")
  })

  test("opening refuses a missing world without creating it, and one that holds the task's own run", async () => {
    const missing = path.join(dir, "missing.db")
    await expect(openWorld(missing, "t0002")).rejects.toThrow("bun run world")
    expect(existsSync(missing)).toBe(false)
    await expect(openWorld(trainDb, "t0001")).rejects.toThrow("the task under test")
  })
})

describe("recall tools", () => {
  test("offers the published read-only tools with their schemas", () => {
    expect(tools.map((t) => t.name)).toEqual(["searchWorld", "executeSparql"])
    expect(tools[0]!.inputSchema).toMatchObject({ type: "object", required: ["query"] })
  })

  test("answers SPARQL, and refuses a write", async () => {
    const query = `${PREFIXES} SELECT ?text WHERE { ?c a wazoo:Memory ; schema:text ?text }`
    const read = await runTool(tools, "executeSparql", { query })
    expect(read.exitCode).toBe(0)
    expect(read.output).toContain("pickle file")
    const write = await runTool(tools, "executeSparql", { query: "INSERT DATA { <urn:a> <urn:b> <urn:c> }" })
    expect(write.exitCode).toBe(1)
    const after = await runTool(tools, "executeSparql", { query: "ASK { <urn:a> <urn:b> <urn:c> }" })
    expect(after.output).toContain("false")
  })

  test("bad input, a failed query and an unknown tool come back as errors", async () => {
    expect((await runTool(tools, "searchWorld", {})).output).toStartWith("invalid input")
    expect((await runTool(tools, "searchWorld", { query: "x", topK: 101 })).exitCode).toBe(1)
    expect((await runTool(tools, "executeSparql", { query: "SELECT nonsense" })).exitCode).toBe(1)
    expect((await runTool([bashTool(dir)], "searchWorld", { query: "x" })).output).toBe(
      "unknown tool searchWorld; use bash",
    )
  })
})

describe("the arms", () => {
  const search = { id: "a", name: "searchWorld", arguments: { query: "vulture" } }

  test("memory: the agent gets the tools and prompt, and its queries are recorded", async () => {
    const { provider, seen } = scripted([search, { id: "b", name: "bash", arguments: { command: "echo hi" } }])
    const result = await runAgent("task", dir, provider, { memoryTools: tools })
    expect(seen.tools.map((t) => t.name)).toEqual(["bash", "searchWorld", "executeSparql"])
    expect(seen.system).toContain(MEMORY_PROMPT)
    expect(seen.results[0]!.output).toContain("pickle file")
    expect(result.memory_calls).toEqual([
      { tool: "searchWorld", input: { query: "vulture" }, ok: true, output_chars: seen.results[0]!.output.length },
    ])
    expect(result.bash_outputs.map((b) => b.command)).toEqual(["echo hi"])
  })

  test("control: only bash, and no mention of memory", async () => {
    const { provider, seen } = scripted([search])
    const result = await runAgent("task", dir, provider, {})
    expect(seen.tools.map((t) => t.name)).toEqual(["bash"])
    expect(seen.system.toLowerCase()).not.toContain("memory")
    expect(seen.results[0]!.exitCode).toBe(1)
    expect(result.memory_calls).toEqual([])
  })
})
