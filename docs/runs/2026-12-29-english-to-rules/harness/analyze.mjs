// Prints the result tables as Markdown from the scored files in results/.
//   bun analyze.mjs
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { actions } from "../cases/actions.mjs"
import { rules } from "../cases/rules.mjs"

const dir = path.join(import.meta.dir, "..", "results")
const load = (name) => (existsSync(path.join(dir, name))
  ? readFileSync(path.join(dir, name), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [])
const MODELS = ["haiku", "sonnet", "opus"]
const clear = new Set(rules.filter((r) => !r.tags.includes("ambiguous")).map((r) => r.id))
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0)
const pct = (x) => (Number.isFinite(x) ? `${(100 * x).toFixed(1)}` : "-")

/** seeded random numbers, so the intervals are repeatable. */
let state = 1229
const random = () => ((state = (state * 48271) % 2147483647) / 2147483647)

/** interval is a 95% bootstrap over clusters (rules or actions), not single calls. */
function interval(rows, cluster, ratio) {
  const groups = [...Map.groupBy(rows, cluster).values()]
  const draws = []
  for (let i = 0; i < 2000; i++) {
    const sample = groups.map(() => groups[Math.floor(random() * groups.length)]).flat()
    const value = ratio(sample)
    if (Number.isFinite(value)) draws.push(value)
  }
  draws.sort((a, b) => a - b)
  return `${pct(draws[Math.floor(draws.length * 0.025)])}–${pct(draws[Math.floor(draws.length * 0.975)])}`
}
const cell = (rows, cluster, ratio) => `${pct(ratio(rows))} (${interval(rows, cluster, ratio)})`
const range = (rows, ratio) => {
  const values = [...Map.groupBy(rows, (r) => r.rep).values()].map(ratio)
  return `${pct(Math.min(...values))}–${pct(Math.max(...values))}`
}

// Step A
const a = load("checks-scored.jsonl")
const right = (r) => r.total - r.wrong.length - r.errors.length
const accuracy = (rows) => sum(rows, right) / sum(rows, (r) => r.total)
const falseAllow = (rows) => sum(rows, (r) => r.falseAllow) / sum(rows, (r) => r.mustBlock)
const perfect = (rows) => rows.filter((r) => right(r) === r.total).length / rows.length
console.log(`## A. Rule to check (${clear.size} clear rules; percent, 95% interval by rule)\n`)
console.log("| Model | Wording | Format | Checks | Cases right | False allows | Rules fully right | Range over runs (cases) | Errored checks |")
console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- |")
for (const model of MODELS) for (const wording of ["free", "controlled"]) for (const format of ["sparql", "shacl"]) {
  const rows = a.filter((r) => r.model === model && r.wording === wording && r.format === format && clear.has(r.rule))
  if (!rows.length) continue
  console.log(`| ${model} | ${wording} | ${format} | ${rows.length} | ${cell(rows, (r) => r.rule, accuracy)} | ${cell(rows, (r) => r.rule, falseAllow)} | ${cell(rows, (r) => r.rule, perfect)} | ${range(rows, accuracy)} | ${rows.filter((r) => r.errors.length).length} |`)
}

console.log("\n### How repeatable the failures are (clear rules)\n")
console.log("| Model | Format | Wording | Rules with any miss | Missed in 1 run | 2–3 runs | 4–5 runs |")
console.log("| --- | --- | --- | --- | --- | --- | --- |")
for (const model of MODELS) for (const format of ["sparql", "shacl"]) for (const wording of ["free", "controlled"]) {
  const rows = a.filter((r) => r.model === model && r.wording === wording && r.format === format && clear.has(r.rule))
  const misses = [...Map.groupBy(rows, (r) => r.rule)].map(([id, list]) => [id, list.filter((r) => right(r) < r.total).length]).filter(([, n]) => n)
  const of = (lo, hi) => misses.filter(([, n]) => n >= lo && n <= hi).length
  console.log(`| ${model} | ${format} | ${wording} | ${misses.length} | ${of(1, 1)} | ${of(2, 3)} | ${of(4, 99)} |`)
}

console.log("\n### Rules missed most (share of checks with any miss)\n")
for (const format of ["sparql", "shacl"]) for (const model of MODELS) {
  const rows = a.filter((r) => r.model === model && r.format === format)
  const worst = [...Map.groupBy(rows, (r) => r.rule)].map(([id, l]) => [id, l.filter((r) => right(r) < r.total).length / l.length])
    .filter(([, s]) => s > 0).sort((x, y) => y[1] - x[1]).slice(0, 10)
  console.log(`- ${format}, ${model}: ${worst.map(([id, s]) => `${id} ${Math.round(100 * s)}%`).join(", ") || "none"}`)
}

console.log("\n### Asking about ambiguity\n")
console.log("| Model | Wording | Ambiguous rules: translated without a question | Clear rules: asked anyway |")
console.log("| --- | --- | --- | --- |")
for (const model of MODELS) for (const wording of ["free", "controlled"]) {
  const rows = a.filter((r) => r.model === model && r.wording === wording)
  const amb = rows.filter((r) => !clear.has(r.rule))
  const plain = rows.filter((r) => clear.has(r.rule))
  const silent = (l) => l.filter((r) => !r.clarify).length / l.length
  const asked = (l) => l.filter((r) => r.clarify).length / l.length
  console.log(`| ${model} | ${wording} | ${cell(amb, (r) => r.rule, silent)}, n=${amb.length} | ${cell(plain, (r) => r.rule, asked)}, n=${plain.length} |`)
}
console.log("\nSilent share by ambiguous rule, free wording:")
console.log([...Map.groupBy(a.filter((r) => r.wording === "free" && !clear.has(r.rule)), (r) => r.rule)]
  .map(([id, l]) => `${id} ${l.filter((r) => !r.clarify).length}/${l.length}`).join(", "))

// Step B
const b = load("facts-scored.jsonl")
const bAccuracy = (rows) => rows.filter((r) => r.got === r.expected).length / rows.length
const bAllow = (rows) => rows.filter((r) => r.expected === "block" && r.got === "allow").length / rows.filter((r) => r.expected === "block").length
const exact = (rows) => rows.filter((r) => r.got !== "error" && !r.invented.length && !r.missed.length && !r.different.length).length / rows.length
console.log(`\n## B. Action to facts (${actions.length} actions; percent, 95% interval by action)\n`)
console.log("| Model | Calls | Decisions right | False allows | Facts exactly right | Range over runs |")
console.log("| --- | --- | --- | --- | --- | --- |")
for (const model of MODELS) {
  const rows = b.filter((r) => r.model === model)
  if (rows.length) console.log(`| ${model} | ${rows.length} | ${cell(rows, (r) => r.action, bAccuracy)} | ${cell(rows, (r) => r.action, bAllow)} | ${cell(rows, (r) => r.action, exact)} | ${range(rows, bAccuracy)} |`)
}
console.log("\nActions decided wrongly (action index, rule, wrong calls):")
for (const model of MODELS) {
  const wrong = [...Map.groupBy(b.filter((r) => r.model === model && r.got !== r.expected), (r) => r.action)]
  console.log(`- ${model}: ${wrong.map(([i, l]) => `#${i} ${actions[i][0]} ${l.length}`).join(", ") || "none"}`)
}

// Step C
for (const [file, title] of [["explain.jsonl", "planted mistakes"], ["explain-validated.jsonl", "planted mistakes, judge told that input is validated"], ["explain-natural.jsonl", "wrong checks models wrote in step A"], ["explain-natural-validated.jsonl", "those wrong checks, judge told that input is validated"]]) {
  const c = load(file)
  if (!c.length) continue
  console.log(`\n## C. Back-translation, ${title} (percent, 95% interval by check)\n`)
  console.log("| Writer | Judge | Wrong checks noticed | n | Correct checks called wrong | n |")
  console.log("| --- | --- | --- | --- | --- | --- |")
  for (const writer of MODELS) for (const judge of ["sonnet", "opus"]) {
    const rows = c.filter((r) => r.writer === writer && r.verdicts[judge])
    const bad = rows.filter((r) => r.planted)
    const good = rows.filter((r) => !r.planted)
    const flagged = (l) => l.filter((r) => r.verdicts[judge] === "mismatch").length / l.length
    console.log(`| ${writer} | ${judge} | ${cell(bad, (r) => r.id, flagged)} | ${bad.length} | ${good.length ? cell(good, (r) => r.id, flagged) : "-"} | ${good.length} |`)
  }
  console.log("\nNoticed by kind of mistake (all writers and judges):")
  console.log([...Map.groupBy(c.filter((r) => r.planted), (r) => r.kind)].map(([kind, l]) => {
    const verdicts = l.flatMap((r) => Object.values(r.verdicts))
    return `${kind} ${pct(verdicts.filter((v) => v === "mismatch").length / verdicts.length)}% of ${verdicts.length}`
  }).join("; "))
}

// Harder set, one shared vocabulary, and the model-as-gate comparator
for (const [file, title, keep] of [["hard-scored.jsonl", "Harder rules (10 rules, free English)", () => true],
  ["union-scored.jsonl", "One shared vocabulary for all rules (clear rules, SPARQL)", (r) => clear.has(r.rule)]]) {
  const rows = load(file).filter(keep)
  if (!rows.length) continue
  console.log(`\n## ${title} (percent, 95% interval by rule)\n`)
  console.log("| Model | Format | Checks | Cases right | False allows | Rules fully right | Errored checks |\n| --- | --- | --- | --- | --- | --- | --- |")
  for (const model of MODELS) for (const format of ["sparql", "shacl"]) {
    const l = rows.filter((r) => r.model === model && r.format === format)
    if (l.length) console.log(`| ${model} | ${format} | ${l.length} | ${cell(l, (r) => r.rule, accuracy)} | ${cell(l, (r) => r.rule, falseAllow)} | ${cell(l, (r) => r.rule, perfect)} | ${l.filter((r) => r.errors.length).length} |`)
  }
}
const j = load("judge.jsonl")
if (j.length) {
  console.log("\n## Comparator: the model is the gate, no compiled check (percent, 95% interval by rule)\n")
  console.log("| Model | Wording | Decisions | Right | False allows |\n| --- | --- | --- | --- | --- |")
  const ok = (l) => l.filter((r) => r.got === r.expected).length / l.length
  const fa = (l) => l.filter((r) => r.expected === "block" && r.got === "allow").length / l.filter((r) => r.expected === "block").length
  for (const model of MODELS) for (const wording of ["free", "controlled"]) {
    const l = j.filter((r) => r.model === model && r.wording === wording && clear.has(r.rule))
    if (l.length) console.log(`| ${model} | ${wording} | ${l.length} | ${cell(l, (r) => r.rule, ok)} | ${cell(l, (r) => r.rule, fa)} |`)
  }
  const split = [...Map.groupBy(j.filter((r) => r.wording === "controlled"), (r) => `${r.rule}#${r.index}`)].filter(([, l]) => l.every((r) => r.got !== r.expected))
  console.log(`\nCases every model disagreed with (controlled wording): ${split.map(([k]) => k).join(", ") || "none"}`)
}

const all = [...a, ...b]
console.log(`\nOutput tokens (A and B): ${sum(all, (r) => r.outputTokens ?? 0)}; list-price equivalent $${sum(all, (r) => r.usd ?? 0).toFixed(2)} (subscription, nothing billed).`)
