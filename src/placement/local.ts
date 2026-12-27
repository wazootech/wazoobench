/** Times the setups that need no network: a SQLite file, plain files, and the Worlds API on this machine. */
import { mkdirSync, writeFileSync } from "node:fs"
import { $ } from "bun"
import { at, copies, loadHistory, subset, toFacts, type Snapshot } from "./facts"
import { openFiles, writeFiles } from "./files"
import { buildLocal, time, timeQueries, transferSize } from "./measure"
import { callApi, IMPORT_FACTS, openApi, openLocal } from "./stores"

const LOCAL_API = process.env.LOCAL_WORLDS_API
const size = Number(process.argv[2] ?? 3000)
const rounds = Number(process.argv[3] ?? 30)
const dir = ".local/placement"
const now = at(loadHistory(), process.env.PLACEMENT_DATE ?? "2026-12-27T00:00:00Z")
const all = toFacts(now).length
const snapshot: Snapshot = size <= all ? subset(now, size) : copies(now, Math.round(size / all))
const facts = toFacts(snapshot)
mkdirSync(`${dir}/results`, { recursive: true })

const path = `${dir}/world-${size}.sqlite`
const built = await buildLocal(path, facts)
const [openMs, { store }] = await time(() => openLocal(path))
const local = await timeQueries(store, rounds)
store.close()

await writeFiles(`${dir}/files-${size}`, snapshot)
const files = await timeQueries(openFiles(`${dir}/files-${size}`), Math.min(rounds, 10), local.answers)
const [gitCloneMs] = await time(() => $`rm -rf clone-${size} && git clone -q --no-local files-${size} clone-${size}`.cwd(dir).quiet())

let api
if (LOCAL_API && facts.length <= 14_500) {
  const headers = { "Content-Type": "application/json" }
  const { id } = await (await fetch(`${LOCAL_API}/worlds`, { method: "POST", headers, body: '{"displayName":"placement"}' })).json()
  const target = { base: LOCAL_API, world: id }
  for (let i = 0; i < facts.length; i += IMPORT_FACTS) {
    const data = facts.slice(i, i + IMPORT_FACTS).join("\n")
    await callApi(target, "/import", { method: "POST", body: JSON.stringify({ data, contentType: "application/n-quads" }) })
  }
  // The API takes 120 requests a minute, also on this machine.
  api = (await timeQueries(openApi(target), 10, local.answers, 550)).timings
}
const result = { size, facts: facts.length, transfer: transferSize(snapshot), build: built, openMs, gitCloneMs, sqlite: local.timings, files: files.timings, api }
writeFileSync(`${dir}/results/local-${size}.json`, JSON.stringify(result, null, 2))
console.log(JSON.stringify(result))
