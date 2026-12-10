/**
 * Shell helpers: the agent's bash tool and the harness's own commands.
 */
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

/** MAX_OUTPUT_CHARS caps one bash tool result before it goes back to the model. */
export const MAX_OUTPUT_CHARS = 20_000

/** ShellResult is a finished command's exit code and combined stdout + stderr. */
export interface ShellResult {
  exitCode: number
  output: string
}

/** ShellOptions configures runShell. */
export interface ShellOptions {
  cwd?: string
  /** Seconds before the command is killed; it then reports exit code 124. */
  timeoutSeconds?: number
  /** `bash -lc` (login shell) when true, `bash -c` otherwise. */
  login?: boolean
  env?: Record<string, string | undefined>
}

/** truncate shortens text to limit characters, noting how much was cut. */
export function truncate(text: string, limit = MAX_OUTPUT_CHARS): string {
  if (text.length <= limit) return text
  return `${text.slice(0, limit)}\n... [truncated ${text.length - limit} chars]`
}

/** runShell runs one command in bash and never throws. */
export function runShell(command: string, opts: ShellOptions = {}): ShellResult {
  try {
    const proc = Bun.spawnSync(["bash", opts.login ? "-lc" : "-c", command], {
      cwd: opts.cwd,
      env: opts.env ?? process.env,
      stdout: "pipe",
      stderr: "pipe",
      timeout: (opts.timeoutSeconds ?? 600) * 1000,
    })
    const output = proc.stdout.toString() + proc.stderr.toString()
    if (proc.exitedDueToTimeout) {
      return { exitCode: 124, output: `bash: command timed out after ${opts.timeoutSeconds ?? 600}s` }
    }
    return { exitCode: proc.exitCode ?? 1, output }
  } catch (err) {
    return { exitCode: 1, output: `bash tool error: ${err instanceof Error ? err.message : String(err)}` }
  }
}

/** runBash is the agent's bash tool: a login shell, a 600 s limit and truncated output. */
export function runBash(command: string, cwd: string | undefined): ShellResult {
  const result = runShell(command, { cwd, login: true, timeoutSeconds: 600 })
  return { exitCode: result.exitCode, output: truncate(result.output) }
}

/** toolchainEnv puts the sandbox toolchains (Go, Bun, a task's venv) on PATH for contract commands. */
export function toolchainEnv(workdir: string): Record<string, string | undefined> {
  const env = { ...process.env }
  for (const extra of ["/usr/local/go/bin", path.join(homedir(), ".bun/bin")]) {
    if (existsSync(extra) && !(env.PATH ?? "").includes(extra)) env.PATH = `${extra}:${env.PATH ?? ""}`
  }
  // t0174: the workdir's venv python must win even under a fresh `bash -c`
  const venvBin = path.join(workdir, "pandas-dev__pandas", ".venv", "bin")
  if (existsSync(venvBin)) env.PATH = `${venvBin}:${env.PATH ?? ""}`
  return env
}
