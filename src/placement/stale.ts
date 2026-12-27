/** Replays the projects' history: how often does a copy of a given age give another answer than the live world? */
import { mkdirSync, writeFileSync } from "node:fs"
import { at, loadHistory, toFacts } from "./facts"
import { QUERIES } from "./queries"
import { openLocal } from "./stores"

const HOUR = 3_600_000
const AGES = { "1 hour": HOUR, "1 day": 24 * HOUR, "1 week": 168 * HOUR }
const days = Number(process.argv[2] ?? 21)
const end = Date.parse(process.env.PLACEMENT_DATE ?? "2026-12-27T00:00:00Z")
const history = loadHistory()
const known = new Map<number, Promise<Record<string, string>>>()

/** answersAt builds the world as it was, and asks everything. */
function answersAt(moment: number): Promise<Record<string, string>> {
  const cached = known.get(moment)
  if (cached) return cached
  const answers = (async () => {
    const facts = toFacts(at(history, new Date(moment).toISOString()))
    const { sdk, store } = await openLocal(":memory:")
    await sdk.import({ source: { kind: "serialized", data: facts.join("\n"), contentType: "application/n-quads" } })
    const found: Record<string, string> = {}
    for (const [name, query] of Object.entries(QUERIES)) found[name] = JSON.stringify(await store.query(name, query))
    store.close()
    return found
  })()
  known.set(moment, answers)
  return answers
}

const changed: Record<string, Record<string, number>> = {}
let samples = 0
for (let day = 0; day < days; day++) {
  // 20:00 UTC, in the middle of a working day in California.
  const moment = end - 4 * HOUR - day * 24 * HOUR
  const live = await answersAt(moment)
  samples++
  for (const [age, ms] of Object.entries(AGES)) {
    const old = await answersAt(moment - ms)
    for (const name of Object.keys(QUERIES)) {
      const counts = (changed[age] ??= {})
      counts[name] = (counts[name] ?? 0) + (old[name] === live[name] ? 0 : 1)
    }
  }
}
const share = Object.fromEntries(
  Object.entries(changed).map(([age, counts]) => {
    const total = Object.values(counts).reduce((a, b) => a + b, 0)
    return [age, { differing: total / (samples * Object.keys(QUERIES).length), perQuery: counts }]
  }),
)
mkdirSync(".local/placement/results", { recursive: true })
writeFileSync(".local/placement/results/stale.json", JSON.stringify({ samples, share }, null, 2))
console.log(JSON.stringify({ samples, share }, null, 1))
