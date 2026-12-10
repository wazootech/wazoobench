/**
 * Runner workdir setup: clone the task's repo and deliver the memory arm's memory.
 */
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { type MemoryMode, resolveFamilyId, seedMemory } from "./memory-modes"
import { familySections } from "./memory-modes"
import { inlinePresenterBlock, pruneMemoryFolder } from "./presenter"
import { ENTRY_FILE } from "./prompts"
import { runShell } from "./shell"
import type { TaskSpec } from "./task-spec"

/** MemorySetup is the memory arm's delivered memory (or an error that aborts the run). */
export interface MemorySetup {
  memoryDir: string | null
  memoryUsed: boolean
  memoryStats: Record<string, unknown>
  error?: string
}

/** setupRepo clones the spec's repo at its pinned commit into the workdir; returns an error or null. */
export function setupRepo(spec: TaskSpec, workdir: string): string | null {
  const repo = spec.environment?.repo
  if (!repo) return null
  const dir = repo.dir ?? "repo"
  // The setupScript may have cloned already; reuse a pre-existing clone rather than clobbering it.
  const cmds = existsSync(path.join(workdir, dir, ".git")) ? [] : [`git clone --quiet ${repo.url} ${dir}`]
  if (repo.commit) cmds.push(`cd ${dir} && git checkout --quiet ${repo.commit}`)
  for (const cmd of cmds) {
    const run = runShell(cmd, { cwd: workdir, timeoutSeconds: 1800 })
    if (run.exitCode !== 0) return `repo setup failed: ${run.output.slice(-300)}`
  }
  console.error(repo.commit ? `runner: repo cloned at ${repo.commit}` : "runner: repo clone ready (no pinned commit)")
  return null
}

function inlineSetup(source: string, spec: TaskSpec): MemorySetup {
  const none = { memoryDir: null, memoryUsed: false, memoryStats: {} }
  if (!existsSync(path.join(source, ENTRY_FILE))) {
    return { ...none, error: "inline mode requires a memory folder to inject from" }
  }
  const family = resolveFamilyId(spec)
  const presenter = inlinePresenterBlock(source, family)
  if (!presenter) {
    // a presenter run with an empty block is just the control arm
    return { ...none, error: "inline mode matched no memory sections; aborting" }
  }
  const entryText = readFileSync(path.join(source, ENTRY_FILE), "utf8")
  const memoryStats = {
    full_entry_chars: Array.from(entryText).length,
    retained_chars: Array.from(presenter).length,
    sections_kept: familySections(entryText, family).map(([title]) => title),
  }
  return { memoryDir: null, memoryUsed: true, memoryStats }
}

/** setupMemory delivers memory per mode: seed the folder (folder, family + prune) or prepare inline rules. */
export function setupMemory(source: string | null, workdir: string, mode: MemoryMode, spec: TaskSpec): MemorySetup {
  if (source === null) return { memoryDir: null, memoryUsed: false, memoryStats: {} }
  if (mode === "inline") return inlineSetup(source, spec)
  const memoryUsed = seedMemory(source, workdir)
  const memoryDir = path.join(workdir, "memory")
  if (!memoryUsed) {
    const error = "memory folder has no usable MEMORY.md entry point; aborting"
    return { memoryDir: null, memoryUsed, memoryStats: {}, error }
  }
  if (mode !== "family") return { memoryDir, memoryUsed, memoryStats: {} }
  const stats = pruneMemoryFolder(memoryDir, resolveFamilyId(spec))
  console.log(
    `runner: family mode pruned memory (${stats.retained_chars}/${stats.full_entry_chars} chars, ` +
      `skills ${stats.skills_kept}/${stats.skills_total})`,
  )
  return { memoryDir, memoryUsed, memoryStats: { ...stats } }
}
