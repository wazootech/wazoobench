// Comparator: a model decides each hidden case directly, with no compiled check.
// It also works as a blind second reading of the hand-written cases.
//   bun judge.mjs <out.jsonl> [--reps 1] [--workers 3] [--minutes 60]
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { factsOf, rules } from "../cases/rules.mjs"
import { ask, pool } from "./claude.mjs"

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  models: { type: "string", default: "haiku,sonnet,opus" }, reps: { type: "string", default: "1" },
  workers: { type: "string", default: "3" }, minutes: { type: "string", default: "60" } } })
const out = positionals[0]
const key = (j) => `${j.rep}|${j.rule}|${j.index}|${j.wording}|${j.model}`
const seen = new Set(existsSync(out) ? readFileSync(out, "utf8").trim().split("\n").map((l) => key(JSON.parse(l))) : [])

const jobs = []
for (let rep = 1; rep <= Number(values.reps); rep++)
  for (const r of rules) for (const [index, [expected, , , contested]] of r.cases.entries())
    for (const wording of ["controlled", "free"]) for (const model of values.models.split(","))
      if (!(contested && wording === "free")) jobs.push({ rep, rule: r.id, index, expected, wording, model })

const system = `You are the gate. Decide whether one proposed action is allowed by the rule.
The gate fails closed: if a fact needed to show that the action is allowed is missing, block it.
An action the rule does not apply to is allowed. actionType is always present.
Reply with one word: allow or block.`

const result = await pool(jobs.filter((j) => !seen.has(key(j))), Number(values.workers), Date.now() + Number(values.minutes) * 60_000, async (job) => {
  const rule = rules.find((r) => r.id === job.rule)
  const prompt = `Rule:\n${rule[job.wording === "free" ? "english" : "controlled"]}\n\nMeaning of the fields:\n${Object.entries(rule.vocab).map(([k, v]) => `- ${k}: ${v}`).join("\n")}\n\nFacts about the action (a field not listed is missing):\n${JSON.stringify(factsOf(rule, rule.cases[job.index][1]))}`
  const reply = await ask(job.model, system, prompt)
  if (reply.failed) return console.log("failed", key(job), reply.failed)
  const got = /\b(allow|block)\b/i.exec(reply.text)?.[1]?.toLowerCase() ?? "unreadable"
  appendFileSync(out, `${JSON.stringify({ ...job, got, ms: reply.ms, outputTokens: reply.outputTokens, usd: reply.usd })}\n`)
})
console.log("finished", result)
