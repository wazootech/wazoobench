#!/usr/bin/env bun
/**
 * Mine merge-judge candidate pairs from the train-only dream items, for
 * labeling with scripts/label-pairs.ts. No spend: embeddings run locally.
 *
 *   bun run scripts/mine-merge-pairs.ts --claims ../wazoobench-data/claims.json
 *   bun run scripts/mine-merge-pairs.ts --claims ../wazoobench-data/claims.json --bands top-up --env-facts \
 *     --exclude .local/merge-pairs/candidates.json --seed 20261215 --out .local/merge-pairs/candidates-topup.json
 *
 * The claims come from a gated dataset, so the output goes to the gitignored
 * .local/ folder. Never commit it.
 */
import { dataPath } from "@/data-dir"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { parseArgs } from "node:util"
import { buildDreamReport, type ClaimBinding } from "@/dream"
import { loadEmbedder } from "@/embedders"
import type { Claim } from "@/extraction"
import {
  type CandidatePair,
  DEFAULT_BANDS,
  type MiningItem,
  norm,
  sampleCandidatePairs,
  TOP_UP_BANDS,
} from "@/pair-mining"

const { values } = parseArgs({
  options: {
    claims: { type: "string" },
    split: { type: "string", default: dataPath("docs", "data-split.json") },
    embedder: { type: "string", default: "ollama:nomic-embed-text" },
    seed: { type: "string", default: "20261214" },
    out: { type: "string", default: ".local/merge-pairs/candidates.json" },
    force: { type: "boolean", default: false },
    bands: { type: "string", default: "default" },
    "env-facts": { type: "boolean", default: false },
    exclude: { type: "string", multiple: true, default: [] },
  },
})
if (!values.claims) throw new Error("--claims <path to claims.json> is required")
if (existsSync(values.out!) && !values.force) {
  throw new Error(`${values.out} exists. New pairs would orphan its labels. Pass --force to replace it.`)
}

const presets: Record<string, typeof DEFAULT_BANDS> = { default: DEFAULT_BANDS, "top-up": TOP_UP_BANDS }
const bands = presets[values.bands!]
if (!bands) throw new Error(`--bands must be one of: ${Object.keys(presets).join(", ")}`)
// Claims already in an earlier batch are skipped, so batches never share a claim.
const readPairs = (path: string) => (JSON.parse(readFileSync(path, "utf-8")) as { pairs: CandidatePair[] }).pairs
const exclude = new Set(values.exclude!.flatMap(readPairs).flatMap((p) => [norm(p.a), norm(p.b)]))

const train = new Set((JSON.parse(readFileSync(values.split!, "utf-8")) as { train: string[] }).train)
const claims = (JSON.parse(readFileSync(values.claims, "utf-8")) as { claims: Claim[] }).claims
const bindings: ClaimBinding[] = claims.filter((c) => train.has(c.trajId))
const report = buildDreamReport(bindings)
const items: MiningItem[] = [
  ...report.taskRules.map((r) => ({ kind: "task-rule" as const, text: r.text })),
  ...report.userPreferences.map((p) => ({ kind: "user-preference" as const, text: p.text })),
  ...(values["env-facts"] ? report.environmentFacts : []).map((f) => ({
    kind: "environment-fact" as const,
    text: f.text,
  })),
]
console.log(`${bindings.length} train claims -> ${report.taskRules.length} task rules, ` +
  `${report.userPreferences.length} preferences, ${report.environmentFacts.length} environment facts` +
  (values["env-facts"] ? "" : " (skipped; pass --env-facts)"))

const embedder = await loadEmbedder(values.embedder!)
const vectors = await embedder.embed(items.map((i) => i.text))
const pairs = sampleCandidatePairs(items, vectors, { seed: Number(values.seed), bands, exclude })

for (const band of bands) {
  const inBand = pairs.filter((p) => p.band === band.name)
  const held = inBand.filter((p) => p.split === "held-out").length
  const short = inBand.length < band.quota ? ` (SHORT of ${band.quota})` : ""
  console.log(`  ${band.name.padEnd(6)} ${String(inBand.length).padStart(3)} pairs, ${held} held-out${short}`)
}
// Guarded: Bun 1.4 on Windows throws EEXIST from a recursive mkdir of an existing folder.
if (!existsSync(dirname(values.out!))) mkdirSync(dirname(values.out!), { recursive: true })
const envFacts = values["env-facts"]
const meta = {
  seed: Number(values.seed),
  embedder: values.embedder,
  claims: bindings.length,
  bands,
  envFacts,
  exclude: values.exclude,
}
writeFileSync(values.out!, JSON.stringify({ meta, pairs }, null, 1) + "\n")
console.log(`${pairs.length} pairs -> ${values.out}`)
