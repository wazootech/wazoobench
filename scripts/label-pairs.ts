#!/usr/bin/env bun
/**
 * Label merge-judge candidate pairs in the browser, from the keyboard.
 *
 *   bun run scripts/label-pairs.ts                       # serve http://127.0.0.1:4747, or a free port
 *   bun run scripts/label-pairs.ts --export .local/merge-pairs/pairs-v2.json
 *
 * Serves on 127.0.0.1 only. Every answer is saved to --labels at once, so
 * closing the tab or the server loses nothing. The export has the shape of
 * the merge-pairs fixture (in wazoobench-data) plus band, cos, and split. It holds
 * gated corpus text: keep it under .local/.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { createLabelHandler } from "@/pair-label-server"
import { exportLabeledPairs, loadLabels } from "@/pair-labels"
import type { CandidatePair } from "@/pair-mining"

const { values } = parseArgs({
  options: {
    candidates: { type: "string", default: ".local/merge-pairs/candidates.json" },
    labels: { type: "string", default: ".local/merge-pairs/labels.json" },
    port: { type: "string", default: "4747" },
    export: { type: "string" },
  },
})
const candidates = (JSON.parse(readFileSync(values.candidates!, "utf-8")) as { pairs: CandidatePair[] }).pairs
const labels = loadLabels(values.labels!)

if (values.export) {
  const { pairs, unsure, unlabeled } = exportLabeledPairs(candidates, labels)
  const about = "Merge-judge pairs v2, mined by scripts/mine-merge-pairs.ts and labeled by a person with " +
    "scripts/label-pairs.ts. Gated corpus text: do not commit."
  writeFileSync(values.export, JSON.stringify({ about, pairs }, null, 1) + "\n")
  const merges = pairs.filter((p) => p.merge).length
  console.log(`${pairs.length} pairs (${merges} merge, ${pairs.length - merges} not) -> ${values.export}`)
  console.log(`left out: ${unsure} unsure, ${unlabeled} unlabeled`)
} else {
  const html = readFileSync(join(import.meta.dir, "label-pairs.html"), "utf-8")
  const handler = createLabelHandler({ candidates, labels, labelsPath: values.labels!, html })
  const serve = (port: number) => Bun.serve({ hostname: "127.0.0.1", port, fetch: handler })
  let server: ReturnType<typeof serve>
  try {
    server = serve(Number(values.port))
  } catch {
    server = serve(0) // the port is taken: let the OS pick a free one, and print it below
  }
  const done = Object.keys(labels.labels).length
  console.log(`Labeling ${candidates.length} pairs (${done} done) at http://127.0.0.1:${server.port}`)
  console.log(`Labels save to ${values.labels}. Ctrl+C to stop.`)
}
