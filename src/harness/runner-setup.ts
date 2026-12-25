/**
 * Runner workdir setup: clone the task's repo.
 */
import { existsSync } from "node:fs"
import path from "node:path"
import { runShell } from "./shell"
import type { TaskSpec } from "./task-spec"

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
