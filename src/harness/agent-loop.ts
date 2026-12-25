/**
 * The task-agent loop, in-process, with a token ceiling. The provider owns
 * the wire format and the transcript; this loop only sees Turns.
 */
import { type AgentTool, BASH, bashTool, runTool } from "./agent-tools"
import { buildSystemPrompt, DEFAULT_COMPLETION_MARKER, hasCompletionMarker } from "./prompts"
import type { Provider, ToolResult, TokenUsage } from "./providers"
import { emptyUsage } from "./providers/types"

/** DEFAULT_TOKEN_CEILING is the per-task input + output token limit. */
export const DEFAULT_TOKEN_CEILING = 400_000

/** AgentOptions configures runAgent. */
export interface AgentOptions {
  /** The memory arm's Worlds tools; leave out for the control arm. */
  memoryTools?: AgentTool[]
  maxTurns?: number
  tokenCeiling?: number
  completionMarker?: string
}

/** BashOutput is one captured bash call. */
export interface BashOutput {
  command: string
  exit_code: number
  output: string
}

/** MemoryCall is one memory query, and how much text it put into the conversation. */
export interface MemoryCall {
  tool: string
  input: Record<string, unknown>
  ok: boolean
  output_chars: number
}

/** AgentRun is what runAgent captured. */
export interface AgentRun {
  status: "completed" | "budget-aborted"
  stop_reason: string
  final_message: string
  bash_outputs: BashOutput[]
  steps: Record<string, unknown>[]
  turns: number
  tokens: TokenUsage
  /** Evidence that the agent used its memory. */
  memory_calls: MemoryCall[]
  provider: string
  model: string
  transcript: unknown[]
}

function toolStep(name: string, callId: string, output: string, exitCode: number): Record<string, unknown> {
  const extra = { is_error: exitCode !== 0, exit_code: exitCode }
  return {
    source: "tool",
    name,
    observation: { results: [{ source_call_id: callId, content: output, extra }] },
  }
}

/** runAgent drives provider through one task in workdir until it finishes or a budget runs out. */
export async function runAgent(
  instruction: string,
  workdir: string,
  provider: Provider,
  opts: AgentOptions,
): Promise<AgentRun> {
  const memoryTools = opts.memoryTools ?? []
  const tools = [bashTool(workdir), ...memoryTools]
  const marker = opts.completionMarker ?? DEFAULT_COMPLETION_MARKER
  const ceiling = opts.tokenCeiling ?? DEFAULT_TOKEN_CEILING
  provider.start(buildSystemPrompt(memoryTools.length > 0), instruction, tools)
  const usage = emptyUsage()
  const bashOutputs: BashOutput[] = []
  const memoryCalls: MemoryCall[] = []
  const steps: Record<string, unknown>[] = []
  let final = ""
  let reason = "max-turns"
  let status: AgentRun["status"] = "completed"

  for (let turnNo = 1; turnNo <= (opts.maxTurns ?? 30); turnNo++) {
    const turn = await provider.step()
    usage.input_tokens += turn.usage.input_tokens
    usage.cached_input_tokens += turn.usage.cached_input_tokens
    usage.output_tokens += turn.usage.output_tokens
    if (usage.input_tokens + usage.output_tokens > ceiling) {
      status = "budget-aborted"
      reason = "token-ceiling"
      break
    }
    if (turn.calls.length === 0) {
      final = turn.text
      steps.push({ source: "agent", message: final })
      reason = turn.stop === "refusal" || turn.stop === "max_tokens" ? turn.stop : "final-answer"
      break
    }
    const toolCalls = turn.calls.map((c) => ({ tool_call_id: c.id, function_name: c.name, arguments: c.arguments }))
    steps.push({ source: "agent", message: turn.text, tool_calls: toolCalls })
    const results: ToolResult[] = []
    for (const call of turn.calls) {
      const { exitCode, output } = await runTool(tools, call.name, call.arguments)
      results.push({ call, exitCode, output })
      steps.push(toolStep(call.name, call.id, output, exitCode))
      if (memoryTools.some((t) => t.name === call.name)) {
        memoryCalls.push({ tool: call.name, input: call.arguments, ok: exitCode === 0, output_chars: output.length })
      }
      if (call.name !== BASH) continue
      const command = String(call.arguments.command ?? "")
      bashOutputs.push({ command, exit_code: exitCode, output })
      // The marker must appear in the agent's own COMMAND (echo COMPLETE_TASK...), never in its
      // OUTPUT: our first eval run had the agent `cat memory/MEMORY.md`, which quotes the marker,
      // and the run ended after 2 turns as "completed" without the task being attempted.
      if (hasCompletionMarker(command, marker)) {
        final = output
        reason = "completion-marker"
        break
      }
    }
    provider.addToolResults(results)
    if (reason === "completion-marker") break
  }

  return {
    status,
    stop_reason: reason,
    final_message: final,
    bash_outputs: bashOutputs,
    steps,
    turns: steps.length,
    tokens: usage,
    memory_calls: memoryCalls,
    provider: provider.name,
    model: provider.model,
    transcript: provider.transcript(),
  }
}
