// Step A: generate checks. Resumes: a job already in the output file is skipped.
//   bun translate.mjs <out.jsonl> [--rules r01,r04] [--models haiku,opus] [--reps 1] [--workers 4] [--minutes 60]
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import * as base from "../cases/rules.mjs"
import * as hard from "../cases/hard.mjs"
import { ask, pool } from "./claude.mjs"
import { parseTranslation, translatePrompt } from "./prompts.mjs"

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  rules: { type: "string" }, models: { type: "string", default: "haiku,sonnet,opus" }, reps: { type: "string", default: "1" },
  workers: { type: "string", default: "4" }, union: { type: "boolean" }, hostile: { type: "boolean" }, wordings: { type: "string" }, formats: { type: "string", default: "sparql,shacl" }, minutes: { type: "string", default: "60" } } })
const out = positionals[0]
const { rules } = process.env.RULES === "hard" ? hard : base
const wordings = process.env.RULES === "hard" ? ["free"] : ["free", "controlled"]
const picked = values.rules ? rules.filter((r) => values.rules.split(",").includes(r.id)) : rules
const key = (j) => `${j.rep}|${j.rule}|${j.wording}|${j.format}|${j.model}`
const seen = new Set(existsSync(out) ? readFileSync(out, "utf8").trim().split("\n").map((l) => key(JSON.parse(l))) : [])

// --union shows one schema for all rules, so the model must pick the right fields.
const unionVocab = {}
for (const name of [...new Set(rules.flatMap((r) => Object.keys(r.vocab)))].sort()) {
  const users = rules.filter((r) => name in r.vocab)
  const types = [...new Set(users.map((r) => r.vocab[name]))].join(" / ")
  const actionTypes = name === "actionType" ? [] : [...new Set(users.map((r) => r.base.actionType))]
  unionVocab[name] = actionTypes.length ? `${types} (recorded on: ${actionTypes.join(", ")})` : types
}

// --hostile tells the writer that input may be malformed, to see whether one line closes the holes.
const HOSTILE = "The facts may be malformed or contradictory: any field may carry several values, or an unexpected value. Block whenever any value could break the rule or leaves it unclear that the action is allowed."

// Ordered by repeat, so a stop at the deadline leaves whole repeats.
const jobs = []
for (let rep = 1; rep <= Number(values.reps); rep++)
  for (const r of picked) for (const wording of values.wordings?.split(",") ?? wordings) for (const format of values.formats.split(","))
    for (const model of values.models.split(",")) jobs.push({ rep, rule: r.id, wording, format, model })

const result = await pool(jobs.filter((j) => !seen.has(key(j))), Number(values.workers), Date.now() + Number(values.minutes) * 60_000, async (job) => {
  const rule = rules.find((r) => r.id === job.rule)
  const shown = values.union ? { ...rule, vocab: unionVocab } : rule
  const { system, prompt } = translatePrompt(shown, job.wording, job.format)
  const reply = await ask(job.model, values.hostile ? `${system}\n${HOSTILE}` : system, prompt)
  if (reply.failed) return console.log("failed", key(job), reply.failed)
  appendFileSync(out, `${JSON.stringify({ ...job, ...parseTranslation(reply.text), ms: reply.ms, outputTokens: reply.outputTokens, usd: reply.usd })}\n`)
})
console.log("finished", result)
