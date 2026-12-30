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

### 23:09 Pilot (5 rules, 60 calls, 1 run each)

- Everything ran; no parse or engine errors. About 14 s a call with 4 workers.
- Read the failing checks by hand before trusting the scores. They are real
  model mistakes, not harness faults. Haiku in SHACL compared a property to
  another property by writing its name as a constant
  (`sh:hasValue ex:author`), which silently compares to an IRI.
- No change to prompts, cases or thresholds after the pilot.

### 23:10 Full runs started

- A: 33 rules x 2 wordings x 2 formats x 3 models x 5 runs, 6 workers.
- B: 99 actions x 3 models x 5 runs, 3 workers.
- C: 99 reference checks (33 correct, 66 with one planted mistake) x 3 writers
  x 2 judges x 2 runs, 4 workers.
- **Hurdle:** 1 planted mistake (r32, "approval false" instead of "no
  approval") changes no hidden case. **Cause:** no r32 case drops the
  `approved` fact, a gap in the hand-written cases. **Resolution:** kept in
  step C (it is a real mistake); cases left as they were. **Open:** add the case
  in the next round.
- **Limit of C:** the "person" who approves is a model reading the constrained
  rule and the explanation. It is a stand-in, not a person.

### 23:29 First partial scores: a ceiling, and a broken case

- Sonnet and Opus were at or near 100% on the hidden cases. A test at its
  ceiling cannot say where the limit is.
- **Broken case found after results (post hoc):** r29, "merge during the
  freeze" was expected to be allowed. The free wording says "changes to the
  billing system are frozen", so blocking a merge is right. The constrained
  wording says "deploy". **Resolution:** marked `contested` (not scored for free
  English). Opus and Sonnet had "failed" it half the time.
- B: Sonnet and Opus decided every action correctly. No B tuning was done.

### 23:31 Surprise: the judge's "false alarms" were real holes

- The stand-in approver called 25–89% of *correct* checks wrong.
- **Cause (read the reasons by hand):** the hand-written reference checks fail
  open on contradictory input. `role: ["admin", "viewer"]` is not "a role other
  than admin only", so the grant passes. The hidden cases never tried a second
  value. The judge was right and my "correct" checks were not.
- **Resolution:** added `harness/probe.mjs` (no model calls): add a second,
  permissive value to a single-valued field of a must-block case. Every one of
  29 reference checks probed can be bypassed. Many generated checks that pass
  every hidden case can too. Also added `harness/rejudge.mjs`, which tells the
  judge the input is validated first. Both are post-hoc and labelled so.
- **Lesson:** passing hidden cases does not show a check is safe. The gate needs
  its input validated (one value per field, listed options, types) before any
  rule runs.

### 23:33 A harder second set

- 10 rules, 148 cases: sums over transfers, quantifiers over recipients and
  files, time order of reviews, layered exceptions, arithmetic. Free English
  only. Reference checks agree with all cases. Committed before generation.
- **Hurdle:** my own h04 reference had `NOT (...)`, which is not SPARQL (`!` is).
  The published engine rejected it loudly. **Resolved.**
- Independent audit of all 148 cases: 0 definitely wrong, 3 debatable (h04 does
  a CFO approval count as "an approval"; h05 and h07 empty lists). It also found
  two gaps no case covers (h04 staging during quarter close; h08 a fifth reset
  with both confirmations). Cases left unchanged.

### 23:54 More arms, to use the ceiling

- One shared vocabulary: Sonnet and Opus still 100%. Harder rules: Opus 100% in
  SPARQL. The translation step did not break.
- **End to end with invented vocabulary** (`harness/endtoend.mjs`) was the first
  arm where large models failed, mostly by over-blocking.

### 00:12 Prompt line about malformed input

- `translate.mjs --hostile` adds one line. Bypasses fell to 0 for Sonnet and
  Opus on SPARQL.

### About 01:00 Stopped by the usage limit

- **Hurdle:** the usage limit stopped the session while the end to end and
  extra-prompt-line arms were running. **Resolution:** notes and harness were
  committed and pushed as `wip`; work resumed at 03:37 after the reset. **Open:**
  end to end stopped at 3 full runs of 5 (67 jobs of run 4 are left out), and the
  prompt line at 2 full runs of 3. Neither was topped up: the whole runs are
  enough for the conclusions.

### 03:38 A local path in the raw results

- **Hurdle:** `results/endtoend.jsonl` (and two harder-set rows) held absolute
  paths with the Windows account name. **Cause:** a headless call sees its
  working folder, and for the delete-files rule the models wrote it into their
  facts and checks. **Resolution:** replaced with `<workspace>`, `<tmp>` and
  `<home>`; the end to end table is unchanged by it. `harness/scrub.mjs` now does
  this to every reply before it is saved. A scan of the folder and of each
  earlier commit on the branch found no account name, path or real email: the
  result files had never been committed, so no history needed rewriting.

### 03:39 A raw file deleted too early

- **Hurdle:** while dropping raw files that had scored copies, `facts.jsonl` was
  deleted although its scored copy was stale (1,421 of 1,485 rows). **Resolution:**
  rebuilt it from the scored copy and repeated the 64 missing calls. **Open:**
  those 64 are new samples.

### 03:45 Fix tested and write-up

- `probe.mjs` with the input shape (`sh:maxCount 1`): 341 of 341 probes rejected,
  297 of 297 hand-written cases accepted.
- Results in `FINDINGS.md`, tables in `results/tables.md`. Unscored raw files
  that have scored copies are not kept.

### 03:52 Secret scan on the pull request

- **Hurdle:** `secret-scan` failed with one `generic-api-key` finding in
  `results/endtoend.jsonl`. **Cause:** a false positive: a generated field
  description ending "access_request", followed by the next field name. Ran the
  workflow's gitleaks version locally to see the line. **Resolution:** one
  exact-fingerprint line in `.gitleaksignore`.
