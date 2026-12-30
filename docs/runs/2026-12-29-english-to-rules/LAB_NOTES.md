# Lab notes: English to exact rules

Times are local (PST). Written as the run went.

## 2026-12-29

### 22:59 Setup

- Deadline 02:15. Published packages: `@wazootech/sparql-engine` 0.5.20,
  `@wazootech/worlds-sdk` 0.16.14 (SHACL gate: `validateWrite`).
- **Hurdle:** no local generative model is installed, only the
  `nomic-embed-text` embedding model. **Resolution:** compare Claude models only
  (Haiku 5.5, Sonnet 5.6, Opus 5.6) through `claude -p`. **Open:** no local
  open model was measured.
- No `ANTHROPIC_*` variables are set, so the CLI uses the subscription. The
  harness also strips them.

### 23:00 Gate spikes

- **Hurdle:** `new WazooSparqlEngine(store)` failed with
  `undefined is not an object (source.kind)`. **Cause:** the constructor takes
  `{ store }`. **Resolved.**
- `validateWrite` works as a gate: facts go in as the patch, shapes come from
  the source, a `ShaclViolationError` means block.
- `sh:sparql` is rejected loudly (`InvalidShapesError`), so it cannot silently
  allow. SHACL is therefore limited to Core, and the prompt says so.
- **Gotcha found:** `validateWrite` reports only violations that are *new*. A
  shape with `sh:targetNode ex:action` and a required property that is absent
  "conforms", because the empty world already violated it. A gate author who
  writes that gets a silent allow. **Resolution:** the prompt requires
  `sh:targetClass ex:Action`; how often models obey is scored by behaviour.
- `xsd:date` comparisons work in the engine, so date rules are fair to SPARQL.

### 23:02 Headless isolation

- **Hurdle:** even with `--safe-mode`, `--setting-sources ""`,
  `--system-prompt` and `--tools ""`, a headless call still receives the
  account email and the working folder. **Resolution:** run from an empty temp
  folder, store only the parsed check and counts (never whole replies or
  prompts' context), and scan results before committing. **Open:** `--bare`
  would avoid it but needs an API key.

### 23:03 Cases and thresholds

- 33 rules, 297 cases, written by hand with constrained wordings, before any
  generation. Thresholds in `THRESHOLDS.md`, committed first.
- Hand-written reference checks agree with all 297 cases on the first run
  (`harness/check-cases.mjs`). Same author wrote both, so this shows internal
  consistency, not correctness.

### 23:08 Independent audit

- A fresh agent audited 14 sampled rules (124 cases) without seeing the
  reference checks: 0 definitely wrong, 2 debatable (r25 dashboard view, r28
  06:00 start). Both were marked `contested` (not scored for free English),
  before any result was read.
- It also found that r26's two wordings disagree about an old invoice that
  nobody asked to delete. No case covers it, so no score is affected. r26's
  "clear" tag is wrong for that corner.
