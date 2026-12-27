/** Creates a world on a local Worlds API and fills it with the frozen facts. */
import { readFileSync, writeFileSync } from "node:fs"
import { callApi, IMPORT_FACTS } from "@/placement/stores"
import { frozenFacts, RUN, sha256 } from "./snapshot"

const base = process.env.WORLDS_API ?? "http://127.0.0.1:9931"
if (!["127.0.0.1", "localhost"].includes(new URL(base).hostname)) throw new Error("local only")
const facts = frozenFacts()
const frozen = JSON.parse(readFileSync(`${RUN}/tasks.json`, "utf8"))
if (sha256(facts) !== frozen.sha256) throw new Error("the facts differ from the frozen ones")

const headers = { "Content-Type": "application/json" }
const { id } = await (await fetch(`${base}/worlds`, { method: "POST", headers, body: '{"displayName":"agent-placement"}' })).json()
const api = { base, world: id }
for (let i = 0; i < facts.length; i += IMPORT_FACTS) {
  const data = facts.slice(i, i + IMPORT_FACTS).join("\n")
  await callApi(api, "/import", { method: "POST", body: JSON.stringify({ data, contentType: "application/n-quads" }) })
}
const { text } = await callApi(api, "/export?format=application%2Fn-quads")
const exported = text.split("\n").filter(Boolean).length
if (exported !== facts.length) throw new Error(`the world holds ${exported} facts, not ${facts.length}`)
writeFileSync(".local/agent-placement-world.json", JSON.stringify(api))
console.log({ world: id, facts: exported })
