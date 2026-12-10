/**
 * Secret scrubbing for persisted run outputs.
 *
 * The eval agent sometimes runs probe commands (env, printenv, cat) whose
 * output lands verbatim in result files; on 2026-11-06 that captured a live
 * DeepSeek key into a public commit. Match known secret env names AND the
 * common key shapes, so an unknown-but-shaped secret still gets caught.
 */

/** SECRET_ENV_NAMES are env vars whose `NAME=value` assignments get their value masked. */
export const SECRET_ENV_NAMES = [
  "DEEPSEEK_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "GH_TOKEN",
  "GITHUB_TOKEN",
  "WORLDS_PLATFORM_TOKEN",
  "WORLDS_TOKEN",
  "HUGGINGFACE_TOKEN",
  "MODAL_TOKEN_ID",
  "MODAL_TOKEN_SECRET",
  "ANYONE_SANDBOX_TOKEN",
  "SKYDIVE_SANDBOX_TOKEN",
  "GT_API_KEY",
  "OPENHACK_API_KEY",
  "ASSEMBLYAI_API_KEY",
]

/** redactSecrets masks secret-shaped material in one string. */
export function redactSecrets(text: string): string {
  let out = text
  for (const name of SECRET_ENV_NAMES) out = out.replaceAll(`${name}=`, `${name}=[REDACTED]`)
  // sk- keys (incl. hyphenated sk-ant-...), Bearer tokens and JWTs regardless of variable name
  out = out.replace(/sk-[A-Za-z0-9_-]{16,}/g, "sk-[REDACTED]")
  out = out.replace(/Bearer\s+[A-Za-z0-9_.-]{16,}/g, "Bearer [REDACTED]")
  out = out.replace(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "[REDACTED-JWT]")
  return out
}

/** redactResult applies redactSecrets to every string inside a JSON-like value. */
export function redactResult<T>(value: T): T {
  if (typeof value === "string") return redactSecrets(value) as T
  if (Array.isArray(value)) return value.map((item) => redactResult(item)) as T
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactResult(v)])) as T
  }
  return value
}
