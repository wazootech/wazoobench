#!/usr/bin/env bun
/**
 * Builds the train-only world: the claims from training runs, in a Worlds
 * database the memory arm queries. No model calls, no spend.
 *
 *   bun run world [--claims <claims.json>] [--split <data-split.json>] [--out <world.db>] [--model-dir <dir>]
 *
 * Claim text comes from a gated corpus: keep --out under the gitignored .local/.
 */
import { existsSync, readFileSync, rmSync } from "node:fs"
import path from "node:path"
import { parseArgs } from "node:util"
import { dataPath } from "./data-dir"
import { importGraph } from "./graph"
import type { Outcome } from "./ontology"
import type { IngestState } from "./state"

/** DEFAULT_WORLD is where the train-only world is written and read by default. */
export const DEFAULT_WORLD = path.join(import.meta.dir, "..", ".local", "train-world", "world.db")

/** trainOnly keeps the claims and runs whose run is in the training set. */
export function trainOnly(state: IngestState, trainIds: readonly string[]): IngestState {
  const train = new Set(trainIds)
  return {
    claims: state.claims.filter((c) => train.has(c.trajId)),
    trajectories: state.trajectories.filter((t) => train.has(t.trajId)),
  }
}

/** buildWorld writes state to a new Worlds database at dbPath, replacing one that is already there. */
export async function buildWorld(state: IngestState, dbPath: string, modelDir?: string): Promise<void> {
  if (state.claims.length === 0) throw new Error("no training claims to build a world from")
  for (const suffix of ["", "-wal", "-shm"]) rmSync(dbPath + suffix, { force: true })
  const trajs = state.trajectories.map((t) => ({
    trajId: t.trajId,
    path: t.path,
    events: [],
    outcome: t.outcome as Outcome,
    lineCount: t.lineCount,
  }))
  const client = await importGraph({ dbPath, trajs, claims: state.claims, modelDir })
  client.close()
}

/** main builds the world from the command line's options. */
export async function main(argv: string[]): Promise<void> {
  const { values: v } = parseArgs({
    args: argv,
    options: {
      claims: { type: "string", default: dataPath("claims.json") },
      split: { type: "string", default: dataPath("docs", "data-split.json") },
      out: { type: "string", default: DEFAULT_WORLD },
      "model-dir": { type: "string" },
    },
  })
  for (const file of [v.claims!, v.split!]) if (!existsSync(file)) throw new Error(`world: ${file} is missing`)
  const all = JSON.parse(readFileSync(v.claims!, "utf8")) as IngestState
  const split = JSON.parse(readFileSync(v.split!, "utf8")) as { train: string[] }
  const state = trainOnly(all, split.train)
  await buildWorld(state, path.resolve(v.out!), v["model-dir"])
  console.log(`world: ${state.claims.length} of ${all.claims.length} claims (training runs only) -> ${v.out}`)
}

if (import.meta.main) await main(process.argv.slice(2))
