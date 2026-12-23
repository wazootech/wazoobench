#!/usr/bin/env bun
/**
 * Lists the pairs the opt-in judge pass needs verdicts for: every same-kind pair of
 * train-only dream items (after the lexical pass) above a token-overlap floor, plus
 * each item's nearest embedding neighbours (reworded duplicates share few words).
 * An external judge scores them and writes `{ [key]: "same" | "different" }` for
 * `bun run memory dream --judge-verdicts <file>`. No agent runs, no spend.
 *
 *   bun run scripts/judge-pairs.ts --claims <state>/claims.json --min-overlap 0.2 \
 *     --embedder ollama:nomic-embed-text --neighbors 5 \
 *     --out .local/judge/pairs.json
 *
 * Claim text comes from a gated corpus: keep --out under the gitignored .local/.
 */
import { dataPath } from "../src/data-dir"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { parseArgs } from "node:util"
import { buildDreamReport, type ClaimBinding } from "../src/dream"
import type { Claim } from "../src/extraction"
import { cosine } from "../src/embedding-consolidation"
import { loadEmbedder } from "../src/embedders"
import { candidatePairs, pairKey, type JudgePair } from "../src/judge-consolidation"

const { values } = parseArgs({
  options: {
    claims: { type: "string" },
    split: { type: "string", default: dataPath("docs", "data-split.json") },
    "min-overlap": { type: "string", default: "0.2" },
    embedder: { type: "string" },
    neighbors: { type: "string", default: "5" },
    out: { type: "string" },
  },
})
if (!values.claims || !values.out) throw new Error("usage: --claims <claims.json> --out <pairs.json>")
const train = new Set((JSON.parse(await readFile(values.split!, "utf-8")) as { train: string[] }).train)
const claims = (JSON.parse(await readFile(values.claims, "utf-8")) as { claims: Claim[] }).claims
const bindings: ClaimBinding[] = claims.filter((c) => train.has(c.trajId))
const report = buildDreamReport(bindings)
const floor = Number(values["min-overlap"])
const k = Number(values.neighbors)
const embedder = values.embedder ? await loadEmbedder(values.embedder) : undefined
const pairs: (JudgePair & { kind: string })[] = []
for (const kind of ["taskRules", "userPreferences", "environmentFacts"] as const) {
  const items = report[kind]
  const found = new Map(candidatePairs(items, floor).map((p) => [p.key, p]))
  const lexical = found.size
  if (embedder && items.length > 1) {
    const vectors = await embedder.embed(items.map((i) => i.text))
    vectors.forEach((v, i) => {
      const nearest = vectors
        .map((w, j) => ({ j, score: j === i ? -Infinity : cosine(v, w) }))
        .sort((x, y) => y.score - x.score)
        .slice(0, k)
      for (const { j } of nearest) {
        const key = pairKey(items[i].text, items[j].text)
        if (!found.has(key)) found.set(key, { key, a: items[Math.min(i, j)].text, b: items[Math.max(i, j)].text })
      }
    })
  }
  console.log(`${kind}: ${items.length} items, ${lexical} by overlap >= ${floor}, ${found.size} with neighbours`)
  pairs.push(...[...found.values()].map((p) => ({ ...p, kind })))
}
await mkdir(dirname(values.out), { recursive: true })
await writeFile(values.out, JSON.stringify({ minOverlap: floor, embedder: values.embedder ?? null, neighbors: k, pairs }, null, 1))
console.log(`wrote ${pairs.length} pairs -> ${values.out}`)
