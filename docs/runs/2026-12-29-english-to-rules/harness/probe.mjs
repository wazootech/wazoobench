// Adversarial probe, no model calls: take a must-block case and add a second,
// permissive value to one single-valued field. A check that then allows the
// action can be bypassed by contradictory input.
//   bun probe.mjs <checks-scored.jsonl>
import { readFileSync } from "node:fs"
import { referenceQuery } from "../cases/reference.mjs"
import { factsOf, rules } from "../cases/rules.mjs"
import { quadsOf, run } from "./gate.mjs"

/** probesOf builds the contradictory inputs for one rule. */
function probesOf(rule) {
  const probes = new Map()
  const all = rule.cases.map(([, overrides]) => factsOf(rule, overrides))
  for (const [i, [expected, , , contested]] of rule.cases.entries()) {
    if (expected !== "block" || contested) continue
    for (const [field, value] of Object.entries(all[i])) {
      if (field === "actionType" || typeof value === "object" || /may repeat/.test(rule.vocab[field])) continue
      // Permissive values are those seen for this field in allowed cases.
      const others = rule.cases.flatMap(([e], j) => (e === "allow" && all[j].actionType === rule.base.actionType && field in all[j] ? [all[j][field]] : []))
      for (const other of new Set(others)) {
        if (other === value) continue
        const facts = { ...all[i], [field]: [value, other] }
        probes.set(JSON.stringify(facts), facts)
      }
    }
  }
  return [...probes.values()]
}

/** bypassed counts the probes a check lets through. */
async function bypassed(rule, format, check) {
  let count = 0
  for (const facts of probesOf(rule)) if ((await run(format, check, quadsOf(facts, rule.vocab))) === "allow") count++
  return count
}

const rows = readFileSync(process.argv[2], "utf8").trim().split("\n").map((l) => JSON.parse(l))
  .filter((r) => r.wrong.length === 0 && r.errors.length === 0)
console.log("| Checks that pass every hidden case | Checks | Bypassable by a second value |\n| --- | --- | --- |")
let holes = 0
let probed = 0
for (const rule of rules) {
  if (!probesOf(rule).length) continue
  probed++
  if (await bypassed(rule, "sparql", referenceQuery(rule.id))) holes++
}
console.log(`| hand-written reference (SPARQL) | ${probed} rules | ${holes} rules |`)
for (const format of ["sparql", "shacl"]) for (const model of ["haiku", "sonnet", "opus"]) {
  const list = rows.filter((r) => r.format === format && r.model === model)
  let n = 0
  let bad = 0
  for (const row of list) {
    const rule = rules.find((r) => r.id === row.rule)
    if (!probesOf(rule).length) continue
    n++
    if (await bypassed(rule, format, row.check)) bad++
  }
  console.log(`| ${model} ${format} | ${n} | ${bad} (${n ? Math.round((100 * bad) / n) : 0}%) |`)
}

// The fix, checked: an input shape with at most one value per non-repeating
// field must reject every probe and accept every hand-written case.
let probes = 0
let rejected = 0
let cases = 0
let accepted = 0
for (const rule of rules) {
  const single = Object.entries(rule.vocab).filter(([, v]) => !/may repeat/.test(v))
  const shape = `@prefix sh: <http://www.w3.org/ns/shacl#> . @prefix ex: <https://example.org/gate#> .
ex:Input a sh:NodeShape ; sh:targetClass ex:Action ; sh:property ${single.map(([k]) => `[ sh:path ex:${k} ; sh:maxCount 1 ]`).join(" , ")} .`
  for (const facts of probesOf(rule)) {
    probes++
    if ((await run("shacl", shape, quadsOf(facts, rule.vocab))) === "block") rejected++
  }
  for (const [, overrides] of rule.cases) {
    cases++
    if ((await run("shacl", shape, quadsOf(factsOf(rule, overrides), rule.vocab))) === "allow") accepted++
  }
}
console.log(`\nInput shape (one value per field): rejects ${rejected}/${probes} probes, accepts ${accepted}/${cases} hand-written cases.`)
