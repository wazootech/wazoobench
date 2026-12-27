/** Turns the log of one run into its numbers. */
import type { Call } from "./world"

/** Line is one event of Claude Code's stream, and when it arrived. */
export interface Line {
  at: number
  // The stream has many event shapes, and only a few fields are read here.
  event: { type: string; [key: string]: any }
}

/** covered is how long at least one of the spans was open, so that parallel waits count once. */
export function covered(spans: [start: number, end: number][]): number {
  let total = 0
  let until = -Infinity
  for (const [start, end] of spans.toSorted((a, b) => a[0] - b[0])) {
    total += Math.max(0, end - Math.max(start, until))
    until = Math.max(until, end)
  }
  return total
}

/** toolSpans pairs each tool call with its result. */
function toolSpans(lines: Line[]): [number, number][] {
  const open = new Map<string, number>()
  const spans: [number, number][] = []
  for (const { at, event } of lines)
    for (const part of Array.isArray(event.message?.content) ? event.message.content : []) {
      if (part.type === "tool_use") open.set(part.id, at)
      if (part.type === "tool_result" && open.has(part.tool_use_id)) spans.push([open.get(part.tool_use_id)!, at])
    }
  return spans
}

/** summarize gives the numbers that the issue asks for. Times are in milliseconds. */
export function summarize(totalMs: number, calls: Call[], lines: Line[]) {
  const result = lines.findLast(({ event }) => event.type === "result")?.event
  const waitMs = covered(calls.map((call) => [call.start, call.start + call.waitMs]))
  const usage = result?.usage ?? {}
  const statuses = calls.flatMap((call) => call.statuses)
  return {
    ended: result?.subtype ?? "killed",
    totalMs,
    worldWaitMs: Math.round(waitMs),
    worldShare: Math.round((waitMs / totalMs) * 1000) / 1000,
    toolMs: Math.round(covered(toolSpans(lines))),
    questions: calls.length,
    failedQuestions: calls.filter((call) => call.statuses.at(-1) !== 200).length,
    rateLimited: statuses.filter((status) => status === 429).length,
    busy: statuses.filter((status) => status === 503).length,
    pausedMs: calls.reduce((sum, call) => sum + call.pausedMs, 0),
    turns: result?.num_turns,
    tokens: {
      input: usage.input_tokens,
      cacheWrite: usage.cache_creation_input_tokens,
      cacheRead: usage.cache_read_input_tokens,
      output: usage.output_tokens,
    },
    listPriceUsd: result?.total_cost_usd,
  }
}
