/**
 * Sample merge-judge candidate pairs from dream items (task rules, preferences).
 *
 * Pairs are drawn within one kind, stratified by embedding cosine so most land
 * near the merge threshold, where paraphrases and hard negatives look alike.
 * Each item is used at most once. The held-out split is fixed here, before any
 * label exists, and stratified by band.
 */
import { createHash } from "node:crypto"
import { cosine } from "@/embedding-consolidation"

/** PairKind is the dream item kind both claims of a pair share. */
export type PairKind = "task-rule" | "user-preference"

/** MiningItem is one dream item that can appear in a pair. */
export interface MiningItem {
  kind: PairKind
  text: string
}

/** Band is a cosine range and how many pairs, and held-out pairs, to draw from it. */
export interface Band {
  name: string
  /** Inclusive lower cosine bound. Ignored for the random band. */
  min: number
  /** Exclusive upper cosine bound. Ignored for the random band. */
  max: number
  quota: number
  heldOut: number
  /** Pairs drawn uniformly at random instead of from near neighbors. */
  random?: boolean
}

/** CandidatePair is one mined pair, before any label. */
export interface CandidatePair {
  id: string
  kind: PairKind
  band: string
  cos: number
  split: "practice" | "held-out"
  a: string
  b: string
}

/**
 * DEFAULT_BANDS draws 200 pairs, 40 held out. Paraphrases are rare among dream items (the dream step already merges the
 * obvious ones) and sit mostly at cosine 0.90 and above, so that band is
 * weighted up. The 0.70 to 0.85 bands straddle the 0.73 merge threshold.
 */
export const DEFAULT_BANDS: Band[] = [
  { name: "peak", min: 0.9, max: 1.01, quota: 40, heldOut: 8 },
  { name: "top", min: 0.85, max: 0.9, quota: 40, heldOut: 8 },
  { name: "high", min: 0.78, max: 0.85, quota: 50, heldOut: 10 },
  { name: "mid", min: 0.7, max: 0.78, quota: 45, heldOut: 9 },
  { name: "low", min: 0.55, max: 0.7, quota: 10, heldOut: 2 },
  { name: "random", min: 0, max: 0, quota: 15, heldOut: 3, random: true },
]

/** seededRandom is mulberry32, a small seeded PRNG, so a seed always yields the same pairs. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** shuffle returns a Fisher-Yates shuffled copy of xs. */
export function shuffle<T>(xs: T[], rand: () => number): T[] {
  const out = [...xs]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const norm = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim()

/** pairId is a stable id from the two texts. It says nothing about band or split. */
export function pairId(a: string, b: string): string {
  const [x, y] = [norm(a), norm(b)].sort()
  return "m" + createHash("sha256").update(`${x}\0${y}`).digest("hex").slice(0, 10)
}

interface Scored {
  i: number
  j: number
  cos: number
}

/** Every within-kind pair of distinct texts, with its cosine. */
function scoreAllPairs(items: MiningItem[], vectors: ArrayLike<number>[]): Scored[] {
  const scored: Scored[] = []
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (items[i].kind !== items[j].kind || norm(items[i].text) === norm(items[j].text)) continue
      scored.push({ i, j, cos: cosine(vectors[i], vectors[j]) })
    }
  }
  return scored
}

/** sampleCandidatePairs draws each band's quota of within-kind pairs, using each item at most once. */
export function sampleCandidatePairs(
  items: MiningItem[],
  vectors: ArrayLike<number>[],
  options: { seed: number; bands?: Band[] }
): CandidatePair[] {
  if (items.length !== vectors.length) throw new Error("items and vectors differ in length")
  const bands = options.bands ?? DEFAULT_BANDS
  const rand = seededRandom(options.seed)
  const scored = shuffle(scoreAllPairs(items, vectors), rand)
  const used = new Set<number>()
  const out: CandidatePair[] = []
  for (const band of bands) {
    const inBand = band.random ? scored : scored.filter((s) => s.cos >= band.min && s.cos < band.max)
    const picked: Scored[] = []
    for (const s of inBand) {
      if (picked.length >= band.quota) break
      if (used.has(s.i) || used.has(s.j)) continue
      used.add(s.i).add(s.j)
      picked.push(s)
    }
    picked.forEach((s, n) => {
      const [a, b] = rand() < 0.5 ? [items[s.i].text, items[s.j].text] : [items[s.j].text, items[s.i].text]
      const split = n < band.heldOut ? "held-out" : "practice"
      out.push({ id: pairId(a, b), kind: items[s.i].kind, band: band.name, cos: s.cos, split, a, b })
    })
  }
  return shuffle(out, rand)
}
