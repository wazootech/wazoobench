/**
 * Provider registry: pick DeepSeek or Claude by name.
 */
import { ClaudeProvider, type Effort } from "./claude"
import { DeepSeekProvider } from "./deepseek"
import type { Provider } from "./types"

/** ProviderName names a registered provider. */
export type ProviderName = "deepseek" | "claude"

/** PROVIDER_NAMES lists the registered providers. */
export const PROVIDER_NAMES: ProviderName[] = ["deepseek", "claude"]

/** PROVIDER_KEY_ENV is each provider's default API-key env var. */
export const PROVIDER_KEY_ENV: Record<ProviderName, string> = {
  deepseek: "DEEPSEEK_API_KEY",
  claude: "ANTHROPIC_API_KEY",
}

/** PROVIDER_KEY_REQUIRED says whether a run may start without the key env var (Claude also reads `ant` profiles). */
export const PROVIDER_KEY_REQUIRED: Record<ProviderName, boolean> = { deepseek: true, claude: false }

/** ProviderConfig is what makeProvider needs. */
export interface ProviderConfig {
  name: ProviderName
  model?: string
  apiKey?: string
  apiBase?: string
  /** claude only */
  effort?: Effort
}

/** isProviderName narrows a string to ProviderName. */
export function isProviderName(value: string): value is ProviderName {
  return (PROVIDER_NAMES as string[]).includes(value)
}

/** makeProvider builds the named provider. */
export function makeProvider(cfg: ProviderConfig): Provider {
  if (cfg.name === "claude") {
    return new ClaudeProvider({ model: cfg.model, apiKey: cfg.apiKey, apiBase: cfg.apiBase, effort: cfg.effort })
  }
  if (!cfg.apiKey) throw new Error("the deepseek provider needs an API key")
  return new DeepSeekProvider({ model: cfg.model, apiKey: cfg.apiKey, apiBase: cfg.apiBase })
}

export type { Provider, ToolCall, ToolResult, ToolSpec, TokenUsage, Turn } from "./types"
