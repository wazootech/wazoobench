/**
 * DeepSeek account balance pre-flight: abort a run below $1.00 remaining.
 */
import type { Preflight } from "./types"

/** MIN_BALANCE_USD is the floor below which a DeepSeek run is refused. */
export const MIN_BALANCE_USD = 1.0

/**
 * CNY_PER_USD_FLOOR converts CNY balances to the USD floor. DeepSeek reports
 * balances in the currency they were topped up in; this is a conservative,
 * documented approximation, not a market quote.
 */
export const CNY_PER_USD_FLOOR = 7.0

interface BalanceInfo {
  currency?: string
  total_balance?: string | number
}

/** remainingUsd reads GET /user/balance as a USD-equivalent amount (null when unknown). */
export function remainingUsd(data: { balance_infos?: BalanceInfo[] }): { usd: number | null; detail: string } {
  const infos = data.balance_infos ?? []
  const detail = JSON.stringify(data)
  if (infos.length === 0) return { usd: null, detail }
  const total = infos.reduce((sum, info) => sum + Number(info.total_balance ?? 0), 0)
  const currencies = new Set(infos.map((info) => info.currency ?? "?"))
  const only = currencies.size === 1 ? [...currencies][0] : undefined
  if (only === "CNY")
    return { usd: total / CNY_PER_USD_FLOOR, detail: `remaining CNY ${total} (>= / ${CNY_PER_USD_FLOOR})` }
  if (only !== undefined) return { usd: total, detail: `remaining ${total} ${only}` }
  return { usd: null, detail }
}

/** balancePreflight fetches the balance and checks it against MIN_BALANCE_USD. */
export async function balancePreflight(apiBase: string, apiKey: string, fetchFn: typeof fetch): Promise<Preflight> {
  const resp = await fetchFn(`${apiBase}/user/balance`, {
    headers: { authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(60_000),
  })
  if (!resp.ok) throw new Error(`balance check HTTP ${resp.status}`)
  const { usd, detail } = remainingUsd((await resp.json()) as { balance_infos?: BalanceInfo[] })
  if (usd === null || usd < MIN_BALANCE_USD) {
    return { ok: false, detail: `balance below the $${MIN_BALANCE_USD.toFixed(2)} floor (${detail})` }
  }
  return { ok: true, detail }
}
