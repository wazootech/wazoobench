import { describe, expect, test } from "bun:test"
import { dependents } from "@/agent-placement/oracle"
import { covered, summarize } from "@/agent-placement/summary"
import { grade } from "@/agent-placement/tasks"

const manifest = (name: string, ...needs: string[]) => ({ repo: "r", file: "package.json", date: "", name, requires: Object.fromEntries(needs.map((n) => [n, "1"])) })

describe("agent placement", () => {
  test("covered counts parallel waits once", () => {
    expect(covered([[10, 20], [0, 5], [15, 30], [16, 18]])).toBe(25)
    expect(covered([])).toBe(0)
  })

  test("grade ignores order, and uses the last JSON block", () => {
    const expected = [{ repo: "a", items: ["x#1", "y#2"] }, { repo: "b", items: [] }]
    const right = '```json\n[]\n```\n```json\n[{"items":[],"repo":"b"},{"repo":"a","items":["y#2","x#1"]}]\n```'
    expect(grade(right, expected).correct).toBe(true)
  })

  test("grade rejects a missing, an extra, a repeated and an unreadable row", () => {
    const answer = (rows: unknown) => `\`\`\`json\n${JSON.stringify(rows)}\n\`\`\``
    expect(grade(answer([{ n: 1 }]), [{ n: 1 }, { n: 2 }]).missing).toHaveLength(1)
    expect(grade(answer([{ n: 1 }, { n: 2 }]), [{ n: 1 }]).extra).toHaveLength(1)
    expect(grade(answer([{ n: 1 }, { n: 1 }]), [{ n: 1 }]).correct).toBe(false)
    expect(grade("```json\n[{]\n```", [{ n: 1 }]).correct).toBe(false)
  })

  test("dependents follows packages through each other, also in a circle", () => {
    const manifests = [manifest("a", "engine", "b"), manifest("b", "a"), manifest("c", "b"), manifest("d", "other")]
    expect(dependents({ issues: [], manifests }, "engine").sort()).toEqual(["a", "b", "c"])
  })

  test("summarize takes the wait from the log and the tool time from the stream", () => {
    const call = (start: number, ...statuses: number[]) => ({ start, waitMs: 100, statuses, pausedMs: 0, command: "sparql", input: "" })
    const message = (at: number, part: object) => ({ at, event: { type: "message", message: { content: [part] } } })
    const lines = [message(0, { type: "tool_use", id: "1" }), message(300, { type: "tool_result", tool_use_id: "1" })]
    const found = summarize(1000, [call(0, 200), call(50, 429, 200), call(500, 400)], lines)
    expect(found).toMatchObject({ worldWaitMs: 250, worldShare: 0.25, toolMs: 300, questions: 3, failedQuestions: 1, rateLimited: 1, ended: "killed" })
  })
})
