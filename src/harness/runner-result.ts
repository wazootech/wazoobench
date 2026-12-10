/**
 * The runner's last step: grade the workdir and write the scrubbed result JSON.
 */
import { existsSync, mkdirSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { AgentRun } from "./agent-loop"
import type { Provider } from "./providers"
import type { RunnerArgs } from "./runner-args"
import { redactResult } from "./secrets"
import type { TaskSpec } from "./task-spec"
import { runChecks } from "./verifiers"

/** RunOutcome is an agent run, or the partial record of one that crashed (status "agent-error"). */
export type RunOutcome = Omit<Partial<AgentRun>, "status"> & { status: string; error?: string }

/** ResultInputs is everything verifyAndWrite needs. */
export interface ResultInputs {
  args: RunnerArgs
  spec: TaskSpec
  workdir: string
  run: RunOutcome
  seconds: number
  memoryUsed: boolean
  provider: Provider
}

/**
 * verifyDir picks where to grade. t0505: the agent's bash may work in environment.agentCwd
 * while the verifier grades the workdir; grade there and expose the workdir's files from it.
 */
function verifyDir(spec: TaskSpec, workdir: string): string {
  const agentCwd = spec.environment?.agentCwd
  if (!agentCwd || !existsSync(agentCwd) || !statSync(agentCwd).isDirectory()) return workdir
  for (const name of readdirSync(workdir)) {
    const dst = path.join(agentCwd, name)
    if (!existsSync(dst)) symlinkSync(path.join(workdir, name), dst)
  }
  return agentCwd
}

/** verifyAndWrite grades the run and writes the result JSON (container-only checks don't gate `passed`). */
export function verifyAndWrite(inputs: ResultInputs): void {
  const { args, spec, workdir, run, provider } = inputs
  const checks = runChecks(spec, verifyDir(spec, workdir), run.final_message ?? "")
  const graded = checks.filter((c) => !c.skipped)
  const result = {
    taskId: spec.trajId,
    arm: args.arm,
    passed: graded.length > 0 && graded.every((c) => c.passed),
    skippedChecks: checks.filter((c) => c.skipped).map((c) => c.name),
    checks,
    turns: run.turns ?? 0,
    tokens: run.tokens ?? {},
    seconds: inputs.seconds,
    memoryUsed: inputs.memoryUsed,
    injection_chars: run.injection_chars ?? 0,
    status: run.status,
    stop_reason: run.stop_reason ?? null,
    final_message: run.final_message ?? "",
    bash_outputs: run.bash_outputs ?? [],
    provider: provider.name,
    model: provider.model,
    effort: args.provider === "claude" ? args.effort : null,
    ...(run.error ? { error: run.error } : {}),
    completed_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  }
  mkdirSync(path.dirname(args.out), { recursive: true })
  // bash_outputs can hold the agent's own env-dump probes: never write unscrubbed
  writeFileSync(args.out, JSON.stringify(redactResult(result), null, 2))
  const passed = checks.filter((c) => c.passed).length
  console.log(
    `runner: ${spec.trajId} arm=${args.arm} status=${result.status} checks ${passed}/${checks.length} ` +
      `tokens=${run.tokens?.output_tokens ?? "?"}`,
  )
}
