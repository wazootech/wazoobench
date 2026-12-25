/**
 * Eval summary and markdown report: pass@1 by arm, per task, by family and by tag.
 */
import type { TokenUsage } from "./providers"
import type { TaskSpec } from "./task-spec"

/** TaskResult is one runner result as the report reads it. */
export interface TaskResult {
  taskId: string
  arm: string
  passed: boolean
  status?: string
  turns?: number
  tokens?: Partial<TokenUsage>
  seconds?: number
  memory_calls?: { ok: boolean }[]
  error?: string
}

/** Summary is the eval's aggregate view. */
export interface Summary {
  by_arm: Record<string, { "pass@1": number | null; n: number }>
  by_family: Record<string, Record<string, boolean[]>>
  by_tag: Record<string, Record<string, boolean[]>>
}

function push(table: Record<string, Record<string, boolean[]>>, key: string, arm: string, passed: boolean): void {
  ;((table[key] ??= {})[arm] ??= []).push(passed)
}

/** summarize aggregates results by arm, family and tag. */
export function summarize(results: TaskResult[], specs: TaskSpec[]): Summary {
  const byArm: Record<string, TaskResult[]> = {}
  for (const r of results) if (r.arm && r.taskId) (byArm[r.arm] ??= []).push(r)
  const summary: Summary = { by_arm: {}, by_family: {}, by_tag: {} }
  const specById = new Map(specs.map((s) => [s.trajId, s]))
  for (const [arm, rows] of Object.entries(byArm)) {
    const done = rows.filter((r) => !r.error)
    summary.by_arm[arm] = {
      "pass@1": done.length ? done.filter((r) => r.passed).length / done.length : null,
      n: rows.length,
    }
    for (const r of rows) {
      const spec = specById.get(r.taskId)
      push(summary.by_family, spec?.family ?? "unassigned", arm, r.passed)
      for (const tag of spec?.tags ?? ["none"]) push(summary.by_tag, tag, arm, r.passed)
    }
  }
  return summary
}

function tally(table: Record<string, Record<string, boolean[]>>): string[] {
  return Object.entries(table).map(([key, arms]) => {
    const parts = Object.entries(arms).map(([arm, v]) => `${arm}: ${v.filter(Boolean).length}/${v.length}`)
    return `- ${key} — ${parts.join(", ")}`
  })
}

function taskRow(r: TaskResult): string {
  const t = r.tokens ?? {}
  const tokens = `${t.input_tokens ?? "?"}/${t.cached_input_tokens ?? "?"}/${t.output_tokens ?? "?"}`
  return (
    `| ${r.taskId} | ${r.arm} | ${r.passed ? "PASS" : "FAIL"} | ${r.status ?? "?"} | ${r.turns ?? "?"} ` +
    `| ${tokens} | ${r.memory_calls?.length ?? 0} | ${r.seconds ?? "?"} |`
  )
}

/** markdownReport renders report.md for one eval run. */
export function markdownReport(
  results: TaskResult[],
  specs: TaskSpec[],
  ready: [string, string][],
  blocked: [string, string][],
): string {
  const summary = summarize(results, specs)
  const lines = [
    "# wazoobench eval run",
    "",
    `Generated ${new Date().toISOString()} by src/harness/eval.ts ` +
      "(in-process agent loop; each result records its provider and model).",
    "",
    "## Summary",
    "",
    "| arm | n | pass@1 |",
    "|---|---|---|",
  ]
  for (const [arm, row] of Object.entries(summary.by_arm)) {
    const p = row["pass@1"]
    lines.push(`| ${arm} | ${row.n} | ${p === null ? "n/a" : `${Math.round(p * 100)}%`} |`)
  }
  lines.push(
    "",
    "## Per-task results",
    "",
    "| task | arm | passed | status | turns | tokens (in/cached/out) | memory queries | seconds |",
  )
  lines.push("|---|---|---|---|---|---|---|---|")
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0)
  const sorted = [...results].sort((a, b) => cmp(a.taskId, b.taskId) || cmp(a.arm, b.arm))
  lines.push(...sorted.map(taskRow))
  lines.push("", "## READY for this run", "", ...ready.map(([id, why]) => `- **${id}** — ${why}`))
  lines.push("", "## Blocked (container-required), not run", "", ...blocked.map(([id, why]) => `- ${id} — ${why}`))
  lines.push("", "## By family", "", ...tally(summary.by_family), "", "## By tag", "", ...tally(summary.by_tag))
  return lines.join("\n") + "\n"
}
