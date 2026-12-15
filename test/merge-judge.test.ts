import { afterAll, describe, expect, test } from "bun:test"
import { answerMargin, judgePrompt, judgeWithOllama, tuneCutoff } from "@/merge-judge"

describe("answerMargin", () => {
  test("sums every spelling of each answer and subtracts", () => {
    const m = answerMargin([
      { token: "SAME", logprob: Math.log(0.5) },
      { token: " Same", logprob: Math.log(0.1) },
      { token: "DIFF", logprob: Math.log(0.2) },
      { token: "YES", logprob: Math.log(0.2) },
    ])
    expect(m).toBeCloseTo(Math.log(0.6 / 0.2), 6)
  })

  test("a missing side floors at -30", () => {
    expect(answerMargin([{ token: "SAME", logprob: -1 }])).toBe(29)
    expect(answerMargin([])).toBe(0)
  })
})

describe("tuneCutoff", () => {
  test("picks the cutoff with the best F1", () => {
    // merges sit at 5 and 6; a non-merge at 5.5 costs one false positive either way.
    expect(tuneCutoff([3, 4, 5, 5.5, 6], [false, false, true, false, true])).toBe(5)
  })

  test("prefers the lowest cutoff on ties", () => {
    // cut 1: 2 tp, 2 fp; cut 4: 1 tp, 1 fn. Both give F1 2/3.
    expect(tuneCutoff([1, 2, 3, 4], [true, false, false, true])).toBe(1)
  })
})

describe("judgeWithOllama", () => {
  const seen: Record<string, unknown>[] = []
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      seen.push((await req.json()) as Record<string, unknown>)
      return Response.json({
        response: "SAME",
        logprobs: [{ top_logprobs: [{ token: "SAME", logprob: -0.1 }, { token: "DIFF", logprob: -2.4 }] }],
      })
    },
  })
  afterAll(() => server.stop())

  test("turns thinking off, caps the answer, asks for logprobs, and reads the margin", async () => {
    const v = await judgeWithOllama("qwen3.5:0.8b", "Use UTC.", "Store times in UTC.", `http://127.0.0.1:${server.port}`)
    expect(v.saidSame).toBe(true)
    expect(v.margin).toBeCloseTo(2.3, 6)
    const body = seen[0]
    expect(body.think).toBe(false)
    expect(body.logprobs).toBe(true)
    expect((body.options as { num_predict: number }).num_predict).toBeLessThanOrEqual(8)
    expect(body.prompt).toBe(judgePrompt("Use UTC.", "Store times in UTC."))
  })
})
