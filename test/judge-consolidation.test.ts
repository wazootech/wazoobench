import { describe, expect, test } from "bun:test"
import { candidatePairs, consolidateByVerdicts, pairKey, parseVerdicts } from "../src/judge-consolidation"
import { parseArgs } from "../src/memory-index"

const item = (key: string, text: string, trajId: string) => ({
  key,
  text,
  evidence: [{ trajId, turn: 1, outcome: "FAIL" as const }],
  support: 1,
  claimTypes: ["fact" as const],
})

describe("judge consolidation", () => {
  test("pairKey ignores order", () => {
    expect(pairKey("a", "b")).toBe(pairKey("b", "a"))
    expect(pairKey("a", "b")).not.toBe(pairKey("a", "c"))
  })

  test("candidatePairs keeps only pairs above the overlap floor", () => {
    const items = [
      item("a", "Run pytest with the verbose flag enabled", "t1"),
      item("b", "Run pytest with verbose output enabled", "t2"),
      item("c", "Use UTC timestamps in logs", "t3"),
    ]
    const pairs = candidatePairs(items, 0.3)
    expect(pairs.map((p) => [p.a, p.b])).toEqual([[items[0].text, items[1].text]])
  })

  test("merges only SAME verdicts, keeps the shorter phrasing, unions provenance", () => {
    const long = "A library call stops with a runtime error whenever its input list has no entries."
    const short = "Guard empty input before Word2Vec."
    const other = "Use UTC timestamps."
    const verdicts = parseVerdicts(
      JSON.stringify({ [pairKey(long, short)]: "same", [pairKey(long, other)]: "different" })
    )
    const { items, merges } = consolidateByVerdicts(
      [item("a", long, "t0643"), item("b", short, "t0212"), item("c", other, "t0001")],
      verdicts
    )
    expect(items.map((i) => i.text)).toEqual([short, other])
    expect(items[0].support).toBe(2)
    expect(merges).toEqual([{ kept: long, absorbed: short }])
  })

  test("pairs with no verdict stay separate", () => {
    const { items } = consolidateByVerdicts([item("a", "x one", "t1"), item("b", "x two", "t2")], new Map())
    expect(items).toHaveLength(2)
  })

  test("--judge-verdicts is optional", () => {
    expect(parseArgs(["dream"]).judgeVerdicts).toBeUndefined()
    expect(parseArgs(["dream", "--judge-verdicts", "v.json"]).judgeVerdicts).toBe("v.json")
  })
})
