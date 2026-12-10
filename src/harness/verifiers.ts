/**
 * Grade a captured run against a task spec's checks. Every result records
 * HOW it was graded (gradedBy):
 *
 * - "agent-message"      string/regex presence in the final assistant message
 * - "contract-command"   a pinned check command executed in the workdir
 * - "workdir-artifact"   file states inside the workdir
 * - "container-required" skipped: needs the task container; passed=false,
 *                        skipped=true — never faked
 */
import { existsSync } from "node:fs"
import path from "node:path"
import { contractCommand } from "./verifier-contract"
import type { CheckResult, CheckSpec, TaskSpec } from "./task-spec"

/** messageCheck grades a chat-message check by its embedded r"regex", else its quoted strings. */
export function messageCheck(check: CheckSpec, finalMessage: string): CheckResult {
  const text = check.spec ?? ""
  const match = /r"([^"]+)"/.exec(text) ?? /r'([^']+)'/.exec(text)
  if (match) {
    const pattern = match[1]!
    let hit: boolean
    try {
      hit = new RegExp(pattern, "m").test(finalMessage)
    } catch (err) {
      return { name: check.name, passed: false, detail: `bad regex: ${String(err)}`, gradedBy: "agent-message" }
    }
    const detail = `regex '${pattern}' ${hit ? "found" : "absent"} in final message`
    return { name: check.name, passed: hit, detail, gradedBy: "agent-message" }
  }
  const quoted = [...text.matchAll(/"([^"\\]{6,})"/g)].map((m) => m[1]!)
  if (quoted.length > 0) {
    const misses = quoted.filter((q) => !finalMessage.includes(q))
    if (misses.length > 0) {
      const detail = `missing strings in final message: ${JSON.stringify(misses.slice(0, 3))}`
      return { name: check.name, passed: false, detail, gradedBy: "agent-message" }
    }
    return {
      name: check.name,
      passed: true,
      detail: "all quoted strings present in final message",
      gradedBy: "agent-message",
    }
  }
  const detail =
    "check spec has no machine-gradeable regex or quoted string; needs a container or an authored contract asset"
  return { name: check.name, passed: false, detail, gradedBy: "ungradeable-spec" }
}

/** artifactCheck grades a file-artifact check from the files the spec names. */
export function artifactCheck(check: CheckSpec, workdir: string): CheckResult {
  const mentioned = [...(check.spec ?? "").matchAll(/[A-Za-z0-9_./-]+\.(?:py|go|md|json|txt|yaml|toml)/g)].map(
    (m) => m[0],
  )
  // path.resolve, like Python's `workdir / name`: an absolute name (e.g. /tmp/plan.md) stands on its own
  const missing = mentioned.filter((name) => !existsSync(path.resolve(workdir, name)))
  if (mentioned.length > 0 && missing.length === 0) {
    const present = [...new Set(mentioned)].sort().slice(0, 5)
    return {
      name: check.name,
      passed: true,
      detail: `artifacts present: ${JSON.stringify(present)}`,
      gradedBy: "workdir-artifact",
    }
  }
  if (mentioned.length > 0) {
    const detail = `missing artifacts in workdir: ${JSON.stringify(missing.slice(0, 5))}`
    return { name: check.name, passed: false, detail, gradedBy: "workdir-artifact" }
  }
  return {
    name: check.name,
    passed: false,
    detail: "no file artifact named in the check spec",
    gradedBy: "ungradeable-spec",
  }
}

function skipped(name: string, detail: string): CheckResult {
  return { name, passed: false, skipped: true, detail, gradedBy: "container-required" }
}

function gradeOne(
  check: CheckSpec,
  spec: TaskSpec,
  workdir: string,
  finalMessage: string,
  seen: Map<string, CheckResult[]>,
) {
  const command = check.command
  if (command && check.locallyVerified === true) {
    // One contract script grades many named checks; run it once.
    const prior = seen.get(command)
    if (prior) return prior.filter((r) => r.name === check.name)
    const fresh = contractCommand(check, spec, workdir)
    seen.set(command, fresh)
    return fresh
  }
  if (check.locallyVerified === false && (check.localVerification ?? "").includes("container-required")) {
    return [skipped(check.name, "container-required; not graded locally")]
  }
  const vtype = spec.verifier?.type ?? ""
  if ((vtype === "chat-message-check" || vtype === "python-asserts") && !command)
    return [messageCheck(check, finalMessage)]
  if (vtype === "workbook-cell-check") return [skipped(check.name, "workbook container required")]
  return [artifactCheck(check, workdir)]
}

/** runChecks runs every check in the spec, skipping container-only ones honestly, de-duplicated by (gradedBy, name). */
export function runChecks(spec: TaskSpec, workdir: string, finalMessage: string): CheckResult[] {
  const seen = new Map<string, CheckResult[]>()
  const results = (spec.verifier?.checks ?? []).flatMap((check) => gradeOne(check, spec, workdir, finalMessage, seen))
  const keys = new Set<string>()
  return results.filter((r) => {
    const key = `${r.gradedBy}\u0000${r.name}`
    if (keys.has(key)) return false
    keys.add(key)
    return true
  })
}
