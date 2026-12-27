/**
 * Loads one world on a Worlds API, times it one request at a time, and copies it back.
 * WORLD_ID names an empty world. WORLD_TOKEN_FILE holds its token, which is never printed.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { at, loadHistory, subset, toFacts } from "./facts"
import { buildLocal, percentile, time, timeQueries } from "./measure"
import { callApi, IMPORT_FACTS, openApi, openLocal } from "./stores"

/** The API takes 120 requests a minute. */
const PAUSE_MS = 550
const { WORLD_ID, WORLD_TOKEN_FILE, WORLDS_API = "https://data.wazoo.dev" } = process.env
if (!WORLD_ID) throw new Error("set WORLD_ID")
const size = Number(process.argv[2] ?? 3000)
const rounds = Number(process.argv[3] ?? 10)
const token = WORLD_TOKEN_FILE ? readFileSync(WORLD_TOKEN_FILE, "utf8").trim() : undefined
const api = { base: WORLDS_API, world: WORLD_ID, token }
const facts = toFacts(subset(at(loadHistory(), process.env.PLACEMENT_DATE ?? "2026-12-27T00:00:00Z"), size))
const EXPORT = "/export?format=application%2Fn-quads"
const lines = (text: string) => text.split("\n").filter(Boolean).toSorted()

const before = lines((await callApi(api, EXPORT)).text)
if (before.length && !process.env.LOADED) throw new Error(`the world already holds ${before.length} facts`)
let importMs = 0
if (!before.length) {
  for (let i = 0; i < facts.length; i += IMPORT_FACTS) {
    const body = JSON.stringify({ data: facts.slice(i, i + IMPORT_FACTS).join("\n"), contentType: "application/n-quads" })
    importMs += (await time(() => callApi(api, "/import", { method: "POST", body })))[0]
  }
}

const path = `.local/placement/hosted-expected-${size}.sqlite`
await buildLocal(path, facts)
const { store } = await openLocal(path)
const expected = (await timeQueries(store, 1)).answers
store.close()

const health: number[] = []
for (let i = 0; i < 20; i++) {
  health.push((await time(() => fetch(`${WORLDS_API}/health`).then((r) => r.text())))[0])
  await Bun.sleep(PAUSE_MS)
}
const queries = (await timeQueries(openApi(api), rounds, expected, PAUSE_MS)).timings

const clones: number[] = []
let copy = ""
for (let i = 0; i < 5; i++) {
  const [ms, { text }] = await time(() => callApi(api, EXPORT))
  clones.push(ms)
  copy = text
  await Bun.sleep(PAUSE_MS)
}
// Moving it back: the copy has to build the same world, with the same answers.
const copied = lines(copy)
const build = await buildLocal(`.local/placement/hosted-copy-${size}.sqlite`, copied)
const { store: copyStore } = await openLocal(`.local/placement/hosted-copy-${size}.sqlite`)
await timeQueries(copyStore, 1, expected)
copyStore.close()

const result = {
  size, facts: facts.length, exported: copied.length, importMs: Math.round(importMs),
  healthMs: { median: percentile(health, 0.5), p95: percentile(health, 0.95) },
  clone: { exportMs: percentile(clones, 0.5), importMs: build.importMs, bytes: Buffer.byteLength(copy) },
  queries,
}
mkdirSync(".local/placement/results", { recursive: true })
const name = new URL(WORLDS_API).hostname === "data.wazoo.dev" ? "hosted" : "rehearsal"
writeFileSync(`.local/placement/results/${name}-${size}.json`, JSON.stringify(result, null, 2))
console.log(JSON.stringify(result))
