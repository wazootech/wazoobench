/** Times every query on a store, and what a copy costs. */
import { existsSync, rmSync, statSync } from "node:fs"
import type { Snapshot } from "./facts"
import { toFacts } from "./facts"
import { QUERIES, SEARCH } from "./queries"
import { openLocal, type Store } from "./stores"

/** median and p95 are in milliseconds. */
export interface Timing {
  first: number
  median: number
  p95: number
}

export function percentile(values: number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b)
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] * 100) / 100
}

export async function time<T>(run: () => Promise<T>): Promise<[number, T]> {
  const start = performance.now()
  const result = await run()
  return [performance.now() - start, result]
}

/** timeQueries runs every question in rounds, so that a slow moment hits all of them, and checks each answer against `expected`. */
export async function timeQueries(store: Store, rounds: number, expected?: Record<string, string>, pauseMs = 0) {
  const times: Record<string, number[]> = {}
  const answers: Record<string, string> = {}
  for (let round = 0; round <= rounds; round++) {
    for (const [name, query] of Object.entries({ ...QUERIES, search: "" })) {
      const [ms, rows] = await time<unknown>(() => (name === "search" ? store.search(SEARCH) : store.query(name, query)))
      ;(times[name] ??= []).push(ms)
      if (name !== "search") answers[name] = JSON.stringify(rows)
      if (expected && name !== "search" && answers[name] !== expected[name]) throw new Error(`${name}: a different answer`)
      if (pauseMs) await Bun.sleep(pauseMs)
    }
  }
  const timings = Object.fromEntries(
    Object.entries(times).map(([name, [first, ...rest]]): [string, Timing] => [
      name,
      { first: percentile([first], 0), median: percentile(rest, 0.5), p95: percentile(rest, 0.95) },
    ]),
  )
  return { timings, answers }
}

/** buildLocal imports facts into a new SQLite file, and returns how long that took and how large it is. */
export async function buildLocal(path: string, facts: string[]) {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(path + suffix, { force: true })
  const { sdk } = await openLocal(path)
  const [importMs] = await time(async () => {
    for (let i = 0; i < facts.length; i += 50_000)
      await sdk.import({ source: { kind: "serialized", data: facts.slice(i, i + 50_000).join("\n"), contentType: "application/n-quads" } })
  })
  sdk.close()
  const bytes = ["", "-wal"].reduce((sum, suffix) => sum + (existsSync(path + suffix) ? statSync(path + suffix).size : 0), 0)
  return { importMs: Math.round(importMs), bytes }
}

/** transferSize is what the facts weigh as a file, plain and gzipped. */
export function transferSize(snapshot: Snapshot) {
  const text = toFacts(snapshot).join("\n")
  return { bytes: Buffer.byteLength(text), gzipped: Bun.gzipSync(Buffer.from(text)).length }
}
