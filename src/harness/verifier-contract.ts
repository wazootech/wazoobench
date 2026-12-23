/**
 * Contract-command checks: a spec's pinned check command, run in the workdir.
 */
import { cpSync, existsSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { dataPath } from "../data-dir"
import { runShell, toolchainEnv } from "./shell"
import type { CheckResult, CheckSpec, TaskSpec } from "./task-spec"

/** ASSETS is where verifier assets live, in the private data checkout. */
export const ASSETS = dataPath("src", "verifier-assets")

function findAsset(asset: string, trajId: string): string | null {
  const globbed = existsSync(ASSETS)
    ? readdirSync(ASSETS)
        .filter((d) => d.startsWith(`${trajId}-`))
        .sort()
        .map((d) => path.join(ASSETS, d, asset))
    : []
  const candidates = [
    path.join(ASSETS, asset),
    path.join(ASSETS, trajId, asset),
    path.join(ASSETS, `${trajId}-${asset}`),
    ...globbed,
  ]
  return candidates.find((c) => existsSync(c)) ?? null
}

function materialize(src: string, workdir: string, rootMode: boolean): void {
  const dest = path.join(workdir, path.basename(src))
  if (!statSync(src).isDirectory()) {
    if (!existsSync(dest)) cpSync(src, dest)
    return
  }
  if (!rootMode) {
    if (!existsSync(dest)) cpSync(src, dest, { recursive: true })
    return
  }
  // contract files must sit in the workdir root (Go module layout)
  for (const item of readdirSync(src)) {
    const target = path.join(workdir, item)
    if (!existsSync(target)) cpSync(path.join(src, item), target, { recursive: true })
  }
}

/** parseContractOutput reads "PASS name: detail" / "FAIL name: detail" lines into results. */
export function parseContractOutput(output: string): CheckResult[] {
  const results: CheckResult[] = []
  for (const line of output.split(/\r?\n/)) {
    if (!line.startsWith("PASS ") && !line.startsWith("FAIL ")) continue
    const rest = line.slice(5)
    const colon = rest.indexOf(":")
    const name = (colon >= 0 ? rest.slice(0, colon) : rest).trim()
    const detail = (colon >= 0 ? rest.slice(colon + 1) : "").trim().slice(0, 2000)
    results.push({ name, passed: line.startsWith("PASS "), detail, gradedBy: "contract-command" })
  }
  return results
}

/** contractCommand materializes the check's asset, runs its command, and grades the output. */
export function contractCommand(check: CheckSpec, spec: TaskSpec, workdir: string): CheckResult[] {
  if (check.asset) {
    const src = findAsset(check.asset, spec.trajId)
    if (src === null) {
      return [
        {
          name: check.name,
          passed: false,
          detail: `verifier asset not found: ${check.asset}`,
          gradedBy: "contract-command",
        },
      ]
    }
    materialize(src, workdir, check.assetMode === "root")
  }
  const run = runShell(check.command ?? "", { cwd: workdir, timeoutSeconds: 1800, env: toolchainEnv(workdir) })
  const output = run.output.slice(-20_000)
  const results = parseContractOutput(output)
  if (results.length > 0) return results
  return [{ name: check.name, passed: run.exitCode === 0, detail: output.slice(-2000), gradedBy: "contract-command" }]
}
