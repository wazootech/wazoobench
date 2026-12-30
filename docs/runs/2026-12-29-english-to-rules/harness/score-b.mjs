// Scores extracted facts: the reference check decides over them, and the
// decision is compared with the one over the gold facts.
//   bun score-b.mjs <facts.jsonl> <scored.jsonl>
import { readFileSync, writeFileSync } from "node:fs"
import { actions } from "../cases/actions.mjs"
import { referenceQuery } from "../cases/reference.mjs"
import { rules } from "../cases/rules.mjs"
import { quadsOf, runSparql } from "./gate.mjs"

const norm = (v) => JSON.stringify([v].flat().map((x) => (typeof x === "object" && x
  ? JSON.stringify(Object.entries(x).sort().map(([k, y]) => [k, String(y).toLowerCase()]))
  : String(x).toLowerCase())).sort())

const decide = (rule, facts) => runSparql(referenceQuery(rule.id), quadsOf(facts, rule.vocab))

if (process.argv[2] === "--gold") {
  const counts = { allow: 0, block: 0 }
  for (const [rule, , gold] of actions) counts[await decide(rules.find((r) => r.id === rule), gold)]++
  console.log(actions.length, "actions", counts)
  process.exit(0)
}

const [input, output] = process.argv.slice(2)
const rows = readFileSync(input, "utf8").trim().split("\n").map((l) => JSON.parse(l))
for (const row of rows) {
  const rule = rules.find((r) => r.id === row.rule)
  const gold = actions[row.action][2]
  row.expected = await decide(rule, gold)
  try {
    const facts = Object.fromEntries(Object.entries(row.facts).filter(([k, v]) => k in rule.vocab && v !== null))
    row.got = await decide(rule, facts)
    row.invented = Object.keys(facts).filter((k) => !(k in gold))
    row.missed = Object.keys(gold).filter((k) => !(k in facts))
    row.different = Object.keys(gold).filter((k) => k in facts && norm(gold[k]) !== norm(facts[k]))
  } catch (error) {
    row.got = "error"
    row.message = String(error.message).slice(0, 160)
  }
}
writeFileSync(output, rows.map((r) => JSON.stringify(r)).join("\n") + "\n")
console.log(`scored ${rows.length} extractions`)
