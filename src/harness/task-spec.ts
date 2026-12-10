/**
 * Task spec and check result shapes (tasks/*.json).
 */
import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"

/** ROOT is the repository root. */
export const ROOT = path.join(import.meta.dir, "..", "..")

/** TASKS is the folder of task spec JSON files, named <trajId>-<slug>.json. */
export const TASKS = path.join(ROOT, "tasks")

/** CheckSpec is one verifier check in a task spec. */
export interface CheckSpec {
  name: string
  /** Prose describing the check; may embed a r"regex" or quoted strings. */
  spec?: string
  command?: string
  asset?: string
  /** "root" copies a directory asset's files into the workdir root. */
  assetMode?: string
  locallyVerified?: boolean
  localVerification?: string
}

/** TaskSpec is a task spec file's fields the harness reads. */
export interface TaskSpec {
  trajId: string
  prompt: string
  family?: string
  tags?: string[]
  tokenCeiling?: number
  verifier?: { type?: string; checks?: CheckSpec[] }
  environment?: {
    setupScript?: string
    /** Directory the agent's bash actually works in, when not the workdir. */
    agentCwd?: string
    repo?: { url: string; dir?: string; commit?: string }
  }
}

/** CheckResult is one graded check; gradedBy says how, so no result is taken on faith. */
export interface CheckResult {
  name: string
  passed: boolean
  detail: string
  gradedBy: "agent-message" | "contract-command" | "workdir-artifact" | "container-required" | "ungradeable-spec"
  skipped?: boolean
}

/** readSpec parses one task spec file. */
export function readSpec(file: string): TaskSpec {
  return JSON.parse(readFileSync(file, "utf8")) as TaskSpec
}

/** specPath finds a task's spec file by trajId. */
export function specPath(trajId: string): string {
  const match = readdirSync(TASKS)
    .filter((f) => f.startsWith(`${trajId}-`) && f.endsWith(".json"))
    .sort()[0]
  if (!match) throw new Error(`no spec file for ${trajId}`)
  return path.join(TASKS, match)
}

/** loadSpecs reads the curated task specs (dropped ones, like t0124/t0339/t0720, stay on disk). */
export function loadSpecs(): TaskSpec[] {
  const curated = JSON.parse(readFileSync(path.join(ROOT, "docs", "curated-tasks.json"), "utf8")) as {
    tasks: { trajId: string }[]
  }
  const ids = new Set(curated.tasks.map((t) => t.trajId))
  return readdirSync(TASKS)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => readSpec(path.join(TASKS, f)))
    .filter((s) => ids.has(s.trajId))
}
