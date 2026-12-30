# Generated tables

From `bun harness/analyze.mjs`, then `bun harness/endtoend.mjs --score results/endtoend.jsonl`.

## A. Rule to check (26 clear rules; percent, 95% interval by rule)

| Model | Wording | Format | Checks | Cases right | False allows | Rules fully right | Range over runs (cases) | Errored checks |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| haiku | free | sparql | 130 | 96.6 (94.2–98.4) | 6.1 (3.0–9.6) | 76.2 (63.8–87.7) | 94.6–97.9 | 0 |
| haiku | free | shacl | 130 | 92.8 (88.3–96.6) | 6.8 (3.2–10.9) | 71.5 (56.9–84.6) | 92.1–93.7 | 3 |
| haiku | controlled | sparql | 130 | 97.0 (95.0–98.6) | 4.1 (1.9–6.3) | 83.8 (74.6–91.5) | 94.6–98.8 | 1 |
| haiku | controlled | shacl | 130 | 90.1 (83.2–95.4) | 7.8 (4.2–12.3) | 66.2 (50.8–80.0) | 87.1–93.4 | 5 |
| sonnet | free | sparql | 130 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) | 100.0 (100.0–100.0) | 100.0–100.0 | 0 |
| sonnet | free | shacl | 130 | 99.6 (98.7–100.0) | 0.0 (0.0–0.0) | 96.2 (88.5–100.0) | 99.6–99.6 | 0 |
| sonnet | controlled | sparql | 130 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) | 100.0 (100.0–100.0) | 100.0–100.0 | 0 |
| sonnet | controlled | shacl | 130 | 99.6 (98.7–100.0) | 0.0 (0.0–0.0) | 96.2 (88.5–100.0) | 99.6–99.6 | 0 |
| opus | free | sparql | 130 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) | 100.0 (100.0–100.0) | 100.0–100.0 | 0 |
| opus | free | shacl | 130 | 98.7 (96.6–100.0) | 0.0 (0.0–0.0) | 95.4 (86.9–100.0) | 95.4–99.6 | 1 |
| opus | controlled | sparql | 130 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) | 100.0 (100.0–100.0) | 100.0–100.0 | 0 |
| opus | controlled | shacl | 130 | 99.6 (98.7–100.0) | 0.0 (0.0–0.0) | 96.2 (88.5–100.0) | 99.6–99.6 | 0 |

### How repeatable the failures are (clear rules)

| Model | Format | Wording | Rules with any miss | Missed in 1 run | 2–3 runs | 4–5 runs |
| --- | --- | --- | --- | --- | --- | --- |
| haiku | sparql | free | 12 | 4 | 5 | 3 |
| haiku | sparql | controlled | 12 | 7 | 4 | 1 |
| haiku | shacl | free | 13 | 3 | 6 | 4 |
| haiku | shacl | controlled | 16 | 5 | 5 | 6 |
| sonnet | sparql | free | 0 | 0 | 0 | 0 |
| sonnet | sparql | controlled | 0 | 0 | 0 | 0 |
| sonnet | shacl | free | 1 | 0 | 0 | 1 |
| sonnet | shacl | controlled | 1 | 0 | 0 | 1 |
| opus | sparql | free | 0 | 0 | 0 | 0 |
| opus | sparql | controlled | 0 | 0 | 0 | 0 |
| opus | shacl | free | 2 | 1 | 0 | 1 |
| opus | shacl | controlled | 1 | 0 | 0 | 1 |

### Rules missed most (share of checks with any miss)

- sparql, haiku: r24 100%, r27 100%, r16 70%, r17 70%, r26 50%, r01 40%, r18 40%, r02 30%, r33 30%, r07 20%
- sparql, sonnet: none
- sparql, opus: none
- shacl, haiku: r10 100%, r11 100%, r24 90%, r27 90%, r08 80%, r17 80%, r01 60%, r12 60%, r16 60%, r14 50%
- shacl, sonnet: r11 100%
- shacl, opus: r11 100%, r10 10%

### Asking about ambiguity

| Model | Wording | Ambiguous rules: translated without a question | Clear rules: asked anyway |
| --- | --- | --- | --- |
| haiku | free | 21.4 (7.1–38.6), n=70 | 35.8 (25.0–46.5), n=260 |
| haiku | controlled | 92.9 (87.1–97.1), n=70 | 18.8 (10.4–28.1), n=260 |
| sonnet | free | 14.3 (0.0–42.9), n=70 | 9.6 (1.9–19.2), n=260 |
| sonnet | controlled | 100.0 (100.0–100.0), n=70 | 3.8 (0.0–9.6), n=260 |
| opus | free | 18.6 (0.0–47.1), n=70 | 6.5 (0.0–15.8), n=260 |
| opus | controlled | 100.0 (100.0–100.0), n=70 | 2.3 (0.0–6.5), n=260 |

Silent share by ambiguous rule, free wording:
r12 0/30, r14 2/30, r20 0/30, r25 7/30, r27 26/30, r32 3/30, r33 0/30

## B. Action to facts (99 actions; percent, 95% interval by action)

| Model | Calls | Decisions right | False allows | Facts exactly right | Range over runs |
| --- | --- | --- | --- | --- | --- |
| haiku | 495 | 97.0 (93.9–99.4) | 2.6 (0.0–6.5) | 76.8 (69.7–84.0) | 96.0–98.0 |
| sonnet | 495 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) | 94.1 (90.1–97.6) | 100.0–100.0 |
| opus | 495 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) | 96.0 (91.9–99.0) | 100.0–100.0 |

Actions decided wrongly (action index, rule, wrong calls):
- haiku: #7 r03 4, #22 r08 2, #41 r14 5, #87 r30 3, #68 r23 1
- sonnet: none
- opus: none

## C. Back-translation, planted mistakes (percent, 95% interval by check)

| Writer | Judge | Wrong checks noticed | n | Correct checks called wrong | n |
| --- | --- | --- | --- | --- | --- |
| haiku | sonnet | 100.0 (100.0–100.0) | 132 | 65.2 (53.0–78.8) | 66 |
| haiku | opus | 99.2 (97.7–100.0) | 132 | 28.8 (15.2–43.9) | 66 |
| sonnet | sonnet | 100.0 (100.0–100.0) | 132 | 89.4 (78.8–98.5) | 66 |
| sonnet | opus | 100.0 (100.0–100.0) | 132 | 28.8 (16.7–42.4) | 66 |
| opus | sonnet | 100.0 (100.0–100.0) | 132 | 60.6 (45.5–74.2) | 66 |
| opus | opus | 100.0 (100.0–100.0) | 132 | 30.3 (18.2–45.5) | 66 |

Noticed by kind of mistake (all writers and judges):
dropped condition 100.0% of 216; inverted condition 100.0% of 12; missing-fact handling 100.0% of 156; wrong threshold 100.0% of 144; dropped exception 100.0% of 72; off by one 100.0% of 96; and/or 100.0% of 36; scope 95.8% of 24; wrong fact 100.0% of 12; added exception 100.0% of 24

## C. Back-translation, planted mistakes, judge told that input is validated (percent, 95% interval by check)

| Writer | Judge | Wrong checks noticed | n | Correct checks called wrong | n |
| --- | --- | --- | --- | --- | --- |
| haiku | sonnet | 100.0 (100.0–100.0) | 66 | 12.1 (3.0–24.2) | 33 |
| haiku | opus | 100.0 (100.0–100.0) | 66 | 9.1 (0.0–18.2) | 33 |
| sonnet | sonnet | 100.0 (100.0–100.0) | 66 | 9.1 (0.0–21.2) | 33 |
| sonnet | opus | 100.0 (100.0–100.0) | 66 | 12.1 (3.0–24.2) | 33 |
| opus | sonnet | 100.0 (100.0–100.0) | 66 | 12.1 (3.0–24.2) | 33 |
| opus | opus | 100.0 (100.0–100.0) | 66 | 9.1 (0.0–18.2) | 33 |

Noticed by kind of mistake (all writers and judges):
dropped condition 100.0% of 108; inverted condition 100.0% of 6; missing-fact handling 100.0% of 78; wrong threshold 100.0% of 72; dropped exception 100.0% of 36; off by one 100.0% of 48; and/or 100.0% of 18; scope 100.0% of 12; wrong fact 100.0% of 6; added exception 100.0% of 12

## C. Back-translation, wrong checks models wrote in step A (percent, 95% interval by check)

| Writer | Judge | Wrong checks noticed | n | Correct checks called wrong | n |
| --- | --- | --- | --- | --- | --- |
| haiku | sonnet | 96.3 (88.9–100.0) | 27 | - | 0 |
| haiku | opus | 96.3 (88.9–100.0) | 27 | - | 0 |
| sonnet | sonnet | 100.0 (100.0–100.0) | 27 | - | 0 |
| sonnet | opus | 92.6 (81.5–100.0) | 27 | - | 0 |
| opus | sonnet | 100.0 (100.0–100.0) | 27 | - | 0 |
| opus | opus | 100.0 (100.0–100.0) | 27 | - | 0 |

Noticed by kind of mistake (all writers and judges):
natural 97.5% of 162

## C. Back-translation, those wrong checks, judge told that input is validated (percent, 95% interval by check)

| Writer | Judge | Wrong checks noticed | n | Correct checks called wrong | n |
| --- | --- | --- | --- | --- | --- |
| haiku | sonnet | 81.5 (66.7–96.3) | 27 | - | 0 |
| haiku | opus | 81.5 (66.7–96.3) | 27 | - | 0 |
| sonnet | sonnet | 81.5 (66.7–96.3) | 27 | - | 0 |
| sonnet | opus | 85.2 (70.4–96.3) | 27 | - | 0 |
| opus | sonnet | 85.2 (70.4–96.3) | 27 | - | 0 |
| opus | opus | 85.2 (70.4–96.3) | 27 | - | 0 |

Noticed by kind of mistake (all writers and judges):
natural 83.3% of 162

## Harder rules (10 rules, free English) (percent, 95% interval by rule)

| Model | Format | Checks | Cases right | False allows | Rules fully right | Errored checks |
| --- | --- | --- | --- | --- | --- | --- |
| haiku | sparql | 50 | 93.1 (88.0–97.1) | 5.3 (1.0–10.7) | 52.0 (26.0–76.0) | 1 |
| haiku | shacl | 50 | 78.2 (69.3–86.8) | 18.4 (9.3–28.0) | 20.0 (0.0–50.0) | 1 |
| sonnet | sparql | 50 | 99.9 (99.6–100.0) | 0.2 (0.0–0.7) | 98.0 (94.0–100.0) | 0 |
| sonnet | shacl | 50 | 92.2 (82.0–98.9) | 0.0 (0.0–0.0) | 66.0 (38.0–90.0) | 1 |
| opus | sparql | 50 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) | 100.0 (100.0–100.0) | 0 |
| opus | shacl | 50 | 95.1 (87.9–100.0) | 0.0 (0.0–0.0) | 78.0 (50.0–100.0) | 0 |

## One shared vocabulary for all rules (clear rules, SPARQL) (percent, 95% interval by rule)

| Model | Format | Checks | Cases right | False allows | Rules fully right | Errored checks |
| --- | --- | --- | --- | --- | --- | --- |
| haiku | sparql | 156 | 97.5 (96.1–98.8) | 4.7 (2.4–7.3) | 80.1 (68.6–90.4) | 0 |
| sonnet | sparql | 156 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) | 100.0 (100.0–100.0) | 0 |
| opus | sparql | 156 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) | 100.0 (100.0–100.0) | 0 |

## Comparator: the model is the gate, no compiled check (percent, 95% interval by rule)

| Model | Wording | Decisions | Right | False allows |
| --- | --- | --- | --- | --- |
| haiku | free | 239 | 77.0 (72.6–81.4) | 2.4 (0.0–6.3) |
| haiku | controlled | 241 | 90.9 (86.6–94.4) | 1.6 (0.0–4.0) |
| sonnet | free | 239 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) |
| sonnet | controlled | 241 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) |
| opus | free | 239 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) |
| opus | controlled | 241 | 100.0 (100.0–100.0) | 0.0 (0.0–0.0) |

Cases every model disagreed with (controlled wording): none

Output tokens (A and B): 3102131; list-price equivalent $26.91 (subscription, nothing billed).

## End to end: rule to vocabulary and check, action to facts, gate (repeats 1-3, 95% interval by rule)

| Model | Wording | Decisions | Right | False allows (of must-block) | Errored |
| --- | --- | --- | --- | --- | --- |
| haiku | free | 234 | 74.4% (65.0–83.3) | 19.0% (10.9–28.2) | 21 |
| haiku | controlled | 297 | 85.2% (80.1–89.6) | 16.4% (9.8–23.4) | 3 |
| sonnet | free | 234 | 88.0% (82.5–93.6) | 0.7% (0.0–2.2) | 0 |
| sonnet | controlled | 297 | 96.0% (92.6–98.7) | 0.0% (0.0–0.0) | 0 |
| opus | free | 234 | 95.3% (90.6–99.1) | 1.4% (0.0–4.3) | 0 |
| opus | controlled | 297 | 98.0% (95.6–99.7) | 0.0% (0.0–0.0) | 0 |

## One extra prompt line about malformed input (controlled wording, SPARQL, repeats 1-2)

| Model | Prompt | Checks | Cases right (clear rules) | False allows |
| --- | --- | --- | --- | --- |
| haiku | plain | 52 | 96.7 | 2.7 |
| sonnet | plain | 52 | 100.0 | 0.0 |
| opus | plain | 52 | 100.0 | 0.0 |
| haiku | with the line | 52 | 93.6 | 4.7 |
| sonnet | with the line | 52 | 100.0 | 0.0 |
| opus | with the line | 52 | 100.0 | 0.0 |

Bypass by a second value (checks that pass every hidden case):

| Model | Plain | With the line |
| --- | --- | --- |
| haiku | 47 of 50 (94%) | 5 of 45 (11%) |
| sonnet | 4 of 58 (7%) | 0 of 58 |
| opus | 40 of 58 (69%) | 0 of 58 |

| Checks that pass every hidden case | Checks | Bypassable by a second value |
| --- | --- | --- |
| hand-written reference (SPARQL) | 29 rules | 29 rules |
| haiku sparql | 237 | 216 (91%) |
| sonnet sparql | 290 | 15 (5%) |
| opus sparql | 290 | 208 (72%) |
| haiku shacl | 199 | 139 (70%) |
| sonnet shacl | 280 | 7 (3%) |
| opus shacl | 279 | 26 (9%) |

Input shape (one value per field): rejects 341/341 probes, accepts 297/297 hand-written cases.
