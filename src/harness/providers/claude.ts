/**
 * Claude task-agent provider, on the official Anthropic SDK.
 *
 * Credentials resolve the SDK's usual way: ANTHROPIC_API_KEY, or an
 * `ant auth login` profile. Benchmark-integrity choices:
 *
 * - No server-side refusal fallbacks: a fallback re-runs the turn on a
 *   different model, which would silently mix models inside one measured
 *   run. A refusal is recorded as stop "refusal" instead.
 * - Thinking stays on (adaptive, the model default) and every assistant turn
 *   is sent back unchanged, thinking blocks included.
 * - No balance pre-flight exists for Claude; the per-task token ceiling is the guard.
 */
import Anthropic from "@anthropic-ai/sdk"
import { toolResultText, type Preflight, type Provider, type ToolResult, type Turn } from "./types"

/** Effort is an Anthropic output_config.effort level. */
export type Effort = "low" | "medium" | "high" | "xhigh" | "max"

/** EFFORTS lists the accepted Effort values. */
export const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"]

/** MessagesClient is the slice of the Anthropic client this provider uses (fakeable in tests). */
export interface MessagesClient {
  messages: { create(params: Anthropic.MessageCreateParamsNonStreaming): PromiseLike<Anthropic.Message> }
}

/** ClaudeOptions configures a ClaudeProvider. */
export interface ClaudeOptions {
  /** Default claude-opus-5-5, one of the models the benchmark accepts for official task runs. */
  model?: string
  apiKey?: string
  apiBase?: string
  effort?: Effort
  client?: MessagesClient
}

const TOOLS: Anthropic.Tool[] = [
  {
    name: "bash",
    description: "Run a shell command inside the task container. Returns the exit code, then stdout and stderr.",
    input_schema: {
      type: "object",
      properties: { command: { type: "string", description: "The shell command to run." } },
      required: ["command"],
      additionalProperties: false,
    },
    strict: true,
  },
]

/** ClaudeProvider drives a Claude model through the agent loop. */
export class ClaudeProvider implements Provider {
  readonly name = "claude"
  readonly model: string
  readonly effort: Effort
  private readonly client: MessagesClient
  private system = ""
  private messages: Anthropic.MessageParam[] = []

  constructor(opts: ClaudeOptions = {}) {
    this.model = opts.model ?? "claude-opus-5-5"
    this.effort = opts.effort ?? "high"
    this.client =
      opts.client ??
      new Anthropic({
        ...(opts.apiKey ? { apiKey: opts.apiKey } : {}),
        ...(opts.apiBase ? { baseURL: opts.apiBase } : {}),
      })
  }

  start(system: string, instruction: string): void {
    this.system = system
    this.messages = [{ role: "user", content: instruction }]
  }

  async step(): Promise<Turn> {
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 16_000,
      system: this.system,
      tools: TOOLS,
      messages: this.messages,
      output_config: { effort: this.effort },
      cache_control: { type: "ephemeral" },
    })
    const u = response.usage
    const cacheRead = u.cache_read_input_tokens ?? 0
    const usage = {
      input_tokens: u.input_tokens + cacheRead + (u.cache_creation_input_tokens ?? 0),
      cached_input_tokens: cacheRead,
      output_tokens: u.output_tokens,
    }
    this.messages.push({ role: "assistant", content: response.content })
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n")
    const stop = response.stop_reason ?? "end_turn"
    const calls =
      stop !== "tool_use"
        ? []
        : response.content.flatMap((b) =>
            b.type === "tool_use"
              ? [{ id: b.id, name: b.name, arguments: { ...(b.input as Record<string, unknown>) } }]
              : [],
          )
    return { text, calls, usage, stop }
  }

  addToolResults(results: ToolResult[]): void {
    if (results.length === 0) return
    this.messages.push({
      role: "user",
      content: results.map((r) => ({
        type: "tool_result" as const,
        tool_use_id: r.call.id,
        content: toolResultText(r),
        is_error: r.exitCode !== 0,
      })),
    })
  }

  preflight(): Promise<Preflight> {
    return Promise.resolve({ ok: true, detail: "no balance endpoint; the token ceiling is the guard" })
  }

  transcript(): unknown[] {
    return this.messages
  }
}
