// Judges step C explanations again, telling the judge that the gate validates
// its input first. Added after the first judging showed that many "false
// alarms" were real holes reachable only through malformed input.
//   bun rejudge.mjs <explain.jsonl> <out.jsonl> [--workers 2] [--minutes 60]
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { rules } from "../cases/rules.mjs"
import { ask, pool } from "./claude.mjs"
import { judgePrompt } from "./prompts.mjs"

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  judges: { type: "string", default: "sonnet,opus" }, workers: { type: "string", default: "2" }, minutes: { type: "string", default: "60" } } })
const [input, out] = positionals
const read = (file) => readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l))
const key = (j) => `${j.rep}|${j.id}|${j.writer}`
const seen = new Set(existsSync(out) ? read(out).map(key) : [])
const jobs = read(input).filter((r) => r.rep === 1 && !seen.has(key(r)))

const VALID = `Before the gate runs, the input is validated: each field that does not repeat has at most one value, of the listed type, and only one of the listed options spelled as listed. Fields may still be missing. Ignore differences that only arise from input that this validation rejects.`

const result = await pool(jobs, Number(values.workers), Date.now() + Number(values.minutes) * 60_000, async (job) => {
  const rule = rules.find((r) => r.id === job.rule)
  const row = { rep: job.rep, id: job.id, rule: job.rule, writer: job.writer, planted: job.planted, kind: job.kind, verdicts: {} }
  const fields = Object.entries(rule.vocab).map(([k, v]) => `- ${k}: ${v}`).join("\n")
  for (const judge of values.judges.split(",")) {
    const q = judgePrompt(rule, job.explanation)
    const reply = await ask(judge, q.system, `${VALID}\n\nFields:\n${fields}\n\n${q.prompt}`)
    if (reply.failed) return console.log("failed", key(job), reply.failed)
    row.verdicts[judge] = /VERDICT:\s*\**\s*(match|mismatch)/i.exec(reply.text)?.[1]?.toLowerCase() ?? "unreadable"
    row[`reason_${judge}`] = /REASON:\s*([\s\S]*)/i.exec(reply.text)?.[1]?.trim().slice(0, 300)
  }
  appendFileSync(out, `${JSON.stringify(row)}\n`)
})
console.log("finished", result)
