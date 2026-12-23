#!/usr/bin/env bun
/**
 * wazoobench runner: single-task evaluator for one agent run (DeepSeek or Claude).
 *
 * 1. Runs the provider's pre-flight (DeepSeek: aborts below $1.00 remaining).
 * 2. Clones the task repo and delivers memory per --memory-mode.
 * 3. Runs the agent loop in-process (bash tool, completion marker, max turns,
 *    a per-task token ceiling; a breach aborts with status=budget-aborted).
 * 4. Runs the spec's verifier, then writes the result JSON, secrets scrubbed.
 *
 * Paid API calls happen ONLY when this runs; tests and verifiers cost nothing.
 *
 * Usage: bun run src/harness/runner.ts --task <data>/tasks/<spec>.json --arm memory|control
 *          --workdir <dir> --out <result.json> [--memory <dir>] [--provider deepseek|claude] ...
 */
import { mkdirSync } from "node:fs"
import path from "node:path"
import { runAgent } from "./agent-loop"
import { resolveFamilyId } from "./memory-modes"
import { makeProvider, PROVIDER_KEY_ENV, PROVIDER_KEY_REQUIRED } from "./providers"
import { parseRunnerArgs, type RunnerArgs } from "./runner-args"
import { setupMemory, setupRepo } from "./runner-setup"
import { type RunOutcome, verifyAndWrite } from "./runner-result"
import { readSpec } from "./task-spec"

function fail(message: string, code: number): number {
  console.error(`runner: ${message}`)
  return code
}

/** main runs one task in one arm and returns the process exit code. */
export async function main(argv: string[]): Promise<number> {
  let args: RunnerArgs
  try {
    args = parseRunnerArgs(argv)
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err), 2)
  }
  const keyEnv = args.keyEnv ?? PROVIDER_KEY_ENV[args.provider]
  const apiKey = process.env[keyEnv] || undefined
  if (!apiKey && PROVIDER_KEY_REQUIRED[args.provider])
    return fail(`${keyEnv} is required for --provider ${args.provider}`, 2)
  if (args.arm === "memory" && !args.memory) return fail("the memory arm requires --memory", 2)
  const provider = makeProvider({
    name: args.provider,
    model: args.model,
    apiKey,
    apiBase: args.apiBase,
    effort: args.effort,
  })

  const spec = readSpec(args.task)
  const workdir = path.resolve(args.workdir)
  mkdirSync(workdir, { recursive: true })
  try {
    const pre = await provider.preflight()
    if (!pre.ok) return fail(`${pre.detail}; aborting`, 3)
  } catch (err) {
    return fail(`pre-flight failed (${String(err)}); aborting before any paid call`, 3)
  }
  const repoError = setupRepo(spec, workdir)
  if (repoError) return fail(repoError, 2)
  const source = args.arm === "memory" ? args.memory : null
  const memory = setupMemory(source, workdir, args.memoryMode, spec)
  if (memory.error) return fail(memory.error, 2)

  // wazoobench#6: a spec may pin its own ceiling; the flag is the default for specs that don't.
  const tokenCeiling = spec.tokenCeiling || args.tokenCeiling
  if (spec.tokenCeiling) console.error(`runner: using per-task token ceiling ${tokenCeiling}`)

  const started = performance.now()
  let run: RunOutcome
  try {
    run = await runAgent(spec.prompt, workdir, provider, {
      memoryDir: memory.memoryDir,
      memoryMode: args.memoryMode,
      memorySource: args.memory,
      familyId: resolveFamilyId(spec),
      memoryStats: memory.memoryStats,
      maxTurns: args.maxTurns,
      tokenCeiling,
    })
  } catch (err) {
    console.error(err)
    run = { status: "agent-error", final_message: "", bash_outputs: [], steps: [], turns: 0, error: String(err) }
  }
  const seconds = Math.round((performance.now() - started) / 100) / 10
  verifyAndWrite({ args, spec, workdir, run, seconds, memoryUsed: memory.memoryUsed, provider })
  return 0
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)))
