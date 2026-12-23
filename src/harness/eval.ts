#!/usr/bin/env bun
/**
 * wazoobench eval: run the READY tasks in both arms and write a report.
 *
 * READY = the spec's verifier can grade without the missing task container
 * (at least one check with locallyVerified=true + a runnable command) AND the
 * task's local workdir prep is defined. Container-only checks are recorded as
 * skipped — never faked.
 *
 * Usage (the one command that triggers a PAID eval):
 *
 *     bun run eval          # bun run src/harness/eval.ts [--provider deepseek|claude] [--model ...] [--arms 2]
 *     bun run eval:list     # what would run, without any API spend
 */
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { parseEvalArgs } from "./eval-args"
import { markdownReport, type TaskResult } from "./eval-report"
import { isReady, prepWorkdir, runTask } from "./eval-task"
import { redactResult } from "./secrets"
import { loadSpecs, ROOT, type TaskSpec } from "./task-spec"

const RUNS = path.join(ROOT, "docs", "runs")

/** outDir picks a fresh docs/runs folder; same-day reruns are numbered so workdirs are never reused. */
function outDir(mode: string): string {
  const date = new Date().toISOString().slice(0, 10)
  const name = (n: number) => `${date}-eval${mode === "folder" ? "" : `-${mode}`}${n > 1 ? `-${n}` : ""}`
  let n = 1
  const used = (dir: string) => existsSync(dir) && readdirSync(dir).some((f) => f.startsWith("workdir-"))
  while (used(path.join(RUNS, name(n)))) n += 1
  const dir = path.join(RUNS, name(n))
  mkdirSync(dir, { recursive: true })
  return dir
}

/** main runs the eval and returns the process exit code. */
export function main(argv: string[]): number {
  const args = parseEvalArgs(argv)
  const specs = loadSpecs()
  let ready: [TaskSpec, string][] = []
  const blocked: [string, string][] = []
  for (const spec of specs) {
    const [ok, why] = isReady(spec)
    if (ok) ready.push([spec, why])
    else blocked.push([spec.trajId, why])
  }
  if (args.list) {
    console.log(["READY (what the first eval runs):", ...ready.map(([s, why]) => `  ${s.trajId}: ${why}`)].join("\n"))
    console.log(["BLOCKED (container-required):", ...blocked.map(([id, why]) => `  ${id}: ${why}`)].join("\n"))
    return 0
  }
  if (ready.length === 0) return (console.error("eval: no READY tasks"), 1)
  if (args.tasks) {
    const wanted = new Set(args.tasks.split(",").map((p) => path.basename(p.trim()).split("-")[0]))
    ready = ready.filter(([s]) => wanted.has(s.trajId))
  }
  if (!existsSync(args.memory) || !statSync(args.memory).isDirectory()) {
    console.error(
      `eval: memory folder ${args.memory} missing — regenerate per docs/data-split.json in wazoobench-data before the paid run`,
    )
    return 1
  }

  const dir = outDir(args.memoryMode)
  const results: TaskResult[] = []
  for (const [index, [spec]] of ready.entries()) {
    for (const arm of args.arms === 2 ? (["memory", "control"] as const) : (["memory"] as const)) {
      const workdir = path.join(dir, `workdir-${spec.trajId}-${arm}`)
      rmSync(workdir, { recursive: true, force: true }) // never reuse a workdir across runs
      mkdirSync(workdir, { recursive: true })
      if (!prepWorkdir(spec, workdir)) {
        results.push({
          taskId: spec.trajId,
          arm,
          passed: false,
          error: "workdir prep failed",
          status: "prep-failed",
          turns: 0,
          tokens: {},
          seconds: 0,
        })
        continue
      }
      console.log(`eval: [${index + 1}/${ready.length}] ${spec.trajId} arm=${arm} ...`)
      const out = path.join(dir, `result-${spec.trajId}-${arm}.json`)
      const memory = arm === "memory" ? args.memory : null
      const result = redactResult(runTask(spec, { ...args, arm, memory, workdir, out }))
      if (arm === "memory" && args.memoryMode !== "folder") result.arm = `memory-${args.memoryMode}`
      results.push(result)
      writeFileSync(path.join(dir, "results.json"), JSON.stringify(results, null, 2))
    }
  }
  const readyRows = ready.map(([s, why]): [string, string] => [s.trajId, why])
  writeFileSync(path.join(dir, "report.md"), markdownReport(results, specs, readyRows, blocked))
  console.log(`eval: wrote ${dir}/results.json and ${dir}/report.md`)
  return 0
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
