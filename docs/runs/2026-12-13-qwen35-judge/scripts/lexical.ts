import { readFileSync } from "node:fs"
const repo = process.argv[2]
const { consolidateSimilar } = await import(`${repo}/src/dream.ts`)
const pairs = JSON.parse(readFileSync(`${repo}/test/fixtures/merge-pairs/pairs.json`, "utf-8")).pairs
const item = (key: string, text: string) => ({ key, text, evidence: [], support: 1, claimTypes: [] })
const out: Record<string, boolean> = {}
for (const p of pairs) out[p.id] = consolidateSimilar([item("a", p.a), item("b", p.b)]).length === 1
console.log(JSON.stringify(out))
