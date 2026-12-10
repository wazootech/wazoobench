/**
 * Command-line options for the single-task runner.
 */
import { parseArgs } from "node:util"
import { DEFAULT_TOKEN_CEILING } from "./agent-loop"
import type { MemoryMode } from "./memory-modes"
import { EFFORTS, type Effort } from "./providers/claude"
import { isProviderName, type ProviderName } from "./providers"

/** RunnerArgs is the runner's parsed command line. */
export interface RunnerArgs {
  task: string
  arm: "memory" | "control"
  memory: string | null
  workdir: string
  provider: ProviderName
  model?: string
  effort: Effort
  out: string
  maxTurns: number
  tokenCeiling: number
  apiBase?: string
  /** Env var holding the API key; defaults to the provider's. */
  keyEnv?: string
  memoryMode: MemoryMode
}

const MODES: MemoryMode[] = ["folder", "family", "inline"]

function oneOf<T extends string>(flag: string, value: string, allowed: readonly T[]): T {
  if (!(allowed as readonly string[]).includes(value)) throw new Error(`--${flag} must be one of ${allowed.join(", ")}`)
  return value as T
}

/** parseRunnerArgs parses argv (without the runtime and script) into RunnerArgs, throwing on bad input. */
export function parseRunnerArgs(argv: string[]): RunnerArgs {
  const { values: v } = parseArgs({
    args: argv,
    strict: true,
    options: {
      task: { type: "string" },
      arm: { type: "string" },
      memory: { type: "string" },
      workdir: { type: "string" },
      provider: { type: "string", default: "deepseek" },
      model: { type: "string" },
      effort: { type: "string", default: "high" },
      out: { type: "string" },
      "max-turns": { type: "string", default: "30" },
      "token-ceiling": { type: "string", default: String(DEFAULT_TOKEN_CEILING) },
      "api-base": { type: "string" },
      env: { type: "string" },
      "memory-mode": { type: "string", default: "folder" },
    },
  })
  for (const flag of ["task", "arm", "workdir", "out"] as const) {
    if (!v[flag]) throw new Error(`--${flag} is required`)
  }
  if (!isProviderName(v.provider!)) throw new Error("--provider must be deepseek or claude")
  return {
    task: v.task!,
    arm: oneOf("arm", v.arm!, ["memory", "control"] as const),
    memory: v.memory ?? null,
    workdir: v.workdir!,
    provider: v.provider,
    model: v.model,
    effort: oneOf("effort", v.effort!, EFFORTS),
    out: v.out!,
    maxTurns: Number(v["max-turns"]),
    tokenCeiling: Number(v["token-ceiling"]),
    apiBase: v["api-base"],
    keyEnv: v.env,
    memoryMode: oneOf("memory-mode", v["memory-mode"]!, MODES),
  }
}
