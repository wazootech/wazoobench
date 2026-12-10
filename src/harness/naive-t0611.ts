/**
 * t0611 naive-baseline workdirs: vulture at its pinned base commit, patched
 * with the informed or the naive solution, installed editable.
 */
import { mkdirSync } from "node:fs"
import path from "node:path"
import { runShell } from "./shell"

/** VULTURE_BASE is the vulture commit just before the 2.15 release bump (see the t0611 spec). */
export const VULTURE_BASE = "ef9e6de"

/** PYTHON is the interpreter that installs vulture and runs the t0611 contract script. */
export const PYTHON = process.env.PYTHON ?? "python3"

function must(cmd: string, cwd: string, what: string): void {
  const run = runShell(cmd, { cwd, timeoutSeconds: 1800 })
  if (run.exitCode !== 0) throw new Error(`${what} failed: ${run.output.slice(-500)}`)
}

/** buildT0611Workdirs clones, patches and installs one vulture workdir per variant. */
export function buildT0611Workdirs(base: string, assets: string): Record<string, string> {
  const workdirs: Record<string, string> = {}
  for (const label of ["informed", "naive"]) {
    const dir = path.join(base, `t0611-${label}`)
    mkdirSync(dir, { recursive: true })
    must("git clone --filter=blob:none https://github.com/jendrikseipp/vulture .", dir, "vulture clone")
    must(`git checkout ${VULTURE_BASE}`, dir, `checkout ${VULTURE_BASE}`)
    must(`git apply ${path.join(assets, `t0611-cache-${label}`, `${label}-solution.patch`)}`, dir, `${label} patch`)
    must(
      `${PYTHON} -m pip install -q --no-build-isolation --break-system-packages -e .`,
      dir,
      `pip install -e for ${label}`,
    )
    workdirs[label] = dir
  }
  return workdirs
}
