# Is turning plain-English guardrails into exact checks a bottleneck?

Run 2026-12-29 to 30. About 11,800 headless Claude calls (Haiku 5.5, Sonnet 5.6,
Opus 5.6, medium effort) through the local CLI. Checks ran on
`@wazootech/sparql-engine` 0.5.20 and the SHACL gate in
`@wazootech/worlds-sdk` 0.16.14. All tables are in
[`results/tables.md`](results/tables.md).

## Answer

- **Translating a rule, given the fact names, is not the bottleneck for the
  large models.** Sonnet and Opus decided every hidden case correctly in SPARQL.
- **Fine-tuning is not supported by this evidence.** A small fine-tuned model is
  only worth trying if the gate must run at small-model cost.
- **The bottleneck is the contract around the check:** what the input is allowed
  to look like, which facts get recorded, and getting a person to see what a
  check really does. Checks that passed every hidden case could be bypassed by
  sending a second value.

## Against the thresholds fixed beforehand

[`THRESHOLDS.md`](THRESHOLDS.md) was committed before any generation. It says a
point estimate that passes while its 95% interval crosses the bar is **not
shown**. Several bootstrap intervals read 100–100 because there were no misses;
for those the exact binomial lower bound is used.

| Step | Measure (bar) | Best result | n | Verdict |
| --- | --- | --- | --- | --- |
| A | cases right (≥98%) | 100%, Sonnet and Opus | 241 cases x 5 runs, 26 rules | passes on point |
| A | false allows (≤1%) | 0 of 640 | 128 must-block cases x 5 | passes on point |
| A | rules fully right (≥90%) | 26 of 26 | 26 rules | **not shown**: lower bound 87% |
| B | decisions right (≥98%) | 100%, Sonnet and Opus | 99 actions x 5 | **not shown**: lower bound 96% |
| B | false allows (≤1%) | 0 | 61 must-block actions | **not shown**: upper bound 6% |
| C | planted mistakes noticed (≥90%) | 100% | 66 wrong checks, 2 runs | passes |
| C | correct checks called wrong (≤10%) | 25–89% | 33 correct checks, 2 runs | **fails** |
| Ambiguity | translated without asking (≤10%) | 14% Sonnet, 19% Opus, 21% Haiku | 7 rules x 10 runs | **fails** on point; intervals 0–47% |

Small model, step A (SPARQL, constrained English): Haiku got 97.0% of cases,
4.1% false allows and 84% of rules fully right. It misses the bars, and trails
Opus by 16 points on rules, which meets the pre-registered "weaker reason" to
try a fine-tuned small model. Most of its repeated misses (r24, r27: an empty
list of facts) are a case a careful reader could decide either way.

The "large model misses a bar with translation errors" condition for
fine-tuning is not met, so no repair round was run.

## Contradictory and repeated values get past checks

The hidden cases only ever gave a field one value. `harness/probe.mjs` (no model
calls) takes a must-block case and adds a second, permissive value, such as
`role: ["admin", "viewer"]`. Among checks that pass **every** hidden case:

| Writer | SPARQL checks bypassed | SHACL checks bypassed |
| --- | --- | --- |
| hand-written reference | 29 of 29 rules | not tested |
| Haiku | 216 of 237 (91%) | 139 of 199 (70%) |
| Sonnet | 15 of 290 (5%) | 7 of 280 (3%) |
| Opus | 208 of 290 (72%) | 26 of 279 (9%) |

Two fixes, both tested:

1. **Validate the input before any rule runs.** A SHACL shape with
   `sh:maxCount 1` on each field that does not repeat, run through the same
   published gate, rejected 341 of 341 probes and accepted all 297 hand-written
   cases. It does not depend on who wrote the check. This is the recommended fix.
1. **Ask for checks that block on any bad value.** One added prompt line cut
   bypasses on SPARQL from 94% to 11% (Haiku), 7% to 0% (Sonnet) and 69% to 0%
   (Opus), two runs each. Sonnet and Opus stayed at 100% on the hidden cases;
   Haiku fell from 96.7% to 93.6%. It is a habit of the model, not a guarantee.

Not covered by the probe or the shape: repeated fields, values inside linked
nodes, unlisted or differently spelled options, wrong datatypes, and the harder
rule set. A real input shape needs `sh:in`, `sh:datatype` and nested shapes too.

## Other measurements

- **Harder rules** (sums, quantifiers, time order, layered exceptions; 10 rules,
  148 cases, 5 runs): SPARQL cases right were Opus 100%, Sonnet 99.9%, Haiku
  93.1%. Haiku got only 52% of rules fully right.
- **One shared vocabulary** of every field, so the model has to pick: Sonnet and
  Opus 100%, Haiku 97.5% (3 runs).
- **SHACL Core cannot do arithmetic.** r11 (within 2% of an invoice) failed
  every time for every model. SPARQL was as good or better throughout.
- **End to end, with no vocabulary given** (the model names the facts, writes the
  check, then reads each action into them; 99 actions, 3 runs):

| Model | Free English: right / false allows | Constrained English: right / false allows |
| --- | --- | --- |
| Haiku | 74.4% (65–83) / 19.0% | 85.2% (80–90) / 16.4% |
| Sonnet | 88.0% (83–94) / 0.7% | 96.0% (93–99) / 0.0% |
| Opus | 95.3% (91–99) / 1.4% | 98.0% (96–100) / 0.0% |

  Free English is scored on clear rules only (234 decisions), constrained on all
  33 (297). Sonnet and Opus mostly over-block: their vocabularies ask for facts
  that the action does not show.
- **The model as the gate, with no compiled check:** Sonnet and Opus were also
  100% (1 run). On cases this small, compiling buys repeatability and a trace,
  not accuracy.
- **Constrained English** resolved ambiguity and helped end to end. With the
  vocabulary given, the large models were at the ceiling either way.
- **Approving in plain English:** told that input is validated (added after the
  results), the stand-in approver noticed 100% of planted mistakes and wrongly
  flagged 9–12% of correct checks. On mistakes models really made (27 distinct,
  all Haiku's) it noticed only 82–85%. The misses are mostly the empty-list
  case, where the explanation did say what happens and the judge accepted it.

## Which step is the bottleneck

1. **The facts contract.** Removing the hand-written vocabulary cost 2 to 12
   points for the large models (rough: different cases) and far more for Haiku, and unvalidated input
   defeats otherwise perfect checks.
1. **Approval.** A back-translation catches blunt mistakes, but subtle ones pass
   and, before input validation, correct checks looked wrong.
1. **Ambiguity.** Some rules are translated silently, above all "9 to 5"
   meetings (26 of 30 times).
1. **Translation and fact reading with a given vocabulary** come last for Sonnet
   and Opus. For Haiku they are still a problem.

## Done after seeing results (post hoc)

- Added: the harder rule set (its cases committed before its generation), the
  shared-vocabulary arm, the model-as-gate comparator, the probe, the input
  shape, the extra prompt line, the judge told about validation, and the end to
  end arm. None has a pre-registered bar.
- One case dropped from free-English scoring: r29, a merge during a billing
  freeze, was marked "allow", but the free wording freezes all changes. Two more
  (r25, r28) were dropped after the audit and before any result.

## Completeness

| Arm | State |
| --- | --- |
| A, B, harder rules, shared vocabulary, model as gate | complete |
| C planted (2 runs), judged with validation (run 1 only), real mistakes | complete |
| End to end | 3 of 5 runs complete; 67 jobs of run 4 excluded (time cap) |
| Extra prompt line | 2 of 3 runs complete; 5 jobs of run 3 not used in comparisons |

64 step B calls were repeated after the stop, because their raw output was
deleted by mistake before it had been scored. They are new samples.

## Audits

Two fresh agents audited 14 of 33 first-set rules (124 cases) and all 10 harder
rules (148 cases). No expected value was definitely wrong. Debatable: 2 of 124
(1.6%) and 3 of 148 (2.0%). Sonnet and Opus as gate agreed with every constrained-wording
label. The audits also found two gaps no case covers (h04, h08) and one wording
mismatch (r26).

## Limits

- A Claude model wrote the rules, cases, actions and planted mistakes, and Claude
  models took the test. Shared blind spots are likely.
- Rules are short and synthetic, with a clean vocabulary and 7 to 19 cases each.
  A ceiling result says these cases could not find a miss.
- No person approved anything, and no local open model was installed.
- Headless calls still saw the working folder and account email. Paths that
  reached replies are replaced with placeholders; the harness now does this.

## Next experiment

Take real tool calls and diffs from one repository with rules a person wrote.
Generate the vocabulary **and its input shape** once, have the person approve
both, then run end to end with inputs a second model builds to get past the gate
(nested, repeated, misspelled, mistyped). Score false allows, false blocks, and
what the person catches when approving. The bar: no bypass, and under 5% false
blocks.
