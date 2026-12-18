/**
 * Judge consolidation: an opt-in pass that runs AFTER the lexical `consolidateSimilar`
 * and merges items a pair judge (e.g. magistrate) calls SAME.
 *
 * The judge runs outside this process. `candidatePairs` lists the pairs to judge,
 * an external scorer writes a verdict map, and `consolidateByVerdicts` applies it.
 * That keeps the memory build deterministic and the judge swappable.
 */
import { createHash } from "node:crypto"
import { mergeEvidence, stemmedTokens, type Consolidatable } from "./dream"

/** pairKey is order-independent, so A/B and B/A share one verdict. */
export const pairKey = (a: string, b: string) =>
  createHash("sha256").update([a, b].sort().join("\u0000")).digest("hex").slice(0, 16)

export interface JudgePair {
  key: string
  a: string
  b: string
}

export interface JudgeMerge {
  kept: string
  absorbed: string
}

function jaccard(a: Set<string>, b: Set<string>): number {
  let shared = 0
  for (const t of a) if (b.has(t)) shared++
  const union = a.size + b.size - shared
  return union === 0 ? 0 : shared / union
}

/**
 * candidatePairs lists every pair of items with stemmed-token Jaccard >= minOverlap.
 * The floor only bounds judge calls; the judge makes every merge decision.
 */
export function candidatePairs(items: Consolidatable[], minOverlap: number): JudgePair[] {
  const tokens = items.map((i) => stemmedTokens(i.text))
  const pairs: JudgePair[] = []
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (jaccard(tokens[i], tokens[j]) < minOverlap) continue
      pairs.push({ key: pairKey(items[i].text, items[j].text), a: items[i].text, b: items[j].text })
    }
  }
  return pairs
}

/**
 * consolidateByVerdicts merges greedily, with the same contract as consolidateByEmbedding:
 * each item joins the first kept item the judge called SAME against the kept item's
 * original text, the shorter phrasing wins, and provenance unions. Pairs with no
 * verdict stay separate.
 */
export function consolidateByVerdicts<T extends Consolidatable>(
  items: T[],
  verdicts: Map<string, boolean>
): { items: T[]; merges: JudgeMerge[] } {
  const kept: T[] = []
  const keptOriginal: string[] = []
  const merges: JudgeMerge[] = []
  for (const item of items) {
    const twinIndex = keptOriginal.findIndex((text) => verdicts.get(pairKey(text, item.text)) === true)
    if (twinIndex < 0) {
      kept.push(item)
      keptOriginal.push(item.text)
      continue
    }
    const twin = kept[twinIndex]
    merges.push({ kept: twin.text, absorbed: item.text })
    if (item.text.length < twin.text.length) {
      twin.key = item.key
      twin.text = item.text
    }
    twin.evidence = mergeEvidence(twin.evidence, item.evidence)
    twin.support = new Set(twin.evidence.map((e) => e.trajId)).size
    twin.claimTypes = [...new Set([...twin.claimTypes, ...item.claimTypes])]
  }
  return { items: kept, merges }
}

/** parseVerdicts reads a `{ [pairKey]: "same" | "different" }` map. */
export function parseVerdicts(json: string): Map<string, boolean> {
  const raw = JSON.parse(json) as Record<string, string>
  return new Map(Object.entries(raw).map(([k, v]) => [k, v === "same"]))
}
