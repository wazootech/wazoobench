/**
 * The provider contract for the task-agent loop.
 *
 * The loop is provider-neutral: it asks a provider for one model turn, runs
 * the tool calls that turn asks for, and hands the results back. Each
 * provider owns its own transcript, because the wire formats differ
 * (DeepSeek's OpenAI-compatible chat completions vs. Anthropic's Messages API).
 */

/** ToolSpec describes a tool to the model. */
export interface ToolSpec {
  name: string
  description: string
  /** JSON Schema of the tool's input. */
  inputSchema: Record<string, unknown>
  /** Asks the vendor to enforce the schema, where it can. */
  strict?: boolean
}

/** ToolCall is one tool call the model asked for. */
export interface ToolCall {
  id: string
  name: string
  arguments: Record<string, unknown>
}

/** ToolResult is the outcome of running one ToolCall. */
export interface ToolResult {
  call: ToolCall
  exitCode: number
  output: string
}

/** TokenUsage counts tokens; input_tokens includes cached ones. */
export interface TokenUsage {
  input_tokens: number
  cached_input_tokens: number
  output_tokens: number
}

/** Turn is one model turn, normalized across providers. */
export interface Turn {
  text: string
  calls: ToolCall[]
  usage: TokenUsage
  /** end_turn | tool_use | refusal | max_tokens | ... */
  stop: string
}

/** Preflight is a provider's go/no-go before any paid call. */
export interface Preflight {
  ok: boolean
  detail: string
}

/** Provider is one model vendor behind the agent loop. */
export interface Provider {
  readonly name: string
  readonly model: string
  /** start resets the transcript to the system prompt and the task instruction, and sets the tools. */
  start(system: string, instruction: string, tools: ToolSpec[]): void
  /** step asks the model for one turn and appends it to the transcript. */
  step(): Promise<Turn>
  /** addToolResults appends the tool results for the last turn's calls. */
  addToolResults(results: ToolResult[]): void
  /** preflight checks, before any paid call, that the account can afford a run. */
  preflight(): Promise<Preflight>
  /** transcript is the conversation so far, in the provider's wire format. */
  transcript(): unknown[]
}

/** toolResultText is the text a bash result is reported to the model as. */
export function toolResultText(result: ToolResult): string {
  return `exit_code=${result.exitCode}\n${result.output}`
}

/** emptyUsage is a zeroed TokenUsage. */
export function emptyUsage(): TokenUsage {
  return { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0 }
}
