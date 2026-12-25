/**
 * DeepSeek task-agent provider: raw fetch against the OpenAI-compatible
 * chat-completions endpoint, plus the $1.00 balance pre-flight.
 */
import { balancePreflight } from "./deepseek-balance"
import { type ChatMessage, type ChatResponse, functionTool, parseToolCalls, RETRYABLE } from "./deepseek-wire"
import {
  emptyUsage,
  toolResultText,
  type Preflight,
  type Provider,
  type ToolCall,
  type ToolResult,
  type ToolSpec,
  type Turn,
} from "./types"

/** DEEPSEEK_API_BASE is the default DeepSeek endpoint. */
export const DEEPSEEK_API_BASE = "https://api.deepseek.com"

/** DeepSeekOptions configures a DeepSeekProvider. */
export interface DeepSeekOptions {
  model?: string
  apiKey: string
  apiBase?: string
  /** For tests: replaces the global fetch. */
  fetchFn?: typeof fetch
  /** For tests: base backoff in ms between retries. */
  backoffMs?: number
}

/** DeepSeekProvider drives a DeepSeek model through the agent loop. */
export class DeepSeekProvider implements Provider {
  readonly name = "deepseek"
  readonly model: string
  private readonly apiKey: string
  private readonly apiBase: string
  private readonly fetchFn: typeof fetch
  private readonly backoffMs: number
  private messages: ChatMessage[] = []
  private tools: object[] = []

  constructor(opts: DeepSeekOptions) {
    this.model = opts.model ?? "deepseek-v4-flash"
    this.apiKey = opts.apiKey
    this.apiBase = (opts.apiBase ?? DEEPSEEK_API_BASE).replace(/\/$/, "")
    this.fetchFn = opts.fetchFn ?? fetch
    this.backoffMs = opts.backoffMs ?? 2000
  }

  start(system: string, instruction: string, tools: ToolSpec[]): void {
    this.tools = tools.map(functionTool)
    this.messages = [
      { role: "system", content: system },
      { role: "user", content: instruction },
    ]
  }

  async step(): Promise<Turn> {
    const data = await this.chat({ model: this.model, messages: this.messages, tools: this.tools })
    const message = data.choices?.[0]?.message ?? {}
    const counts = data.usage ?? {}
    const usage = emptyUsage()
    usage.input_tokens = counts.prompt_tokens ?? 0
    usage.cached_input_tokens = counts.prompt_tokens_details?.cached_tokens ?? 0
    usage.output_tokens = counts.completion_tokens ?? 0
    const calls = parseToolCalls(message.tool_calls)
    const text = message.content ?? ""
    if (calls.length > 0) {
      this.messages.push({
        role: "assistant",
        content: text,
        tool_calls: calls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: JSON.stringify(c.arguments) },
        })),
      })
    }
    return { text, calls, usage, stop: calls.length > 0 ? "tool_use" : "end_turn" }
  }

  addToolResults(results: ToolResult[]): void {
    for (const r of results) this.messages.push({ role: "tool", tool_call_id: r.call.id, content: toolResultText(r) })
  }

  preflight(): Promise<Preflight> {
    return balancePreflight(this.apiBase, this.apiKey, this.fetchFn)
  }

  transcript(): unknown[] {
    return this.messages
  }

  /** chat POSTs one chat-completions request, retrying transient failures (5 attempts). */
  private async chat(payload: object): Promise<ChatResponse> {
    let backoff = this.backoffMs
    let last = ""
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const resp = await this.fetchFn(`${this.apiBase}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(600_000),
        })
        if (resp.ok) return (await resp.json()) as ChatResponse
        last = `HTTP ${resp.status}: ${(await resp.text().catch(() => "")).slice(0, 500)}`
        if (!RETRYABLE.has(resp.status)) break
      } catch (err) {
        last = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      }
      if (attempt < 5) await Bun.sleep(backoff)
      backoff = Math.min(backoff * 2, 60_000)
    }
    throw new Error(`DeepSeek API failed: ${last}`)
  }
}
