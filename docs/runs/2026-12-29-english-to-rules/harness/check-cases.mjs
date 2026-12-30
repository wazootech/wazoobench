// Cross-checks hidden cases against the hand-written reference checks. No model calls.
import { factsOf, rules } from "../cases/rules.mjs"
import { referenceQuery } from "../cases/reference.mjs"
import { quadsOf, runSparql } from "./gate.mjs"

let bad = 0
let total = 0
for (const rule of rules) {
  for (const [index, [expected, overrides, kind]] of rule.cases.entries()) {
    total++
    const got = await runSparql(referenceQuery(rule.id), quadsOf(factsOf(rule, overrides), rule.vocab))
    if (got !== expected) {
      bad++
      console.log(rule.id, index, kind, "expected", expected, "got", got, JSON.stringify(overrides))
    }
  }
}
console.log(`${rules.length} rules, ${total} cases, ${bad} disagreements`)
