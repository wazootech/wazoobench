/**
 * Per-task eval steps: readiness, workdir prep, and one runner subprocess.
 */
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs"
import path from "node:path"
import type { TaskResult } from "./eval-report"
import type { MemoryMode } from "./memory-modes"
import type { Effort } from "./providers/claude"
import type { ProviderName } from "./providers"
import { runShell } from "./shell"
import { specPath, type TaskSpec } from "./task-spec"

const RUNNER = path.join(import.meta.dir, "runner.ts")

/** isReady says whether a task can run locally: a runnable verifier check plus a setupScript. */
export function isReady(spec: TaskSpec): [boolean, string] {
  const runnable = (spec.verifier?.checks ?? []).filter((c) => c.command && c.locallyVerified === true)
  if (runnable.length === 0) return [false, "no locally runnable check"]
  if (!spec.environment || !("setupScript" in spec.environment)) return [false, "no local workdir setupScript"]
  return [true, `${runnable.length} runnable check(s)`]
}

/** prepWorkdir runs the spec's setupScript in the workdir after clearing the shared agent cwd. */
export function prepWorkdir(spec: TaskSpec, workdir: string): boolean {
  // /workspace is SHARED across runs in the sandbox: a stale solution.py pre-seeded the 11-10
  // acceptance rerun, whose agent "verified" it and wrote nothing. Start every run clean.
  const agentCwd = "/workspace"
  if (existsSync(agentCwd) && statSync(agentCwd).isDirectory()) {
    for (const child of readdirSync(agentCwd)) rmSync(path.join(agentCwd, child), { recursive: true, force: true })
  }
  const script = spec.environment?.setupScript
  if (!script) return false
  const run = runShell(script, { cwd: workdir, login: true, timeoutSeconds: 3600 })
  if (run.exitCode !== 0) {
    console.error(`eval: workdir prep failed for ${spec.trajId}: ${run.output.slice(-500)}`)
    return false
  }
  return true
}

/** TaskRun is one runner invocation's settings. */
export interface TaskRun {
  arm: "memory" | "control"
  memory: string | null
  workdir: string
  out: string
  provider: ProviderName
  model?: string
  effort: Effort
  maxTurns: number
  tokenCeiling: number
  memoryMode: MemoryMode
}

function runnerArgs(spec: TaskSpec, t: TaskRun): string[] {
  const args = ["--task", specPath(spec.trajId), "--arm", t.arm, "--workdir", t.workdir, "--provider", t.provider]
  args.push(
    "--effort",
    t.effort,
    "--out",
    t.out,
    "--max-turns",
    String(t.maxTurns),
    "--token-ceiling",
    String(t.tokenCeiling),
  )
  if (t.model) args.push("--model", t.model)
  if (t.memory !== null) {
    args.push("--memory", t.memory)
    if (t.memoryMode !== "folder") args.push("--memory-mode", t.memoryMode)
  }
  return args
}

/** runTask runs one task in one arm as a runner subprocess and reads back its result. */
export function runTask(spec: TaskSpec, t: TaskRun): TaskResult & Record<string, unknown> {
  if (t.provider === "deepseek" && !process.env.DEEPSEEK_API_KEY) {
    // a placeholder only works behind the egress proxy; the balance check 401s without a real key
    console.error("eval: DEEPSEEK_API_KEY not set in environment; export the key and rerun.")
    return { taskId: spec.trajId, arm: t.arm, passed: false, status: "runner-error", error: "missing DEEPSEEK_API_KEY" }
  }
  const proc = Bun.spawnSync([process.execPath, RUNNER, ...runnerArgs(spec, t)], { stdout: "pipe", stderr: "pipe" })
  if (proc.exitCode !== 0) {
    const stderr = proc.stderr.toString()
    console.error(`eval: runner failed for ${spec.trajId} arm=${t.arm}: ${stderr.slice(-500)}`)
    return {
      taskId: spec.trajId,
      arm: t.arm,
      passed: false,
      status: "runner-error",
      error: stderr.slice(-2000),
      turns: 0,
      tokens: {},
      seconds: 0,
      checks: [],
      memoryUsed: t.arm === "memory",
    }
  }
  return JSON.parse(readFileSync(t.out, "utf8")) as TaskResult & Record<string, unknown>
}
