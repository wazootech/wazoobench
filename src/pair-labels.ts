/**
 * Human labels for merge-judge candidate pairs: validation, an atomically
 * saved store, and export to the merge-pairs fixture shape (`pairs.json` in wazoobench-data).
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import type { CandidatePair } from "@/pair-mining"

/** Label is a person's answer for one pair. */
export type Label = "same" | "different" | "unsure"

/** LabelEntry is one stored answer. */
export interface LabelEntry {
  label: Label
  /** Seconds from showing the pair to answering it. */
  seconds: number
  note?: string
  at: string
}

/** LabelFile is the labels file on disk, keyed by pair id. */
export interface LabelFile {
  version: 1
  labels: Record<string, LabelEntry>
}

const LABELS: readonly Label[] = ["same", "different", "unsure"]
const MAX_NOTE = 500

/** ParsedLabelPost is a valid post (a null entry clears the label) or an error message. */
export type ParsedLabelPost = { id: string; entry: LabelEntry | null } | { error: string }

/** parseLabelPost checks a POSTed label and returns the entry to store. */
export function parseLabelPost(body: unknown, knownIds: ReadonlySet<string>, now = new Date()): ParsedLabelPost {
  if (typeof body !== "object" || body === null) return { error: "body must be a JSON object" }
  const { id, label, seconds, note } = body as Record<string, unknown>
  if (typeof id !== "string" || !knownIds.has(id)) return { error: "unknown pair id" }
  if (label === null) return { id, entry: null }
  if (!LABELS.includes(label as Label)) return { error: "label must be same, different, unsure, or null" }
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    return { error: "seconds must be a non-negative number" }
  }
  if (note !== undefined && (typeof note !== "string" || note.length > MAX_NOTE)) {
    return { error: `note must be a string of at most ${MAX_NOTE} characters` }
  }
  const entry: LabelEntry = { label: label as Label, seconds: Math.round(seconds * 10) / 10, at: now.toISOString() }
  if (typeof note === "string" && note.trim()) entry.note = note.trim()
  return { id, entry }
}

/** loadLabels reads a labels file, or returns an empty one when the file does not exist. */
export function loadLabels(path: string): LabelFile {
  if (!existsSync(path)) return { version: 1, labels: {} }
  const parsed = JSON.parse(readFileSync(path, "utf-8")) as LabelFile
  if (parsed.version !== 1 || typeof parsed.labels !== "object") throw new Error(`${path}: not a version 1 label file`)
  return parsed
}

/** saveLabels writes to a sibling temp file, then renames it, so a crash never leaves half a file. */
export function saveLabels(path: string, file: LabelFile): void {
  const tmp = `${path}.tmp`
  writeFileSync(tmp, JSON.stringify(file, null, 1) + "\n")
  renameSync(tmp, path)
}

/** ExportedPair is one labeled pair in the v1 fixture shape, plus mining details. */
export interface ExportedPair {
  id: string
  merge: boolean
  kind: "paraphrase" | "hard-negative" | "easy-negative"
  source: "corpus"
  itemKind: CandidatePair["kind"]
  band: string
  cos: number
  split: CandidatePair["split"]
  a: string
  b: string
  note?: string
}

/** LabeledExport is the exported pairs and how many were left out. */
export interface LabeledExport {
  pairs: ExportedPair[]
  unsure: number
  unlabeled: number
}

/**
 * exportLabeledPairs joins candidates with labels. Unlabeled and unsure pairs are left out and
 * counted. `kind` follows the v1 fixture: merges are paraphrases, random-band
 * non-merges are easy negatives, other non-merges are hard negatives.
 */
export function exportLabeledPairs(candidates: CandidatePair[], file: LabelFile): LabeledExport {
  const pairs: ExportedPair[] = []
  let unsure = 0
  let unlabeled = 0
  for (const c of candidates) {
    const entry = file.labels[c.id]
    if (!entry) unlabeled++
    else if (entry.label === "unsure") unsure++
    else {
      const merge = entry.label === "same"
      const kind = merge ? "paraphrase" : c.band === "random" ? "easy-negative" : "hard-negative"
      const { id, band, cos, split, a, b } = c
      pairs.push({ id, merge, kind, source: "corpus", itemKind: c.kind, band, cos, split, a, b, note: entry.note })
    }
  }
  return { pairs, unsure, unlabeled }
}
