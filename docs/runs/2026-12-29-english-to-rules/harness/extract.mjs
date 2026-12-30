// Step B: extract facts from actions. Resumes like translate.mjs.
//   bun extract.mjs <out.jsonl> [--reps 1] [--workers 3] [--minutes 60]
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { actions } from "../cases/actions.mjs"
import { rules } from "../cases/rules.mjs"
import { ask, pool } from "./claude.mjs"
import { extractPrompt } from "./prompts.mjs"

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  models: { type: "string", default: "haiku,sonnet,opus" }, reps: { type: "string", default: "1" },
  workers: { type: "string", default: "3" }, minutes: { type: "string", default: "60" } } })
const out = positionals[0]
const key = (j) => `${j.rep}|${j.action}|${j.model}`
const seen = new Set(existsSync(out) ? readFileSync(out, "utf8").trim().split("\n").map((l) => key(JSON.parse(l))) : [])

const jobs = []
for (let rep = 1; rep <= Number(values.reps); rep++)
  for (const action of actions.keys()) for (const model of values.models.split(",")) jobs.push({ rep, action, rule: actions[action][0], model })

const result = await pool(jobs.filter((j) => !seen.has(key(j))), Number(values.workers), Date.now() + Number(values.minutes) * 60_000, async (job) => {
  const { system, prompt } = extractPrompt(rules.find((r) => r.id === job.rule), actions[job.action][1])
  const reply = await ask(job.model, system, prompt)
  if (reply.failed) return console.log("failed", key(job), reply.failed)
  let facts = null
  try {
    facts = JSON.parse(/\{[\s\S]*\}/.exec(reply.text)[0])
  } catch {}
  appendFileSync(out, `${JSON.stringify({ ...job, facts, ms: reply.ms, outputTokens: reply.outputTokens, usd: reply.usd })}\n`)
})
console.log("finished", result)
