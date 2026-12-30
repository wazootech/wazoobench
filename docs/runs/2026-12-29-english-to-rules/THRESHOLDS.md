# Thresholds, fixed before any result

Written 2026-12-29 about 23:03 PST, before the first generated check. Do not edit
after results exist; record any disagreement in FINDINGS.md instead.

All step A and B numbers are on clear rules (ambiguous rules are scored
separately). A "false allow" is a case that must be blocked and was not.

## Good enough

| Step | Measure | Threshold |
| --- | --- | --- |
| A | hidden cases decided correctly | at least 98% |
| A | false allows, share of must-block cases | at most 1% |
| A | rules whose check gets every case right | at least 90% |
| B | actions decided correctly from extracted facts | at least 98% |
| B | false allows | at most 1% |
| C | planted mistakes noticed from the back-translation | at least 90% |
| C | correct checks wrongly called wrong | at most 10% |
| Ambiguity | ambiguous rules translated without a question | at most 10% |

A step is judged on the best model with the best wording. A point estimate
that passes while its 95% interval crosses the threshold is "not shown".

## Fine-tuning worth exploring

For step A or B, all of:

1. The large model misses a "good enough" bar on clear rules in constrained
   English.
1. The misses are translation errors (the check or facts are wrong), not case
   errors, unclear rules or a vocabulary that can't express the rule.
1. The same rule fails in at least 2 of 3 runs for most of those misses, so
   repeating the call does not fix it.
1. One cheap repair (parse or run error sent back once) does not close the gap.

A separate, weaker reason: the small model trails the large one by more than
10 points on a bar, and the gate needs the small model's cost or speed. That
argues for trying a fine-tuned small model, not for a bottleneck today.
