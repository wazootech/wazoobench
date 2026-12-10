/**
 * The task-agent loop, in-process, with a token ceiling. The provider owns
 * the wire format and the transcript; this loop only sees Turns.
 */
import { buildSystemPrompt, type PromptInputs } from "./agent-prompt"
import { DEFAULT_COMPLETION_MARKER, hasCompletionMarker } from "./prompts"
import type { Provider, ToolResult, TokenUsage } from "./providers"
import { emptyUsage } from "./providers/types"
import { runBash } from "./shell"

/** DEFAULT_TOKEN_CEILING is the per-task input + output token limit. */
export const DEFAULT_TOKEN_CEILING = 400_000

/** AgentOptions configures runAgent. */
export interface AgentOptions extends PromptInputs {
  maxTurns?: number
  tokenCeiling?: number
  completionMarker?: string
  /** Extra fields echoed into the result (family-mode prune stats etc.). */
  memoryStats?: Record<string, unknown>
}

/** BashOutput is one captured bash call. */
export interface BashOutput {
  command: string
  exit_code: number
  output: string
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
  memory_seeded: boolean
  memory_mode: string
  memory_stats: Record<string, unknown>
  /** Evidence the agent USED the memory (opened a skill file), not just read it. */
  memory_use_events: { kind: string; command: string }[]
  injection_chars: number
  provider: string
  model: string
  transcript: unknown[]
}

function toolStep(callId: string, output: string, exitCode: number): Record<string, unknown> {
  const extra = { is_error: exitCode !== 0, exit_code: exitCode }
  return {
    source: "tool",
    name: "bash",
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
  const { prompt, presenter } = buildSystemPrompt(opts)
  const marker = opts.completionMarker ?? DEFAULT_COMPLETION_MARKER
  const ceiling = opts.tokenCeiling ?? DEFAULT_TOKEN_CEILING
  provider.start(prompt, instruction)
  const usage = emptyUsage()
  const bashOutputs: BashOutput[] = []
  const memoryUse: AgentRun["memory_use_events"] = []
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
      const command = String(call.arguments.command ?? "")
      const result = runBash(command, workdir)
      results.push({ call, exitCode: result.exitCode, output: result.output })
      bashOutputs.push({ command, exit_code: result.exitCode, output: result.output })
      if (command.includes("memory/skills/") || (command.includes("skills/") && command.includes("memory"))) {
        memoryUse.push({ kind: "skill-open", command: command.slice(0, 200) })
      }
      steps.push(toolStep(call.id, result.output, result.exitCode))
      // The marker must appear in the agent's own COMMAND (echo COMPLETE_TASK...), never in its
      // OUTPUT: our first eval run had the agent `cat memory/MEMORY.md`, which quotes the marker,
      // and the run ended after 2 turns as "completed" without the task being attempted.
      if (hasCompletionMarker(command, marker)) {
        final = result.output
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
    memory_seeded: opts.memoryDir !== null,
    memory_mode: opts.memoryMode,
    memory_stats: opts.memoryStats ?? {},
    memory_use_events: memoryUse,
    injection_chars: opts.memoryMode === "inline" ? Array.from(presenter).length : 0,
    provider: provider.name,
    model: provider.model,
    transcript: provider.transcript(),
  }
}
