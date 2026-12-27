/**
 * Asks the pilot's own questions again, of the local API without a delay and of a SQLite copy, to see how much of the
 * wait a copy could remove. No agent runs. Each question gets a new process, as in the pilot.
 */
import { Database } from "bun:sqlite"
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { buildLocal, percentile, time } from "@/placement/measure"
import { callApi } from "@/placement/stores"
import { frozenFacts, RUN } from "./snapshot"
import type { Call } from "./world"

const ROUNDS = 3
/** SLOW_MS is when a question isn't repeated, and LIMIT_MS is when the copy gives up. The API gives up after 5 seconds. */
const SLOW_MS = 4_000
const LIMIT_MS = 30_000
/** PAUSE_MS keeps below the API's 120 requests a minute. */
const PAUSE_MS = 550
const DIR = ".local/agent-placement"
const COPY = `${DIR}/copy.sqlite`
/** TUNED is the copy after SQLite's ANALYZE, which avoids the whole-graph reads of worlds-sdk-ts#512. */
const TUNED = `${DIR}/copy-analyzed.sqlite`
const LOG = `${DIR}/replay.jsonl`

/** Timing is the median of one question. A refused question also takes time. */
interface Timing {
  ms: number
  ok: boolean
}

/** Question is one question of the pilot, asked again. */
interface Question {
  command: string
  /** pilot is what the agent waited, delay included. */
  pilot: Timing
  server: Timing
  copy: Timing
  tuned: Timing
}

async function repeat(ask: () => Promise<Timing>): Promise<Timing> {
  const found: Timing[] = []
  while (found.length < ROUNDS && !(found[0]?.ms > SLOW_MS)) found.push(await ask())
  return { ms: Math.round(percentile(found.map(({ ms }) => ms), 0.5)), ok: found.every(({ ok }) => ok) }
}

const api = JSON.parse(readFileSync(".local/agent-placement-world.json", "utf8"))
const env = { ...process.env, WORLD_BASE: api.base, WORLD_ID: api.world, WORLD_LOG: LOG, WORLD_DELAY_MS: "0" }
const spawn = (args: string[]) => Bun.spawn([process.execPath, ...args], { env, stdout: "pipe", stderr: "ignore" })

async function askServer(call: Call): Promise<Timing> {
  rmSync(LOG, { force: true })
  const child = spawn(["src/agent-placement/world.ts", call.command, call.input])
  await new Response(child.stdout).text()
  await child.exited
  const { waitMs, statuses }: Call = JSON.parse(readFileSync(LOG, "utf8"))
  await Bun.sleep(PAUSE_MS)
  return { ms: waitMs, ok: statuses.length === 1 && statuses[0] === 200 }
}

async function askCopy(file: string, call: Call): Promise<Timing> {
  const child = spawn(["src/agent-placement/ask-copy.ts", file, call.command, call.input, String(LIMIT_MS)])
  return JSON.parse(await new Response(child.stdout).text())
}

mkdirSync(DIR, { recursive: true })
const [exportMs] = await time(() => callApi(api, "/export?format=application%2Fn-quads"))
const { importMs } = await buildLocal(COPY, frozenFacts())
await buildLocal(TUNED, frozenFacts())
const db = new Database(TUNED)
db.run("ANALYZE")
db.close()

const tasks: Record<string, Question[]> = {}
for (const file of readdirSync(DIR).filter((name) => name.endsWith(".transcript.json") && !name.startsWith("smoke"))) {
  const { calls }: { calls: Call[] } = JSON.parse(readFileSync(`${DIR}/${file}`, "utf8"))
  const questions: Question[] = (tasks[file.split("-")[0]] = [])
  for (const call of calls) {
    const pilot = { ms: Math.round(call.waitMs), ok: call.statuses.at(-1) === 200 }
    const server = await repeat(() => askServer(call))
    const copy = await repeat(() => askCopy(COPY, call))
    const tuned = await repeat(() => askCopy(TUNED, call))
    questions.push({ command: call.command, pilot, server, copy, tuned })
  }
  const sum = (key: keyof Omit<Question, "command">) => questions.reduce((total, one) => total + one[key].ms, 0)
  console.log(file.split("-")[0], { questions: questions.length, pilotMs: sum("pilot"), serverMs: sum("server"), copyMs: sum("copy"), tunedMs: sum("tuned") })
}
writeFileSync(`${RUN}/replay.json`, JSON.stringify({ rounds: ROUNDS, exportMs: Math.round(exportMs), importMs, tasks }, null, 2) + "\n")
