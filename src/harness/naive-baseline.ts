#!/usr/bin/env bun
/**
 * wazoobench naive baseline: the both-ways check on the swapped tasks.
 *
 * For t0188 and t0611 it builds two workdirs from the stored verifier assets
 * and runs the contract checks against both: INFORMED (the recorded PASS
 * solution) and NAIVE (a hand-written no-memory variant). The verifier
 * discriminates when naive fails at least one check while informed passes all
 * of them; a check that cannot discriminate is flagged, never faked.
 *
 * Zero API spend. Usage: bun run src/harness/naive-baseline.ts [--keep-workdirs]
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { buildT0611Workdirs, PYTHON } from "./naive-t0611"
import { runShell } from "./shell"
import { dataPath } from "../data-dir"
import { ASSETS } from "./verifier-contract"

const GO = existsSync("/usr/local/go/bin/go") ? "/usr/local/go/bin/go" : "go"

/** ArmReport is one variant's contract outcome. */
export interface ArmReport {
  exit_code: number
  pass: boolean
  failing_checks: string[]
  output_tail: string
}

/** TaskReport is one task's both-ways result. */
export interface TaskReport {
  task: string
  grader: string
  informed?: ArmReport
  naive?: ArmReport
  discriminates?: boolean
  flag?: string
}

function armReport(code: number, output: string, failing: string[]): ArmReport {
  return { exit_code: code, pass: code === 0, failing_checks: failing, output_tail: output.slice(-400) }
}

function checkT0188(workdirs: Record<string, string>): TaskReport {
  const report: TaskReport = { task: "t0188", grader: "go test ./... (authored contract test)" }
  for (const [label, dir] of Object.entries(workdirs) as ["informed" | "naive", string][]) {
    cpSync(
      path.join(ASSETS, "t0188-labelsort-contract/labelsort_contract_test.go"),
      path.join(dir, "labelsort_contract_test.go"),
    )
    const run = runShell(`${GO} test ./...`, { cwd: dir, timeoutSeconds: 1800 })
    const fails = run.output
      .split(/\r?\n/)
      .filter((l) => l.startsWith("--- FAIL"))
      .map((l) => (l.split(/\s+/)[2] ?? "").replace(/[()]+$/, ""))
    report[label] = armReport(run.exitCode, run.output, fails)
  }
  return report
}

function checkT0611(workdirs: Record<string, string>): TaskReport {
  const report: TaskReport = { task: "t0611", grader: "verifier-check.py (authored contract script)" }
  for (const [label, dir] of Object.entries(workdirs) as ["informed" | "naive", string][]) {
    const target = path.join(dir, "t0611-cache-contract")
    if (!existsSync(target)) cpSync(path.join(ASSETS, "t0611-cache-contract"), target, { recursive: true })
    const run = runShell(`${PYTHON} t0611-cache-contract/verifier-check.py`, { cwd: dir, timeoutSeconds: 1800 })
    const lines = run.output.split(/\r?\n/)
    let fails = lines.filter((l) => l.startsWith("FAIL ")).map((l) => l.slice(5).split(":")[0]!.trim())
    if (run.exitCode !== 0 && fails.length === 0) {
      // e.g. the naive variant has no cache module: the script dies on the import, failing every check
      const tail = lines.filter((l) => l.trim()).slice(-1)
      fails = [`<script aborted: ${tail[0] ? tail[0].slice(0, 160) : "no output"}>`]
    }
    report[label] = armReport(run.exitCode, run.output, fails)
  }
  return report
}

function finish(report: TaskReport): TaskReport {
  report.discriminates = Boolean(report.informed?.pass && !report.naive?.pass)
  if (!report.discriminates)
    report.flag = "informed must pass and naive must fail; a check that both pass cannot discriminate"
  const fails = JSON.stringify(report.naive?.failing_checks ?? [])
  console.log(
    `${report.task}: informed pass=${report.informed?.pass} naive pass=${report.naive?.pass} (naive fails: ${fails})`,
  )
  return report
}

/** main builds both variants of each task, grades them, and writes docs/naive-baseline-report.json in the data checkout. */
export function main(argv: string[]): number {
  let base: string
  if (argv.includes("--keep-workdirs")) {
    base = path.join(tmpdir(), "wazoobench-naive-baseline")
    rmSync(base, { recursive: true, force: true })
    mkdirSync(base, { recursive: true })
  } else {
    base = mkdtempSync(path.join(tmpdir(), "wazoobench-naive-"))
  }
  const t0188Dirs: Record<string, string> = {}
  for (const label of ["informed", "naive"]) {
    t0188Dirs[label] = path.join(base, `t0188-${label}`)
    cpSync(path.join(ASSETS, `t0188-labelsort-${label}`), t0188Dirs[label]!, { recursive: true })
  }
  const reports = [finish(checkT0188(t0188Dirs)), finish(checkT0611(buildT0611Workdirs(base, ASSETS)))]
  const out = dataPath("docs", "naive-baseline-report.json")
  writeFileSync(out, JSON.stringify(reports, null, 2))
  console.log(`wrote ${out}`)
  return reports.every((r) => r.discriminates) ? 0 : 1
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
