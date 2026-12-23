/**
 * Command-line options for the eval.
 */
import { parseArgs } from "node:util"
import { DEFAULT_TOKEN_CEILING } from "./agent-loop"
import type { MemoryMode } from "./memory-modes"
import { EFFORTS, type Effort } from "./providers/claude"
import { isProviderName, type ProviderName } from "./providers"

/** EvalArgs is the eval's parsed command line. */
export interface EvalArgs {
  provider: ProviderName
  model?: string
  effort: Effort
  /** 2 = memory + control; 1 = memory arm only. */
  arms: 1 | 2
  /** Comma-separated spec files or ids to run (default: the READY set). */
  tasks?: string
  /** Shared train-only memory folder (regenerate per docs/data-split.json in wazoobench-data if missing). */
  memory: string
  maxTurns: number
  tokenCeiling: number
  memoryMode: MemoryMode
  /** Print the READY/blocked split and exit (no API spend). */
  list: boolean
}

/** parseEvalArgs parses argv (without the runtime and script) into EvalArgs, throwing on bad input. */
export function parseEvalArgs(argv: string[]): EvalArgs {
  const { values: v } = parseArgs({
    args: argv,
    strict: true,
    options: {
      provider: { type: "string", default: "deepseek" },
      model: { type: "string" },
      effort: { type: "string", default: "high" },
      arms: { type: "string", default: "2" },
      tasks: { type: "string" },
      memory: { type: "string", default: "/tmp/train-only-mem" },
      "max-turns": { type: "string", default: "30" },
      "token-ceiling": { type: "string", default: String(DEFAULT_TOKEN_CEILING) },
      "memory-mode": { type: "string", default: "folder" },
      list: { type: "boolean", default: false },
    },
  })
  if (!isProviderName(v.provider!)) throw new Error("--provider must be deepseek or claude")
  if (!(EFFORTS as string[]).includes(v.effort!)) throw new Error(`--effort must be one of ${EFFORTS.join(", ")}`)
  if (v.arms !== "1" && v.arms !== "2") throw new Error("--arms must be 1 or 2")
  if (!["folder", "family", "inline"].includes(v["memory-mode"]!))
    throw new Error("--memory-mode must be folder, family or inline")
  return {
    provider: v.provider,
    model: v.model,
    effort: v.effort as Effort,
    arms: v.arms === "1" ? 1 : 2,
    tasks: v.tasks,
    memory: v.memory!,
    maxTurns: Number(v["max-turns"]),
    tokenCeiling: Number(v["token-ceiling"]),
    memoryMode: v["memory-mode"] as MemoryMode,
    list: v.list ?? false,
  }
}
