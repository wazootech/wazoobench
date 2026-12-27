/** Counts what one hosted world costs, and checks that every setup gives the same answers. Local only. */
import { rmSync } from "node:fs"
import { at, loadHistory, subset, toFacts } from "./facts"
import { openFiles, writeFiles } from "./files"
import { QUERIES, SEARCH } from "./queries"
import { callApi, IMPORT_FACTS, openApi, openLocal, type Store } from "./stores"

const base = "http://127.0.0.1:9787"
const size = Number(process.argv[2] ?? 1000)
const snapshot = subset(at(loadHistory(), new Date().toISOString()), size)
const facts = toFacts(snapshot)
const rows = async () => (await fetch(`${base}/__rows`)).json()

const created = await (await fetch(`${base}/worlds`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"displayName":"placement"}' })).json()
const api = { base, world: created.worldId ?? created.id ?? created.name }
await rows()
for (let i = 0; i < facts.length; i += IMPORT_FACTS)
  await callApi(api, "/import", { method: "POST", body: JSON.stringify({ data: facts.slice(i, i + IMPORT_FACTS).join("\n"), contentType: "application/n-quads" }) })
console.log({ size, facts: facts.length, bytes: facts.join("\n").length, import: await rows() })

const file = `.local/placement/check-${size}.sqlite`
for (const suffix of ["", "-wal", "-shm"]) rmSync(file + suffix, { force: true })
const { sdk, store } = await openLocal(file)
await sdk.import({ source: { kind: "serialized", data: facts.join("\n"), contentType: "application/n-quads" } })
await writeFiles(`.local/placement/files-${size}`, snapshot)
const stores: Record<string, Store> = { sqlite: store, api: openApi(api), files: openFiles(`.local/placement/files-${size}`) }

for (const [name, query] of Object.entries(QUERIES)) {
  const answers = await Promise.all(Object.values(stores).map((s) => s.query(name, query).then((a) => a.join("\n"), (e) => `ERROR ${e.message}`)))
  const same = answers.every((a) => a === answers[0])
  console.log(name, same ? "same" : "DIFFERENT", answers.map((a) => (a.startsWith("ERROR") ? a : a.split("\n").filter(Boolean).length)), await rows())
}
for (const [name, s] of Object.entries(stores)) console.log("search", name, await s.search(SEARCH), await rows())
await callApi(api, "/export?format=application%2Fn-quads")
console.log("export", await rows())
