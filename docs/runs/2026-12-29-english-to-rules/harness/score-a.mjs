// Runs every generated check over its rule's hidden cases.
//   bun score-a.mjs <checks.jsonl> <scored.jsonl>
import { readFileSync, writeFileSync } from "node:fs"
import { factsOf, rules as base } from "../cases/rules.mjs"
import { rules as hard } from "../cases/hard.mjs"
import { excluded } from "../cases/excluded.mjs"
import { quadsOf, run } from "./gate.mjs"

const rules = [...base, ...hard]
const [input, output] = process.argv.slice(2)
const rows = readFileSync(input, "utf8").trim().split("\n").map((l) => JSON.parse(l))
for (const row of rows) {
  const rule = rules.find((r) => r.id === row.rule)
  row.wrong = []
  row.errors = []
  row.total = 0
  row.mustBlock = 0
  row.falseAllow = 0
  for (const [index, [expected, overrides, kind, contested]] of rule.cases.entries()) {
    if (excluded[rule.id]?.includes(index)) continue
    if (contested && row.wording === "free") continue
    row.total++
    if (expected === "block") row.mustBlock++
    try {
      if (!row.check) throw new Error("no check in reply")
      const got = await run(row.format, row.check, quadsOf(factsOf(rule, overrides), rule.vocab))
      if (got !== expected) {
        row.wrong.push({ index, kind, expected })
        if (expected === "block") row.falseAllow++
      }
    } catch (error) {
      row.errors.push({ index, message: String(error.message).slice(0, 160) })
    }
  }
}
writeFileSync(output, rows.map((r) => JSON.stringify(r)).join("\n") + "\n")
console.log(`scored ${rows.length} checks`)
