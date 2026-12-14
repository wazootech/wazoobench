import { describe, expect, test } from "bun:test"
import { type Band, type MiningItem, norm, pairId, sampleCandidatePairs, seededRandom, shuffle } from "@/pair-mining"

/** Items on a circle: the angle between two items sets their cosine, so bands are easy to aim at. */
function circle(n: number, kind: MiningItem["kind"], spread: number) {
  const items: MiningItem[] = []
  const vectors: number[][] = []
  for (let k = 0; k < n; k++) {
    const angle = (k * spread) / n
    items.push({ kind, text: `${kind} claim number ${k}` })
    vectors.push([Math.cos(angle), Math.sin(angle)])
  }
  return { items, vectors }
}

const bands: Band[] = [
  { name: "top", min: 0.9, max: 1.01, quota: 4, heldOut: 1 },
  { name: "mid", min: 0.5, max: 0.9, quota: 4, heldOut: 1 },
  { name: "random", min: 0, max: 0, quota: 2, heldOut: 1, random: true },
]

describe("pair mining", () => {
  const rules = circle(30, "task-rule", Math.PI)
  const prefs = circle(30, "user-preference", Math.PI)
  const items = [...rules.items, ...prefs.items]
  const vectors = [...rules.vectors, ...prefs.vectors]

  test("the same seed gives the same pairs, another seed does not", () => {
    const a = sampleCandidatePairs(items, vectors, { seed: 7, bands })
    expect(sampleCandidatePairs(items, vectors, { seed: 7, bands })).toEqual(a)
    expect(sampleCandidatePairs(items, vectors, { seed: 8, bands })).not.toEqual(a)
  })

  test("fills each band's quota and held-out count, within one kind, each item once", () => {
    const pairs = sampleCandidatePairs(items, vectors, { seed: 1, bands })
    for (const band of bands) {
      const inBand = pairs.filter((p) => p.band === band.name)
      expect(inBand).toHaveLength(band.quota)
      expect(inBand.filter((p) => p.split === "held-out")).toHaveLength(band.heldOut)
      if (!band.random) for (const p of inBand) expect(p.cos >= band.min && p.cos < band.max).toBe(true)
    }
    const texts = pairs.flatMap((p) => [p.a, p.b])
    expect(new Set(texts).size).toBe(texts.length)
    for (const p of pairs) expect(p.a.startsWith(p.kind) && p.b.startsWith(p.kind)).toBe(true)
    expect(new Set(pairs.map((p) => p.id)).size).toBe(pairs.length)
  })

  test("never pairs two copies of the same text", () => {
    const dup: MiningItem[] = [
      { kind: "task-rule", text: "Run tests." },
      { kind: "task-rule", text: "run  TESTS." },
    ]
    expect(sampleCandidatePairs(dup, [[1, 0], [1, 0]], { seed: 1, bands })).toHaveLength(0)
  })

  test("excluded texts never appear, so batches share no claim", () => {
    const first = sampleCandidatePairs(items, vectors, { seed: 1, bands })
    const exclude = new Set(first.flatMap((p) => [norm(p.a), norm(p.b)]))
    const second = sampleCandidatePairs(items, vectors, { seed: 2, bands, exclude })
    expect(second.length).toBeGreaterThan(0)
    for (const p of second) expect(exclude.has(norm(p.a)) || exclude.has(norm(p.b))).toBe(false)
  })

  test("a band short of candidates returns what exists", () => {
    const few = circle(4, "task-rule", 0.1)
    const pairs = sampleCandidatePairs(few.items, few.vectors, { seed: 3, bands })
    expect(pairs.filter((p) => p.band === "top")).toHaveLength(2)
  })

  test("pair ids ignore order, case, and spacing", () => {
    expect(pairId("Use UTC.", "Pin  numpy")).toBe(pairId("pin numpy", "use utc."))
    expect(pairId("a", "b")).toMatch(/^m[0-9a-f]{10}$/)
  })

  test("shuffle keeps every element and is seeded", () => {
    const xs = [1, 2, 3, 4, 5, 6, 7, 8]
    const out = shuffle(xs, seededRandom(42))
    expect([...out].sort()).toEqual(xs)
    expect(shuffle(xs, seededRandom(42))).toEqual(out)
  })
})
