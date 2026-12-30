// Cross-checks the harder cases against their reference checks. No model calls.
import { rules } from "../cases/hard.mjs"
import { factsOf } from "../cases/rules.mjs"
import { quadsOf, runSparql } from "./gate.mjs"

let bad = 0
let total = 0
for (const rule of rules) {
  const query = `PREFIX ex: <https://example.org/gate#> PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>\nASK {\n${rule.ref}\n}`
  for (const [index, [expected, overrides]] of rule.cases.entries()) {
    total++
    const got = await runSparql(query, quadsOf(factsOf(rule, overrides), rule.vocab))
    if (got !== expected) {
      bad++
      console.log(rule.id, index, "expected", expected, "got", got, JSON.stringify(overrides))
    }
  }
}
console.log(`${rules.length} rules, ${total} cases, ${bad} disagreements`)
