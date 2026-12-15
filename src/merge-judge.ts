/**
 * LLM merge judge for the two-stage merge test (wazoobench#10): asks a local
 * Ollama model whether two memory claims state the same rule, and reads the
 * answer's log-probabilities so a cutoff can replace the model's own SAME/DIFFERENT.
 *
 * Small models can rank pairs well while answering SAME to every one of them
 * (docs/runs/2026-12-13-qwen35-judge). The margin logP(SAME) - logP(DIFFERENT)
 * keeps the ranking; a cutoff tuned on practice pairs turns it into a decision.
 */

/** judgePrompt is the merge-judge prompt for claims a and b. */
export const judgePrompt = (a: string, b: string) => `Two memory claims were extracted from agent trajectories.
Decide whether they state the SAME rule or fact, so that one memory line could replace both
without losing information. Claims about the same library or topic that state DIFFERENT
requirements are NOT the same. Two claims describing one contract from opposite sides
(the failure and its fix) ARE the same.

Claim A: ${a}
Claim B: ${b}

Answer with exactly one word: SAME or DIFFERENT.`

/** TopLogprob is one candidate first token and its log-probability, as Ollama returns it. */
export interface TopLogprob {
  token: string
  logprob: number
}

/** Verdict is the judge's plain answer plus its SAME-vs-DIFFERENT margin. */
export interface Verdict {
  saidSame: boolean
  /** logP(SAME) - logP(DIFFERENT) over the first answer token; each side floors at -30. */
  margin: number
}

const FLOOR = -30

function logSumExp(xs: number[]): number {
  if (xs.length === 0) return FLOOR
  const m = Math.max(...xs)
  return m + Math.log(xs.reduce((s, x) => s + Math.exp(x - m), 0))
}

/** answerMargin is logP(SAME) - logP(DIFFERENT), summing every first-token spelling of each answer. */
export function answerMargin(top: TopLogprob[]): number {
  const side = (prefix: string) =>
    logSumExp(top.filter((t) => t.token.trim().toUpperCase().startsWith(prefix)).map((t) => t.logprob))
  return side("SAM") - side("DIF")
}

/**
 * judgeWithOllama asks model for a verdict, with thinking off and a short answer cap:
 * thinking models (qwen3.5) otherwise reason for minutes per pair, or never answer.
 */
export async function judgeWithOllama(model: string, a: string, b: string, host?: string): Promise<Verdict> {
  const base = (host ?? process.env.OLLAMA_HOST ?? "http://localhost:11434").replace(/\/$/, "")
  const res = await fetch(`${base}/api/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model, prompt: judgePrompt(a, b), stream: false, think: false, logprobs: true, top_logprobs: 20,
      options: { temperature: 0, num_predict: 4 },
    }),
  })
  if (!res.ok) throw new Error(`ollama generate failed: HTTP ${res.status}`)
  const body = (await res.json()) as { response: string; logprobs?: { top_logprobs?: TopLogprob[] }[] }
  return { saidSame: /\bSAME\b/i.test(body.response), margin: answerMargin(body.logprobs?.[0]?.top_logprobs ?? []) }
}

/** tuneCutoff returns the margin cutoff with the best F1 on labeled pairs (the lowest on ties). */
export function tuneCutoff(margins: number[], merge: boolean[]): number {
  let best = { f1: -1, cut: Infinity }
  for (const cut of [...new Set(margins)].sort((x, y) => x - y)) {
    let tp = 0, fp = 0, fn = 0
    margins.forEach((m, i) => (m >= cut ? (merge[i] ? tp++ : fp++) : merge[i] && fn++))
    const f1 = tp ? (2 * tp) / (2 * tp + fp + fn) : 0
    if (f1 > best.f1) best = { f1, cut }
  }
  return best.cut
}
