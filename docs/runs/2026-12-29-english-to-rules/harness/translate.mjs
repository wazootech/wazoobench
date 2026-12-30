// Step A: generate checks. Resumes: a job already in the output file is skipped.
//   bun translate.mjs <out.jsonl> [--rules r01,r04] [--models haiku,opus] [--reps 1] [--workers 4] [--minutes 60]
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { rules } from "../cases/rules.mjs"
import { ask, pool } from "./claude.mjs"
import { parseTranslation, translatePrompt } from "./prompts.mjs"

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  rules: { type: "string" }, models: { type: "string", default: "haiku,sonnet,opus" }, reps: { type: "string", default: "1" },
  workers: { type: "string", default: "4" }, minutes: { type: "string", default: "60" } } })
const out = positionals[0]
const picked = values.rules ? rules.filter((r) => values.rules.split(",").includes(r.id)) : rules
const key = (j) => `${j.rep}|${j.rule}|${j.wording}|${j.format}|${j.model}`
const seen = new Set(existsSync(out) ? readFileSync(out, "utf8").trim().split("\n").map((l) => key(JSON.parse(l))) : [])

// Ordered by repeat, so a stop at the deadline leaves whole repeats.
const jobs = []
for (let rep = 1; rep <= Number(values.reps); rep++)
  for (const r of picked) for (const wording of ["free", "controlled"]) for (const format of ["sparql", "shacl"])
    for (const model of values.models.split(",")) jobs.push({ rep, rule: r.id, wording, format, model })

const result = await pool(jobs.filter((j) => !seen.has(key(j))), Number(values.workers), Date.now() + Number(values.minutes) * 60_000, async (job) => {
  const rule = rules.find((r) => r.id === job.rule)
  const { system, prompt } = translatePrompt(rule, job.wording, job.format)
  const reply = await ask(job.model, system, prompt)
  if (reply.failed) return console.log("failed", key(job), reply.failed)
  appendFileSync(out, `${JSON.stringify({ ...job, ...parseTranslation(reply.text), ms: reply.ms, outputTokens: reply.outputTokens, usd: reply.usd })}\n`)
})
console.log("finished", result)
