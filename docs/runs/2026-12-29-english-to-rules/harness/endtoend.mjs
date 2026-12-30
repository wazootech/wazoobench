// End to end with no hand-given vocabulary: a model reads the rule, invents the
// facts to record and writes the check; a second call reads each action into
// those facts; the published gate decides. Resumes like the other runners.
//   bun endtoend.mjs <out.jsonl> [--reps 1] [--workers 4] [--minutes 45]
//   bun endtoend.mjs --score <out.jsonl>
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { actions } from "../cases/actions.mjs"
import { referenceQuery } from "../cases/reference.mjs"
import { rules } from "../cases/rules.mjs"
import { ask, pool } from "./claude.mjs"
import { quadsOf, runSparql } from "./gate.mjs"
import { extractPrompt } from "./prompts.mjs"

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  models: { type: "string", default: "haiku,sonnet,opus" }, reps: { type: "string", default: "1" },
  workers: { type: "string", default: "4" }, minutes: { type: "string", default: "45" }, score: { type: "boolean" } } })
const file = positionals[0]
const read = () => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [])

const system = `You set up a gate that approves or blocks actions from one policy rule.
First define the facts the system must record about each proposed action. Then write the check over those facts.
The gate fails closed: if a fact needed to show that the action is allowed is missing, block it. An action the rule does not apply to is allowed.
Include a field actionType (string) and list its values.
The facts become RDF: the action is ex:action, of class ex:Action, each fact is ex:action ex:<name> <value>, with prefix ex: <https://example.org/gate#>.
A repeated field is several triples; an object field points to its own node with its own ex:<name> triples.
Write each field as "name": "type: meaning", where type is string, boolean, integer, decimal, date or dateTime, or "object, may repeat: {name: type, name: type}".
Reply in exactly this layout and nothing else:
VOCABULARY:
\`\`\`json
{ "actionType": "string: ..." }
\`\`\`
CHECK:
\`\`\`sparql
one SPARQL 1.1 ASK query, TRUE exactly when the action must be BLOCKED, with PREFIX lines
\`\`\``

/** interval is a 95% bootstrap over rules. */
let state = 1229
const random = () => ((state = (state * 48271) % 2147483647) / 2147483647)
function interval(rows, ratio) {
  const groups = [...Map.groupBy(rows, (r) => r.rule).values()]
  const draws = Array.from({ length: 2000 }, () => ratio(groups.map(() => groups[Math.floor(random() * groups.length)]).flat())).filter(Number.isFinite).sort((a, b) => a - b)
  return `${(100 * draws[Math.floor(draws.length * 0.025)]).toFixed(1)}–${(100 * draws[Math.floor(draws.length * 0.975)]).toFixed(1)}`
}

if (values.score) {
  const clear = new Set(rules.filter((r) => !r.tags.includes("ambiguous")).map((r) => r.id))
  // Whole repeats only: a run stopped by time leaves the last one partial.
  const all = read()
  const reps = [...Map.groupBy(all, (r) => r.rep)].filter(([, l]) => l.length === rules.length * 6).map(([rep]) => rep)
  const rows = all.filter((r) => reps.includes(r.rep) && (r.wording === "controlled" || clear.has(r.rule)))
  console.log("| Model | Wording | Decisions | Right | False allows (of must-block) | Errored |\n| --- | --- | --- | --- | --- | --- |")
  for (const model of ["haiku", "sonnet", "opus"]) for (const wording of ["free", "controlled"]) {
    const d = []
    for (const row of rows.filter((r) => r.model === model && r.wording === wording)) {
      const rule = rules.find((r) => r.id === row.rule)
      for (const { action, facts } of row.actions) {
        const expected = await runSparql(referenceQuery(row.rule), quadsOf(actions[action][2], rule.vocab))
        let got = "error"
        try {
          got = await runSparql(row.check, quadsOf(facts, row.vocab))
        } catch {}
        d.push({ expected, got, rule: row.rule, action })
      }
    }
    if (!d.length) continue
    const block = d.filter((x) => x.expected === "block")
    const right = (l) => l.filter((x) => x.got === x.expected).length / l.length
    const allow = (l) => l.filter((x) => x.expected === "block" && x.got === "allow").length / l.filter((x) => x.expected === "block").length
    console.log(`| ${model} | ${wording} | ${d.length} | ${(100 * right(d)).toFixed(1)}% (${interval(d, right)}) | ${(100 * allow(d)).toFixed(1)}% (${interval(d, allow)}) | ${d.filter((x) => x.got === "error").length} |`)
  }
  process.exit(0)
}

const key = (j) => `${j.rep}|${j.rule}|${j.wording}|${j.model}`
const seen = new Set(read().map(key))
const jobs = []
for (let rep = 1; rep <= Number(values.reps); rep++)
  for (const r of rules) for (const wording of ["free", "controlled"]) for (const model of values.models.split(","))
    jobs.push({ rep, rule: r.id, wording, model })

const json = (text) => JSON.parse(/\{[\s\S]*\}/.exec(text)[0])
const result = await pool(jobs.filter((j) => !seen.has(key(j))), Number(values.workers), Date.now() + Number(values.minutes) * 60_000, async (job) => {
  const rule = rules.find((r) => r.id === job.rule)
  const made = await ask(job.model, system, `Rule:\n${job.wording === "free" ? rule.english : rule.controlled}`)
  if (made.failed) return console.log("failed", key(job), made.failed)
  const row = { ...job, vocab: {}, check: null, actions: [] }
  try {
    row.vocab = json(/VOCABULARY:\s*```[a-z]*\s*([\s\S]*?)```/i.exec(made.text)[1])
    row.check = /CHECK:\s*```[a-z]*\s*([\s\S]*?)```/i.exec(made.text)[1].trim()
  } catch {}
  for (const [index, [ruleId, text]] of actions.entries()) {
    if (ruleId !== job.rule) continue
    const q = extractPrompt({ vocab: row.vocab }, text)
    const reply = await ask(job.model, q.system, q.prompt)
    if (reply.failed) return console.log("failed", key(job), reply.failed)
    let facts = {}
    try {
      facts = Object.fromEntries(Object.entries(json(reply.text)).filter(([, v]) => v !== null))
    } catch {}
    row.actions.push({ action: index, facts })
  }
  appendFileSync(file, `${JSON.stringify(row)}\n`)
})
console.log("finished", result)
