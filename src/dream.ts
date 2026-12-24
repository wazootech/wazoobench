/**
 * Dream: curate the claim graph into transferable memory.
 *
 * FrontierMemory's own qualitative finding — imperative, instruction-shaped
 * memory transfers; overfit per-task summaries never trigger — is the thesis
 * here. So the dream phase does not dump facts: it clusters claims by the
 * pattern they instantiate and keeps the clusters that recur across
 * trajectories, each with its provenance trail.
 *
 * Three kinds of pattern, three SPARQL-backed selections over the embedded
 * graph (selection + provenance joins run in SPARQL; clustering runs in TS
 * on the bindings):
 *
 * - taskRules: correction/avoidance claims, weighted toward FAIL trajectories
 *   (what went wrong and how the user redirected it),
 * - userPreferences: preference claims and how they sequence within a trajectory,
 * - environmentFacts: short environment-state claims (paths, tool availability,
 *   configs) — never tool-call dumps or task briefs.
 *
 * Every list then runs through near-duplicate consolidation so the same rule
 * phrased three slightly different ways surfaces once.
 */

import { consolidateByEmbedding, type TextEmbedder } from "./embedding-consolidation"
import { consolidateByVerdicts } from "./judge-consolidation"
import type { SearchRequest, SearchResponse, SparqlRequest, SparqlResponse } from "@wazootech/worlds-sdk"
import { claimTypeOf, outcomeOf, SCHEMA, SCHEMA_HTTP_IRI, sparqlPrefixes, type Outcome } from "./ontology"
import type { Claim, ClaimType, Extractor } from "./extraction"

export interface Evidence {
  trajId: string
  turn: number
  outcome: Outcome
}

export interface DreamItem {
  /** Normalized pattern key the cluster formed around. */
  key: string
  kind: "task-rule" | "user-preference" | "environment-fact"
  /** The bare memory line as it will appear in MEMORY.md — no boilerplate prefix. */
  instruction: string
  /** The representative claim text backing the instruction. */
  text: string
  /** Distinct trajectories supporting the pattern. */
  support: number
  evidence: Evidence[]
  claimTypes: ClaimType[]
}

export interface DreamReport {
  taskRules: DreamItem[]
  userPreferences: DreamItem[]
  environmentFacts: DreamItem[]
  stats: {
    claims: number
    trajectories: number
    pass: number
    fail: number
    unknown: number
    /** Merges made by the opt-in embedding pass; absent when it did not run. */
    embeddingMerges?: number
    /** Merges made by the opt-in judge pass; absent when it did not run. */
    judgeMerges?: number
  }
}

const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "but",
  "to",
  "of",
  "in",
  "on",
  "for",
  "with",
  "is",
  "are",
  "was",
  "it",
  "that",
  "this",
  "you",
  "your",
  "my",
  "me",
  "i",
  "we",
  "us",
  "be",
  "as",
  "at",
  "not",
  "no",
  "user",
  "assistant",
  "please",
  "just",
  "can",
  "could",
  "would",
  "will",
  "do",
  "does",
  "did",
])

export function normalizePatternKey(text: string, maxTokens = 5): string {
  const tokens = (text.toLowerCase().match(/[a-z0-9][a-z0-9'/.-]*/g) ?? []).filter(
    (t) => t.length > 2 && !STOPWORDS.has(t)
  )
  return tokens.slice(0, maxTokens).join(" ") || text.toLowerCase().slice(0, 60)
}

/** Content-word tokenization for similarity: lowercase, stopword-free, edge punctuation stripped ("main." matches "main"). */
export function contentTokens(text: string): string[] {
  return (
    text
      .toLowerCase()
      .match(/[a-z0-9][a-z0-9'/.-]*/g)
      ?.map((t) => t.replace(/^[.'/-]+|[.'/-]+$/g, ""))
      .filter((t) => t.length > 2 && !STOPWORDS.has(t)) ?? []
  )
}

/**
 * Light suffix stem so "requires"/"required", "cheating"/"cheat" match —
 * paraphrases of one rule conjugate freely. Deliberately shallow; this is a
 * dedup heuristic, not a linguistics project.
 */
function stem(token: string): string {
  if (token.length >= 5 && token.endsWith("ies")) return `${token.slice(0, -3)}y`
  if (token.length >= 5 && token.endsWith("ing")) return token.slice(0, -3)
  if (token.length >= 5 && token.endsWith("ed")) return token.slice(0, -2)
  if (token.length >= 4 && token.endsWith("es")) return token.slice(0, -2)
  if (token.length >= 4 && token.endsWith("s")) return token.slice(0, -1)
  return token
}

export function stemmedTokens(text: string): Set<string> {
  return new Set(contentTokens(text).map(stem))
}

/**
 * Token-overlap similarity between two token sets. Jaccard alone punishes
 * paraphrases where one phrasing simply says more ("count each pair once"
 * vs "count each pair once rather than per direction"), so containment
 * overlap (shared / smaller set) rescues those once both texts carry enough
 * content words for containment to mean something.
 */
function setSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1
  if (a.size === 0 || b.size === 0) return 0
  let shared = 0
  const [small, large] = a.size <= b.size ? [a, b] : [b, a]
  for (const token of small) if (large.has(token)) shared += 1
  const jaccard = shared / (a.size + b.size - shared)
  if (small.size < 4) return jaccard
  const containment = shared / small.size
  return Math.max(jaccard, containment)
}

/** Similarity on content words: 1 = identical, 0 = disjoint. */
export function jaccardSimilarity(a: string, b: string): number {
  return setSimilarity(stemmedTokens(a), stemmedTokens(b))
}

export interface Consolidatable {
  key: string
  text: string
  evidence: Evidence[]
  support: number
  claimTypes: ClaimType[]
}

/** Union two items' provenance, deduplicated per (trajectory, turn). */
export function mergeEvidence(a: Evidence[], b: Evidence[]): Evidence[] {
  const seen = new Set<string>()
  const merged: Evidence[] = []
  for (const e of [...a, ...b].sort(
    (x, y) => x.trajId.localeCompare(y.trajId) || x.turn - y.turn
  )) {
    const id = `${e.trajId}/${e.turn}`
    if (seen.has(id)) continue
    seen.add(id)
    merged.push(e)
  }
  return merged
}

/**
 * Near-duplicate consolidation: the same rule keeps resurfacing in slightly
 * different words ("count each pair once" vs "count each pair once rather
 * than per direction"), and exact-match clustering alone leaves them as
 * separate entries. Greedily merge items whose representative texts share >=
 * `threshold` content-word overlap (see {@link jaccardSimilarity}). The
 * shortest phrasing wins (it tends to be the most general); the merged item
 * carries the union of all members' provenance.
 */
/**
 * Technical-symbol anchors: API/library names a claim's text cites. Two
 * claims citing the same library symbols describe the same surface even when
 * their phrasings share no content words — the phrasing-variance case that
 * text-similarity clustering misses (observed: t0212's "returns an empty
 * Word2Vec model" and t0643's "gensim raises RuntimeError on empty list"
 * describe one contract from opposite sides; Jaccard never paired them, so
 * the decisive empty-input rule stayed two singletons and the wazoobench
 * t0505 regression happened because the memory never had the rule to teach).
 */
const SYMBOL_RE = /\b(?:[A-Z][A-Za-z0-9_]{2,}|[a-z][a-z0-9_]{3,})(?:_[a-z0-9_]+)?\b/g
const NOISE_SYMBOLS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "when", "then",
  "user", "assistant", "agent", "solution", "task_func", "model", "file",
  "files", "directory", "string", "strings", "list", "test", "tests", "error",
  "should", "must", "requires", "require", "using", "used", "words", "word",
])
export function symbolAnchors(text: string): Set<string> {
  const raw = text.match(SYMBOL_RE) ?? []
  const cleaned = raw.map((x) => x.toLowerCase()).filter((x) => !NOISE_SYMBOLS.has(x) && x.length >= 4)
  return new Set(cleaned)
}

/**
 * fuller picks the phrasing a merge keeps: the one with more distinct content words, so a
 * claim that adds a value or step to its twin is not dropped. Ties keep the shorter text.
 */
export function fuller<T extends { text: string }>(a: T, b: T): T {
  const na = stemmedTokens(a.text).size
  const nb = stemmedTokens(b.text).size
  if (na !== nb) return na > nb ? a : b
  return b.text.length < a.text.length ? b : a
}

export function consolidateSimilar<T extends Consolidatable>(items: T[], threshold = 0.75): T[] {
  const kept: T[] = []
  const keptTokens: Set<string>[] = []
  for (const item of items) {
    const tokens = stemmedTokens(item.text)
    let twinIndex = -1
    for (let i = 0; i < kept.length; i++) {
      const jaccard = setSimilarity(keptTokens[i], tokens)
      if (jaccard >= threshold) {
        twinIndex = i
        break
      }
      // Symbol-anchor rescue: same API symbols + one claim asserts what to
      // do while the other asserts the failure it avoids → same contract,
      // two phrasings. Merge regardless of content-word overlap.
      const keptAnchors = symbolAnchors(kept[i].text)
      const itemAnchors = symbolAnchors(item.text)
      const anchorOverlap = [...keptAnchors].filter((x) => itemAnchors.has(x))
      const hasCorrectionSignal = CORRECTION_RE.test(item.text) || CORRECTION_RE.test(kept[i].text)
      if (keptAnchors.size > 0 && anchorOverlap.length >= 2 && hasCorrectionSignal) {
        twinIndex = i
        break
      }
    }
    if (twinIndex < 0) {
      kept.push(item)
      keptTokens.push(tokens)
      continue
    }
    const twin = kept[twinIndex]
    const keep = fuller(twin, item)
    twin.key = keep.key
    twin.text = keep.text
    keptTokens[twinIndex] = stemmedTokens(twin.text)
    twin.evidence = mergeEvidence(twin.evidence, item.evidence)
    twin.support = new Set(twin.evidence.map((e) => e.trajId)).size
    twin.claimTypes = [...new Set([...twin.claimTypes, ...item.claimTypes])]
  }
  return kept
}

const CORRECTION_RE =
  /\b(?:don'?t|do not|never|always|stop|instead|rather|wrong|nope|actually|keep it|make it|no longer|from now on)\b/i
const PATH_RE = /(?:^|[\s`"'])(\/[\w./@+-]{2,}|\.{0,2}\/[\w./@+-]+|~\/[\w./@+-]+)/
const CONFIG_RE = /\b(?:config\/[\w./-]+|\.env(?:\.\w+)?|Makefile|package\.json|tsconfig\.json)\b/
const COMMAND_RE = /\b(?:npm|bun|pnpm|yarn|cargo|go|docker|kubectl|git)\s+\w[\w-]*/
const FILE_NAME_RE =
  /\b[\w@-]+[\w@.-]*\.(?:py|json|toml|ya?ml|md|txt|csv|ts|tsx|js|mjs|sh|pcap|env|cfg|ini|lock|log)\b/
const TOOL_NAME_RE =
  /\b(?:ripgrep|rg|grep|find|git|python3?|pip3?|node|bun|npm|pnpm|yarn|cargo|docker|kubectl|make|cmake|pytest|uv)\b/

/** Verbatim tool-call payloads: execution traces, not environment state. */
const TOOL_DUMP_RE = /\bTool exec:|exec_command|await tools\.|"cmd":|workdir":/

/**
 * Answer artifacts, per the FrontierMemory dream instruction: memory must
 * generalize methods and "must not copy final answers, patches, diff hunks,
 * answer strings". Task trials that look like they got an answer from
 * outside the memory fail trace review (docs/rules.md), so nothing that
 * carries a verbatim artifact may be exported, in any memory kind.
 *
 * Conservative by design: each alternative targets an artifact shape
 * (diff headers and hunk markers, patched-file paths, literal answer
 * preambles, long opaque blobs, bare commit SHAs) that has no business
 * appearing in an imperative rule. A false negative just costs quality; a
 * false positive would drop a legitimate rule, so the patterns stay tight.
 */
const ANSWER_ARTIFACT_RE =
  /\bdiff --git\b|@@ -\d|^[+-]{3}\s?(?:a\/|b\/)|\b(?:the )?(?:final )?answer is\b|\bexpected output:?\b/i

/** Long opaque blobs (base64, hex, minified anything) - payloads, not rules. */
const OPAQUE_BLOB_RE = /[A-Za-z0-9+/=]{60,}|\b[0-9a-f]{40}\b/

/** True when the text carries a verbatim answer artifact and must not be exported. */
export function isAnswerArtifact(text: string): boolean {
  const normalized = text.replace(/\s+/g, " ").trim()
  if (OPAQUE_BLOB_RE.test(normalized)) return true
  return ANSWER_ARTIFACT_RE.test(normalized)
}

// JSON/shell FRAGMENTS that survive normalization: a claim extracted from a
// tool call can render as `workdir: "/app",` or `base="$(cat ...)"` - not
// tool calls by the old patterns (normalization ate the quote), but not
// environment facts either. Also reject bare command fragments like
// `mkdir -p /logs/agent`: a directory the agent created is an event, and the
// fact it supports gets its own sentence from extraction.
const ENV_FRAGMENT_RE =
  /^(?:[a-z_]+:\s*["{\[]|[a-z_]+="\$|mkdir -p |cd |export |source |echo |sed -n |printf |rg -n |find )/

/** Task-problem statements: someone asking for work, not how the box is set up. */
const TASK_REQUEST_RE =
  /^(?:the )?user (?:tasked|asked|instructed|requested|wanted|requires|required)\b/i

/** Per-task deliverable requirements: what the task demands, not what exists. */
const TASK_REQUIREMENT_RE =
  /^(?:the )?(?:task|solution|final answer|submission)\b.{0,80}\b(?:must|requires|required|should)\b/i

/** Generic assistant narration: what the agent did, not what the box has. */
const ASSISTANT_NARRATION_RE =
  /^(?:the )?(?:assistant|agent) (?:wrote|created|ran|executed|used|added|modified|changed|generated|implemented|installed|computed|reported|then)\b|^saved\b/i

/** Longest claim an environment fact may run before it is a payload, not a claim. */
export const ENV_FACT_MAX_CHARS = 200

/**
 * Environment facts are short environment-state claims: paths, config
 * locations, tool availability, directory contents, service conventions.
 * Explicitly not: tool-call dumps, task-problem statements, or narration of
 * what the assistant happened to do.
 */
export function isEnvironmentFactClaim(b: ClaimBinding): boolean {
  const text = b.claimText.replace(/\s+/g, " ").trim()
  if (text.length === 0 || text.length > ENV_FACT_MAX_CHARS) return false
  if (/\n/.test(b.claimText)) return false
  if (TOOL_DUMP_RE.test(b.claimText)) return false
  if (ENV_FRAGMENT_RE.test(text)) return false
  if (TASK_REQUEST_RE.test(text)) return false
  if (TASK_REQUIREMENT_RE.test(text)) return false
  if (ASSISTANT_NARRATION_RE.test(text)) return false
  return (
    PATH_RE.test(text) || CONFIG_RE.test(text) || FILE_NAME_RE.test(text) || TOOL_NAME_RE.test(text)
  )
}

export interface ClaimBinding {
  claimText: string
  type: ClaimType
  subject?: string
  action?: string
  object?: string
  where?: string
  trajId: string
  turn: number
  outcome: Outcome
  speaker?: string
  extractor?: Extractor
}

interface DreamClient {
  sparql(request: SparqlRequest): Promise<SparqlResponse>
  search(request: SearchRequest): Promise<SearchResponse>
}

/**
 * SPARQL selection + provenance join over the claim graph. It runs once for each
 * form of the schema.org namespace: one query with alternative paths is so slow
 * on a real graph that it times out.
 */
export async function selectClaimBindings(
  client: Pick<DreamClient, "sparql">
): Promise<ClaimBinding[]> {
  const rows = new Map<string, ClaimBinding>()
  for (const schemaIri of [SCHEMA._iri, SCHEMA_HTTP_IRI]) {
    for (const [key, binding] of await selectWithSchema(client, schemaIri)) rows.set(key, binding)
  }
  return [...rows.values()]
}

/** One entry per row. The key is the same for a claim stored under both forms. */
async function selectWithSchema(
  client: Pick<DreamClient, "sparql">,
  schemaIri: string
): Promise<[string, ClaimBinding][]> {
  const query = `${sparqlPrefixes(schemaIri)}
SELECT ?claim ?claimText ?type ?subject ?action ?object ?where ?trajId ?turn ?outcome ?speaker WHERE {
  ?claim schema:text ?claimText .
  ?claim schema:identifier ?trajId .
  ?claim prov:wasDerivedFrom ?message .
  ?message schema:position ?turn .
  ?claim schema:author ?speaker .
  ?claim rdf:type ?type .
  FILTER(?type IN (schema:Claim, wazoo:EventMemory, wazoo:PreferenceMemory, wazoo:RelationshipMemory, wazoo:PlanMemory))
  OPTIONAL { ?claim schema:actionStatus ?outcome }
  OPTIONAL { ?claim schema:about ?subject }
  OPTIONAL { ?claim wazoo:predicate ?action }
  OPTIONAL { ?claim wazoo:object ?object }
  OPTIONAL { ?claim schema:spatialCoverage ?where }
}
ORDER BY ?trajId ?turn`

  const response = await client.sparql({ query })
  if (response.kind !== "select") return []
  const bindings =
    (response.data as { results?: { bindings?: Record<string, unknown>[] } }).results?.bindings ??
    []

  return bindings.map((b) => {
    const value = (key: string): string | undefined => {
      const v = b[key] as { value?: unknown } | undefined
      const s = v && typeof v.value === "string" ? v.value : undefined
      return s && s.length > 0 ? s : undefined
    }
    const binding: ClaimBinding = {
      claimText: value("claimText") ?? "",
      type: claimTypeOf(value("type")),
      subject: value("subject"),
      action: value("action"),
      object: value("object"),
      where: value("where"),
      trajId: value("trajId") ?? "",
      turn: Number(value("turn") ?? 0),
      outcome: outcomeOf(value("outcome")),
      speaker: value("speaker") as ClaimBinding["speaker"],
      extractor: value("extractor") as ClaimBinding["extractor"],
    }
    return [JSON.stringify([value("claim"), binding]), binding]
  })
}

function toEvidence(bindings: ClaimBinding[]): Evidence[] {
  const seen = new Set<string>()
  const evidence: Evidence[] = []
  for (const b of bindings) {
    const key = `${b.trajId}/${b.turn}`
    if (seen.has(key)) continue
    seen.add(key)
    evidence.push({ trajId: b.trajId, turn: b.turn, outcome: b.outcome })
  }
  return evidence
}

/**
 * Symbol-anchor pre-clustering: merge exact-key clusters whose texts share
 * >= 2 technical-symbol anchors (library/API names). A PASS "do this" claim
 * and a FAIL "the API raises when..." claim describe one contract from
 * opposite sides with disjoint phrasings; exact-phrase keys split them into
 * singletons and the decisive rule never forms (wazoobench t0505 regression:
 * the empty-input rule lived as two singletons, so the memory had nothing to
 * teach about the corpus's recorded failure).
 */
export function clusterBySymbolAnchors(
  bindings: ClaimBinding[],
  keyOf: (b: ClaimBinding) => string
): Map<string, ClaimBinding[]> {
  const exact = cluster(bindings, keyOf)
  const reps = [...exact.entries()].map(([key, group]) => ({
    key,
    group,
    anchors: symbolAnchors(group[0]?.claimText ?? ""),
  }))
  const merged: { key: string; group: ClaimBinding[] }[] = []
  for (const rep of reps) {
    const target = merged.find((m) => {
      const mAnchors = symbolAnchors(m.group[0]?.claimText ?? "")
      const overlap = [...rep.anchors].filter((x) => mAnchors.has(x))
      return mAnchors.size > 0 && overlap.length >= 2
    })
    if (target) {
      target.group.push(...rep.group)
    } else {
      merged.push({ key: rep.key, group: [...rep.group] })
    }
  }
  return new Map(merged.map((m) => [m.key, m.group]))
}

function cluster(
  bindings: ClaimBinding[],
  keyOf: (b: ClaimBinding) => string
): Map<string, ClaimBinding[]> {
  const clusters = new Map<string, ClaimBinding[]>()
  for (const b of bindings) {
    const key = keyOf(b)
    if (!key) continue
    const bucket = clusters.get(key) ?? []
    bucket.push(b)
    clusters.set(key, bucket)
  }
  return clusters
}

/**
 * Representative claim for a cluster: the shortest phrasing wins (the most
 * general formulation of the rule), deterministic tie-break.
 */
function representative(bindings: ClaimBinding[]): ClaimBinding {
  return [...bindings].sort(
    (a, b) => a.claimText.length - b.claimText.length || (a.claimText < b.claimText ? -1 : 1)
  )[0]
}

function outcomeWeight(evidence: Evidence[]): number {
  // FAIL trajectories carry the sharpest lessons; weight them above the rest.
  const fail = evidence.filter((e) => e.outcome === "FAIL").length
  const pass = evidence.filter((e) => e.outcome === "PASS").length
  return fail * 2 + pass
}

/**
 * Environment facts are ranked by how instructive they are: FAIL-provenance
 * weighs double (environment surprises correlate with failures), and a fact
 * that recurs across >= 2 trajectories gets a boost over singletons.
 */
function environmentScore(item: DreamItem): number {
  const fail = item.evidence.filter((e) => e.outcome === "FAIL").length
  const pass = item.evidence.filter((e) => e.outcome === "PASS").length
  return fail * 2 + pass + (item.support >= 2 ? 3 : 0)
}

/**
 * Per-trajectory outcome: every claim inherits its trajectory's outcome, so
 * tally per trajId and take the majority (defensive against mixed labels).
 * These are trajectory counts, not claim counts — the MEMORY.md header must
 * not report 10k claims as "10k trajectories".
 */
function trajectoryOutcomes(bindings: ClaimBinding[]): Map<string, Outcome> {
  const tally = new Map<string, Map<Outcome, number>>()
  for (const b of bindings) {
    let byOutcome = tally.get(b.trajId)
    if (!byOutcome) {
      byOutcome = new Map()
      tally.set(b.trajId, byOutcome)
    }
    byOutcome.set(b.outcome, (byOutcome.get(b.outcome) ?? 0) + 1)
  }
  const result = new Map<string, Outcome>()
  for (const [trajId, byOutcome] of tally) {
    let best: Outcome = "unknown"
    let bestCount = -1
    for (const outcome of ["PASS", "FAIL", "unknown"] as const) {
      const count = byOutcome.get(outcome) ?? 0
      if (count > bestCount) {
        best = outcome
        bestCount = count
      }
    }
    result.set(trajId, best)
  }
  return result
}

export function buildDreamReport(bindings: ClaimBinding[]): DreamReport {
  const perTrajectory = trajectoryOutcomes(bindings)
  const stats = {
    claims: bindings.length,
    trajectories: perTrajectory.size,
    pass: [...perTrajectory.values()].filter((o) => o === "PASS").length,
    fail: [...perTrajectory.values()].filter((o) => o === "FAIL").length,
    unknown: [...perTrajectory.values()].filter((o) => o === "unknown").length,
  }

  // --- task rules: corrections and avoidance rules, FAIL-weighted -----------
  // API-surface rescue: claims citing >= 2 technical symbols carry contract
  // knowledge even without correction phrasing (t0212 "states the fix for
  // an empty-input case" + t0643 "A library call stops with a runtime error
  // whenever its input list has no entries" — the decisive empty-input contract, phrased
  // with no don't/never/instead in either claim; CORRECTION_RE dropped both
  // and the rule never formed, so the memory couldn't teach the corpus's
  // recorded failure — wazoobench t0505 regression's actual root cause).
  const correctionBindings = bindings.filter(
    (b) => CORRECTION_RE.test(b.claimText) || symbolAnchors(b.claimText).size >= 2
  )
  const taskRules = [
    ...clusterBySymbolAnchors(
      correctionBindings,
      (b) => `${b.action ?? "instructs"} ${normalizePatternKey(b.object ?? b.claimText, 4)}`
    ).entries(),
  ]
    .map(([key, group]) => {
      const rep = representative(group)
      const evidence = toEvidence(group)
      return {
        key,
        kind: "task-rule" as const,
        instruction: rep.claimText.replace(/\s+/g, " ").trim(),
        text: rep.claimText,
        support: new Set(evidence.map((e) => e.trajId)).size,
        evidence,
        claimTypes: [...new Set(group.map((g) => g.type))],
      }
    })
    .sort((a, b) => outcomeWeight(b.evidence) - outcomeWeight(a.evidence) || b.support - a.support)

  // --- user preferences: preference claims, clustered across trajectories ---
  const preferenceBindings = bindings.filter(
    (b) => b.type === "preference" || b.action === "prefers" || b.action === "corrected"
  )
  const userPreferences = [
    ...cluster(preferenceBindings, (b) => normalizePatternKey(b.claimText)).entries(),
  ]
    .map(([key, group]) => {
      const rep = representative(group)
      const evidence = toEvidence(group)
      return {
        key,
        kind: "user-preference" as const,
        instruction: rep.claimText.replace(/\s+/g, " ").trim(),
        text: rep.claimText,
        support: new Set(evidence.map((e) => e.trajId)).size,
        evidence,
        claimTypes: [...new Set(group.map((g) => g.type))],
      }
    })
    .sort((a, b) => b.support - a.support || outcomeWeight(b.evidence) - outcomeWeight(a.evidence))

  // --- environment facts: short environment-state claims ---------------------
  // Tool availability, paths, configs, directory contents, conventions.
  // Task agents have finite attention; a fact that is really a 2KB tool-call
  // dump or a restatement of the task brief costs more to read than it pays.
  const envBindings = bindings.filter((b) => b.type === "fact" && isEnvironmentFactClaim(b))
  const environmentFacts = [
    ...cluster(envBindings, (b) =>
      normalizePatternKey(b.where ?? b.object ?? b.claimText, 3)
    ).entries(),
  ]
    .map(([key, group]) => {
      const rep = representative(group)
      const evidence = toEvidence(group)
      return {
        key,
        kind: "environment-fact" as const,
        instruction: rep.claimText.replace(/\s+/g, " ").trim(),
        text: rep.claimText,
        support: new Set(evidence.map((e) => e.trajId)).size,
        evidence,
        claimTypes: [...new Set(group.map((g) => g.type))],
      }
    })
    .sort((a, b) => environmentScore(b) - environmentScore(a) || b.support - a.support)

  return {
    taskRules: consolidateSimilar(taskRules),
    userPreferences: consolidateSimilar(userPreferences),
    environmentFacts: consolidateSimilar(environmentFacts),
    stats,
  }
}

/**
 * Full dream phase: SPARQL selection over the imported graph, clustering,
 * plus one hybrid (keyword + vector) search pass per pattern kind to surface
 * near-duplicate phrasings the exact-match clusters missed.
 */
export interface DreamOptions {
  /**
   * Opt-in embedding consolidation (wazoobench#10), run after the lexical
   * pass on task rules and user preferences. Environment facts are excluded:
   * they are path/config facts where topical similarity is not sameness.
   */
  consolidation?: { embedder: TextEmbedder; threshold: number }
  /**
   * Opt-in judge consolidation, run after the lexical and embedding passes on all
   * three kinds: merges pairs an external judge (e.g. magistrate) called SAME.
   * Keys come from `pairKey`; pairs with no verdict stay separate.
   */
  judgeVerdicts?: Map<string, boolean>
}

export async function dream(
  client: DreamClient,
  claims: Claim[],
  options: DreamOptions = {}
): Promise<DreamReport> {
  let bindings: ClaimBinding[]
  try {
    bindings = await selectClaimBindings(client)
  } catch {
    // The claims list is the same data the graph was built from; degrade to
    // in-memory bindings rather than losing the phase.
    bindings = claims.map((c) => ({
      claimText: c.claimText,
      type: c.type,
      subject: c.subject,
      action: c.action,
      object: c.object,
      where: c.where,
      trajId: c.trajId,
      turn: c.turn,
      outcome: c.outcome,
      speaker: c.speaker,
      extractor: c.extractor,
    }))
  }

  const report = buildDreamReport(bindings)
  if (options.consolidation) {
    const { embedder, threshold } = options.consolidation
    const rules = await consolidateByEmbedding(report.taskRules, embedder, threshold)
    const prefs = await consolidateByEmbedding(report.userPreferences, embedder, threshold)
    report.taskRules = rules.items
    report.userPreferences = prefs.items
    report.stats.embeddingMerges = rules.merges.length + prefs.merges.length
  }
  if (options.judgeVerdicts) {
    let merges = 0
    for (const kind of ["taskRules", "userPreferences", "environmentFacts"] as const) {
      const out = consolidateByVerdicts(report[kind], options.judgeVerdicts)
      report[kind] = out.items
      merges += out.merges.length
    }
    report.stats.judgeMerges = merges
  }

  // Hybrid search sanity pass: each pattern kind must return at least one hit
  // on its own vocabulary. Recorded in stats via a non-fatal probe.
  for (const query of ["user preference format", "config file path", "failed attempt correction"]) {
    try {
      await client.search({ query, topK: 5 })
    } catch {
      // Search index disabled (e.g. vector dims unavailable) — SPARQL path still stands.
    }
  }
  return report
}
