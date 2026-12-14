# 2026-12-13: Qwen3.5-0.8B as the merge judge

**Verdict: Qwen3.5-0.8B is not usable as the merge judge as is.** With thinking
off, it answers SAME on all 40 pairs, so it would merge everything. With thinking
on, it usually does not finish. Its log-probabilities still rank the pairs
(AUC 0.87), so the ability is partly there under a strong SAME bias.

Why this model: it is the target in
[Sparks of Weight-Space Programming](https://rikiyat.github.io/blog/weight-space-programming/),
where a small weight edit removed a failure that hid an existing ability. This
run measures the baseline before any such attempt.

## Setup

- Pairs: the 40 hand-labeled pairs in `test/fixtures/merge-pairs/pairs.json`
  (18 paraphrases, 16 hard negatives, 6 easy negatives).
- Prompt: the one in `scripts/merge-judge.ts`, unchanged.
- Models: `Qwen/Qwen3.5-0.8B` BF16 from Hugging Face (revision `2fc0636`) with
  `transformers` 5.27.1 on CPU, and Ollama `qwen3.5:0.8b` (Q8_0, Ollama 0.40.22).
- Decoding: greedy (temperature 0). Two-stage rows reuse the nomic-embed-text
  cosines from the 11-08 qwen2.5:3b report.
- Host: a 16 GB laptop, CPU only.

## 1. Thinking off

| judge | arm | P | R | F1 | tp/fp/fn/tn |
|---|---|---|---|---|---|
| qwen2.5-coder:7b (11-08) | judge alone | 1.00 | 0.94 | 0.97 | 17/0/1/22 |
| qwen2.5:3b (11-08) | judge alone | 1.00 | 0.78 | 0.88 | 14/0/4/22 |
| qwen3.5:0.8b BF16 | judge alone | 0.45 | 1.00 | 0.62 | 18/22/0/0 |
| qwen3.5:0.8b BF16 | lexical OR (cos>=0.73 AND judge) | 0.58 | 1.00 | 0.73 | 18/13/0/9 |
| qwen3.5:0.8b Ollama Q8 | judge alone | 0.45 | 1.00 | 0.62 | 18/22/0/0 |
| qwen3.5:0.8b Ollama Q8, options as "DIFFERENT or SAME" | judge alone | 0.45 | 1.00 | 0.62 | 18/22/0/0 |

Every answer in all three runs is `SAME`. Swapping the order of the two options
does not change that, so the bias is not about which option comes first.

## 2. The bias hides a usable ranking

The margin is logP(`SAME`) − logP(`DIFFERENT`) at the answer position, from the
BF16 run. It is positive on every pair, but higher on paraphrases (mean 4.13)
than on non-merges (mean 3.15). AUC is 0.87.

A cutoff on the margin, chosen leave-one-out so no pair is scored with a cutoff
tuned on it:

| cutoff | arm | P | R | F1 | tp/fp/fn/tn |
|---|---|---|---|---|---|
| 0 (plain answer) | judge alone | 0.45 | 1.00 | 0.62 | 18/22/0/0 |
| leave-one-out | judge alone | 0.67 | 0.89 | 0.76 | 16/8/2/14 |
| leave-one-out | lexical OR (cos>=0.73 AND judge) | 0.73 | 0.89 | 0.80 | 16/6/2/16 |

Easy negatives (margin 2.37 to 3.50) overlap the hard negatives (2.00 to 4.26).
The model barely separates unrelated claims from related ones. Per-pair margins
are in `merge-judge-qwen3.5_0.8b-bf16.md`.

## 3. Thinking on: it does not finish

Ollama turns thinking on for `qwen3.5:0.8b` by default. With a 1,024-token cap,
20 of the first 24 pairs hit the cap with no answer. The 4 that answered were
paraphrases and all said SAME (correct). The run stopped at pair 24 because the
host ran low on memory.

This matters for `scripts/merge-judge.ts`. It sends neither `think` nor
`num_predict`, so with this model each pair can run for minutes. A run with it
was stopped after 10 minutes.

## Not established

- Whether thinking loops or only runs long. Thinking text was not saved.
- Thinking-on results for pairs n07 to e06.
- Whether any of this holds beyond these 40 pairs. The set is small and
  hand-labeled, so treat every number here as directional.
- Whether a prompt change or few-shot examples remove the bias. Only the option
  order was varied.

## Next

- Grow the pair set to 150 to 200 with a practice/held-out split, so a cutoff,
  a prompt change, or a weight edit can be scored on pairs it never saw.
- Add `think: false` and `num_predict` to `scripts/merge-judge.ts` before using
  it with thinking models.

## Reproduce

From this folder, with `transformers` and CPU `torch` in a Python 3.12
environment and Ollama 0.30 or later:

```sh
python scripts/judge.py ../../../test/fixtures/merge-pairs/pairs.json results/bf16-think-off.json
python scripts/ollama_judge.py ../../../test/fixtures/merge-pairs/pairs.json results/ollama-q8-think-off.json original
python scripts/ollama_judge.py ../../../test/fixtures/merge-pairs/pairs.json results/ollama-q8-think-off-swapped.json swapped
python scripts/ollama_judge.py ../../../test/fixtures/merge-pairs/pairs.json results/ollama-q8-think-on.json think
bun run scripts/lexical.ts "$(git rev-parse --show-toplevel)" > results/lexical.json
python scripts/analyze.py results/bf16-think-off.json results/lexical.json "$(git rev-parse --show-toplevel)"
```

The BF16 run took 352 s for 40 pairs. The Ollama think-off runs took about
2 minutes each.
