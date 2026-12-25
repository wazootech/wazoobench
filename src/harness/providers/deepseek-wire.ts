/**
 * DeepSeek's OpenAI-compatible chat-completions wire format.
 */
import type { ToolCall, ToolSpec } from "./types"

/** RETRYABLE are HTTP statuses worth retrying. */
export const RETRYABLE = new Set([429, 500, 502, 503, 504])

/** functionTool puts a tool in OpenAI function format. */
export function functionTool(tool: ToolSpec): object {
  return {
    type: "function",
    function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
  }
}

/** ChatMessage is one OpenAI-style message in the DeepSeek transcript. */
export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool"
  content: string
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[]
  tool_call_id?: string
}

/** ChatResponse is the slice of a chat-completions response the provider reads. */
export interface ChatResponse {
  choices?: { message?: { content?: string | null; tool_calls?: RawToolCall[] } }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } }
}

/** RawToolCall is a tool call as the API returns it. */
export interface RawToolCall {
  id?: string
  function?: { name?: string; arguments?: string }
}

/** parseToolCalls turns raw tool_calls into ToolCalls, tolerating bad argument JSON. */
export function parseToolCalls(raw: RawToolCall[] | undefined): ToolCall[] {
  return (raw ?? []).map((call, i) => {
    let args: Record<string, unknown> = {}
    try {
      args = JSON.parse(call.function?.arguments || "{}") as Record<string, unknown>
    } catch {
      args = {}
    }
    return { id: call.id || `call_${i}`, name: call.function?.name || "bash", arguments: args }
  })
}
