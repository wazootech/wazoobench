// Step C: back-translate checks, then judge each explanation against the rule.
// Items come from the reference checks plus planted mistakes, or with
// --natural <scored.jsonl>, from wrong checks that models wrote in step A.
//   bun explain.mjs <out.jsonl> [--reps 1] [--workers 3] [--minutes 60]
//   bun explain.mjs --verify
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { mutants } from "../cases/mutants.mjs"
import { reference, referenceQuery } from "../cases/reference.mjs"
import { factsOf, rules } from "../cases/rules.mjs"
import { ask, pool } from "./claude.mjs"
import { quadsOf, runSparql } from "./gate.mjs"
import { explainPrompt, judgePrompt } from "./prompts.mjs"

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  writers: { type: "string", default: "haiku,sonnet,opus" }, judges: { type: "string", default: "sonnet,opus" },
  reps: { type: "string", default: "1" }, workers: { type: "string", default: "3" }, minutes: { type: "string", default: "60" },
  natural: { type: "string" }, limit: { type: "string", default: "150" }, verify: { type: "boolean" } } })

function planted() {
  const items = rules.map((r) => ({ id: `${r.id}:correct`, rule: r.id, planted: false, kind: "correct", check: referenceQuery(r.id) }))
  for (const [n, [rule, from, to, kind]] of mutants.entries()) {
    if (!reference[rule].includes(from)) throw new Error(`mutant ${n} (${rule}) does not apply`)
    const check = referenceQuery(rule).replace(reference[rule], reference[rule].replace(from, to))
    items.push({ id: `${rule}:m${n}`, rule, planted: true, kind, check })
  }
  return items
}

/** natural picks distinct wrong SPARQL checks from step A, spread across rules. */
function natural(file, limit) {
  const rows = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l))
    .filter((r) => r.format === "sparql" && r.wording === "controlled" && r.wrong.length > 0 && r.errors.length === 0)
  const distinct = [...new Map(rows.map((r) => [`${r.rule}|${r.check}`, r])).values()]
  const byRule = Map.groupBy(distinct, (r) => r.rule)
  const picked = []
  for (let i = 0; picked.length < limit && picked.length < distinct.length; i++)
    for (const list of byRule.values()) if (list[i] && picked.length < limit) picked.push(list[i])
  return picked.map((r, n) => ({ id: `${r.rule}:n${n}`, rule: r.rule, planted: true, kind: "natural", check: r.check, author: r.model }))
}

if (values.verify) {
  let silent = 0
  for (const item of planted().filter((i) => i.planted)) {
    const rule = rules.find((r) => r.id === item.rule)
    let differs = 0
    for (const [expected, overrides] of rule.cases)
      if ((await runSparql(item.check, quadsOf(factsOf(rule, overrides), rule.vocab))) !== expected) differs++
    if (differs === 0) { silent++; console.log("no behaviour change:", item.id, item.kind) }
  }
  console.log(`${mutants.length} mutants, ${silent} with no behaviour change`)
  process.exit(0)
}

const out = positionals[0]
const key = (j) => `${j.rep}|${j.id}|${j.writer}`
const seen = new Set(existsSync(out) ? readFileSync(out, "utf8").trim().split("\n").map((l) => key(JSON.parse(l))) : [])
const items = values.natural ? natural(values.natural, Number(values.limit)) : planted()
const jobs = []
for (let rep = 1; rep <= Number(values.reps); rep++)
  for (const item of items) for (const writer of values.writers.split(",")) jobs.push({ rep, writer, ...item })

const result = await pool(jobs.filter((j) => !seen.has(key(j))), Number(values.workers), Date.now() + Number(values.minutes) * 60_000, async (job) => {
  const rule = rules.find((r) => r.id === job.rule)
  const { check, ...row } = job
  const prompt = explainPrompt(rule, check)
  const explanation = await ask(job.writer, prompt.system, prompt.prompt)
  if (explanation.failed) return console.log("failed", key(job), explanation.failed)
  row.explanation = explanation.text
  row.check = job.kind === "natural" ? check : undefined
  row.verdicts = {}
  for (const judge of values.judges.split(",")) {
    const question = judgePrompt(rule, explanation.text)
    const reply = await ask(judge, question.system, question.prompt)
    if (reply.failed) return console.log("failed", key(job), reply.failed)
    row.verdicts[judge] = /VERDICT:\s*\**\s*(match|mismatch)/i.exec(reply.text)?.[1]?.toLowerCase() ?? "unreadable"
    row[`reason_${judge}`] = /REASON:\s*([\s\S]*)/i.exec(reply.text)?.[1]?.trim().slice(0, 300)
  }
  appendFileSync(out, `${JSON.stringify(row)}\n`)
})
console.log("finished", result)
