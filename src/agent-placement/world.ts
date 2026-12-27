/**
 * The agent's `world` command. It asks a Worlds API, waits WORLD_DELAY_MS first to stand in for the network,
 * and appends what it waited to WORLD_LOG. It has no imports from this repository, so that run.ts can copy it elsewhere.
 */
import { appendFileSync } from "node:fs"

const { WORLD_BASE, WORLD_ID, WORLD_LOG, WORLD_DELAY_MS = "0" } = process.env
/** ATTEMPTS is how often a request is sent when the API says it is busy. */
const ATTEMPTS = 4

/** Call is one line of the log. Times are in milliseconds. */
export interface Call {
  /** start is when the wait began, since 1970. */
  start: number
  /** waitMs is the whole wait for the world: delay, answer and retries. */
  waitMs: number
  statuses: number[]
  /** pausedMs is the part of waitMs spent on Retry-After. */
  pausedMs: number
  command: string
  input: string
}

async function ask(path: string, body: unknown, call: Call) {
  for (;;) {
    await Bun.sleep(Number(WORLD_DELAY_MS))
    const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    const response = await fetch(`${WORLD_BASE}/worlds/${WORLD_ID}${path}`, init)
    const text = await response.text()
    call.statuses.push(response.status)
    if (response.ok) return JSON.parse(text)
    const busy = response.status === 429 || response.status === 503
    if (!busy || call.statuses.length === ATTEMPTS) throw new Error(`${response.status} ${text.slice(0, 500)}`)
    const pause = 1000 * Number(response.headers.get("retry-after") ?? 1)
    call.pausedMs += pause
    await Bun.sleep(pause)
  }
}

type Cell = { value: string }

function print(result: { head: { vars?: string[] }; boolean?: boolean; results?: { bindings: Record<string, Cell>[] } }) {
  if (result.boolean !== undefined) return console.log(result.boolean)
  const vars = result.head.vars ?? []
  const rows = (result.results?.bindings ?? []).map((row) => vars.map((name) => row[name]?.value ?? "").join("\t"))
  console.log([vars.join("\t"), ...rows].join("\n"))
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  const given = rest.join(" ")
  if ((command !== "sparql" && command !== "search") || given.startsWith("-")) {
    console.error("usage: world sparql 'SELECT ...' | world search 'words'")
    process.exit(2)
  }
  const input = given || (await Bun.stdin.text())
  const call: Call = { start: Date.now(), waitMs: 0, statuses: [], pausedMs: 0, command, input }
  const begun = performance.now()
  try {
    const result = command === "sparql" ? await ask("/sparql", { query: input }, call) : await ask("/search", { query: input, limit: 20 }, call)
    call.waitMs = performance.now() - begun
    if (command === "sparql") print(result)
    else console.log(JSON.stringify(result.results, null, 1))
  } catch (error) {
    call.waitMs = performance.now() - begun
    console.error(String(error))
    process.exitCode = 1
  }
  if (WORLD_LOG) appendFileSync(WORLD_LOG, JSON.stringify(call) + "\n")
}

if (import.meta.main) await main()
