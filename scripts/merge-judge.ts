#!/usr/bin/env bun
/**
 * Merge-pair test, two-stage arm (wazoobench#10): embeddings propose
 * candidates (cosine >= --candidate-threshold), an LLM judge confirms.
 * Final decision = lexical OR (candidate AND judge says same rule).
 *
 *   bun run scripts/merge-judge.ts --embedder ollama:nomic-embed-text \
 *     --candidate-threshold 0.73 --judge qwen2.5-coder:7b --out docs/runs/<dir>
 *
 * The judge runs on local Ollama (OLLAMA_HOST), temperature 0, thinking off.
 * --cutoff replaces the judge's own SAME/DIFFERENT with margin >= cutoff:
 *   --cutoff none   plain answer (default)
 *   --cutoff 4.4    a fixed margin cutoff
 *   --cutoff tune   tune on pairs with split "practice", score the rest
 *
 *   bun run scripts/merge-judge.ts --judge qwen3.5:0.8b --cutoff tune --pairs .local/merge-pairs/pairs-v2.json
 */
import { dataPath } from "@/data-dir"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { consolidateSimilar } from "@/dream"
import { cosine } from "@/embedding-consolidation"
import { loadEmbedder } from "@/embedders"
import { judgeWithOllama, tuneCutoff, type Verdict } from "@/merge-judge"

interface Pair { id: string; merge: boolean; kind: string; a: string; b: string; split?: string }

function lexicalMerges(a: string, b: string): boolean {
  const item = (key: string, text: string) => ({ key, text, evidence: [], support: 1, claimTypes: [] })
  return consolidateSimilar([item("a", a), item("b", b)]).length === 1
}

function score(pairs: Pair[], decisions: boolean[]) {
  let tp = 0, fp = 0, fn = 0, tn = 0
  pairs.forEach((p, i) => (decisions[i] ? (p.merge ? tp++ : fp++) : p.merge ? fn++ : tn++))
  const precision = tp + fp ? tp / (tp + fp) : 1
  const recall = tp + fn ? tp / (tp + fn) : 1
  return { tp, fp, fn, tn, precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0 }
}

const { values } = parseArgs({
  options: {
    pairs: { type: "string", default: dataPath("test", "fixtures", "merge-pairs", "pairs.json") },
    embedder: { type: "string", default: "ollama:nomic-embed-text" },
    "candidate-threshold": { type: "string", default: "0.73" },
    judge: { type: "string", default: "qwen2.5-coder:7b" },
    cutoff: { type: "string", default: "none" },
    out: { type: "string" },
  },
})
const all = (JSON.parse(await readFile(values.pairs!, "utf-8")) as { pairs: Pair[] }).pairs
const tune = values.cutoff === "tune"
const practice = all.filter((p) => p.split === "practice")
if (tune && practice.length === 0) throw new Error("--cutoff tune needs pairs with split \"practice\"")
const pairs = tune ? all.filter((p) => p.split !== "practice") : all
const t = Number(values["candidate-threshold"])
const embedder = await loadEmbedder(values.embedder!)
const started = performance.now()
const vectors = await embedder.embed(pairs.flatMap((p) => [p.a, p.b]))
const cos = pairs.map((_, i) => cosine(vectors[2 * i], vectors[2 * i + 1]))
const verdicts: Verdict[] = []
for (const p of pairs) verdicts.push(await judgeWithOllama(values.judge!, p.a, p.b))
const seconds = (performance.now() - started) / 1000
let cut: number | undefined
if (tune) {
  const pm: number[] = []
  for (const p of practice) pm.push((await judgeWithOllama(values.judge!, p.a, p.b)).margin)
  cut = tuneCutoff(pm, practice.map((p) => p.merge))
} else if (values.cutoff !== "none") cut = Number(values.cutoff)
if (cut !== undefined && Number.isNaN(cut)) throw new Error("--cutoff must be none, tune, or a number")
const judged = verdicts.map((v) => (cut === undefined ? v.saidSame : v.margin >= cut))
const lexical = pairs.map((p) => lexicalMerges(p.a, p.b))
const rows = {
  ...(cut === undefined ? {} : { "judge plain answer (no cutoff)": score(pairs, verdicts.map((v) => v.saidSame)) }),
  "judge alone (every pair)": score(pairs, judged),
  [`candidates: cos>=${t}`]: score(pairs, cos.map((c) => c >= t)),
  [`lexical OR (cos>=${t} AND judge)`]: score(pairs, pairs.map((_, i) => lexical[i] || (cos[i] >= t && judged[i]))),
}
const f = (x: number) => x.toFixed(2)
const md = [
  `# Two-stage merge test: ${values.embedder} candidates + ${values.judge} judge`, ``,
  ...(cut === undefined ? [] : [`Judge decision: margin >= ${f(cut)}` +
    (tune ? ` (tuned on ${practice.length} practice pairs; scored on the other ${pairs.length})` : ""), ``]),
  `| arm | P | R | F1 | tp/fp/fn/tn |`, `|---|---|---|---|---|`,
  ...Object.entries(rows).map(([k, r]) => `| ${k} | ${f(r.precision)} | ${f(r.recall)} | ${f(r.f1)} | ${r.tp}/${r.fp}/${r.fn}/${r.tn} |`),
  ``, `Judge wall time for ${pairs.length} pairs (local): ${seconds.toFixed(1)}s`, ``,
  `| id | merge | cos | margin | judge | final |`, `|---|---|---|---|---|---|`,
  ...pairs.map((p, i) => `| ${p.id} | ${p.merge ? "Y" : "-"} | ${f(cos[i])} | ${f(verdicts[i].margin)} | ` +
    `${judged[i] ? "SAME" : "diff"} | ${lexical[i] || (cos[i] >= t && judged[i]) ? "merge" : "-"} |`),
].join("\n")
console.log(md)
if (values.out) {
  await mkdir(values.out, { recursive: true })
  const slug = values.judge!.replace(/[^\w.-]/g, "_")
  await writeFile(join(values.out, `merge-judge-${slug}.md`), md)
}
