#!/usr/bin/env bun
/**
 * Builds the train-only memory twice, without and with the judge pass, and reports
 * what the judge changed. No agent runs, no spend.
 *
 *   bun run scripts/judge-ab.ts --claims <state>/claims.json \
 *     --verdicts .local/judge/verdicts.json --out .local/judge/ab
 *
 * Writes <out>/control and <out>/judge memory folders plus <out>/merges.json.
 * Claim text comes from a gated corpus: keep --out under the gitignored .local/.
 */
import { dataPath } from "../src/data-dir"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { buildDreamReport, type ClaimBinding } from "../src/dream"
import { exportMemory } from "../src/export"
import type { Claim } from "../src/extraction"
import { consolidateByVerdicts, parseVerdicts, type JudgeMerge } from "../src/judge-consolidation"

const { values } = parseArgs({
  options: {
    claims: { type: "string" },
    split: { type: "string", default: dataPath("docs", "data-split.json") },
    verdicts: { type: "string" },
    out: { type: "string" },
  },
})
if (!values.claims || !values.verdicts || !values.out) {
  throw new Error("usage: --claims <claims.json> --verdicts <verdicts.json> --out <dir>")
}
const train = new Set((JSON.parse(await readFile(values.split!, "utf-8")) as { train: string[] }).train)
const claims = (JSON.parse(await readFile(values.claims, "utf-8")) as { claims: Claim[] }).claims.filter((c) =>
  train.has(c.trajId)
)
const bindings: ClaimBinding[] = claims
const verdicts = parseVerdicts(await readFile(values.verdicts, "utf-8"))

const control = buildDreamReport(bindings)
const judged = buildDreamReport(bindings)
const merges: (JudgeMerge & { kind: string })[] = []
for (const kind of ["taskRules", "userPreferences", "environmentFacts"] as const) {
  const out = consolidateByVerdicts(judged[kind], verdicts)
  console.log(`${kind}: ${control[kind].length} -> ${out.items.length}`)
  judged[kind] = out.items
  merges.push(...out.merges.map((m) => ({ ...m, kind })))
}
judged.stats.judgeMerges = merges.length

await mkdir(values.out, { recursive: true })
for (const [name, report] of [["control", control], ["judge", judged]] as const) {
  const { report: validation, files } = await exportMemory(report, join(values.out, name), { claims })
  console.log(`${name}: ${files.length} files, ${validation.total_bytes} bytes, sha ${validation.memory_sha256}`)
}
await writeFile(join(values.out, "merges.json"), JSON.stringify(merges, null, 1))
console.log(`${merges.length} judge merges -> ${join(values.out, "merges.json")}`)
