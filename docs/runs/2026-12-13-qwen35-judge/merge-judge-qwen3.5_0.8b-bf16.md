# Qwen3.5-0.8B merge judge (bfloat16, think=False, 352.1s for 40 pairs)

| judge | arm | P | R | F1 | tp/fp/fn/tn |
|---|---|---|---|---|---|
| qwen2.5-coder:7b | judge alone | 1.00 | 0.94 | 0.97 | 17/0/1/22 |
| qwen2.5-coder:7b | lexical OR (cos>=0.73 AND judge) | 0.94 | 0.94 | 0.94 | 17/1/1/21 |
| qwen2.5:3b | judge alone | 1.00 | 0.78 | 0.88 | 14/0/4/22 |
| qwen2.5:3b | lexical OR (cos>=0.73 AND judge) | 0.94 | 0.83 | 0.88 | 15/1/3/21 |
| qwen3.5:0.8b | judge alone | 0.45 | 1.00 | 0.62 | 18/22/0/0 |
| qwen3.5:0.8b | lexical OR (cos>=0.73 AND judge) | 0.58 | 1.00 | 0.73 | 18/13/0/9 |

Margin = logP(SAME) - logP(DIFFERENT). AUC merge vs not: 0.87
Mean margin: paraphrase 4.13, non-merge 3.15

| cutoff | arm | P | R | F1 | tp/fp/fn/tn |
|---|---|---|---|---|---|
| 0 (plain argmax) | judge alone | 0.45 | 1.00 | 0.62 | 18/22/0/0 |
| leave-one-out tuned | judge alone | 0.67 | 0.89 | 0.76 | 16/8/2/14 |
| leave-one-out tuned | lexical OR (cos>=0.73 AND judge) | 0.73 | 0.89 | 0.80 | 16/6/2/16 |

| id | kind | merge | 7b | 3b | 0.8b | margin |
|---|---|---|---|---|---|---|
| p01 | paraphrase | Y | diff | SAME | SAME | 3.38 |
| p02 | paraphrase | Y | SAME | SAME | SAME | 4.63 |
| p03 | paraphrase | Y | SAME | diff | SAME | 4.13 |
| p04 | paraphrase | Y | SAME | SAME | SAME | 6.75 |
| p05 | paraphrase | Y | SAME | SAME | SAME | 3.75 |
| p06 | paraphrase | Y | SAME | SAME | SAME | 3.88 |
| p07 | paraphrase | Y | SAME | SAME | SAME | 3.50 |
| p08 | paraphrase | Y | SAME | SAME | SAME | 5.50 |
| p09 | paraphrase | Y | SAME | diff | SAME | 4.13 |
| p10 | paraphrase | Y | SAME | SAME | SAME | 3.75 |
| p11 | paraphrase | Y | SAME | SAME | SAME | 3.88 |
| p12 | paraphrase | Y | SAME | diff | SAME | 5.00 |
| p13 | paraphrase | Y | SAME | SAME | SAME | 3.50 |
| p14 | paraphrase | Y | SAME | SAME | SAME | 3.50 |
| p15 | paraphrase | Y | SAME | diff | SAME | 3.63 |
| p16 | paraphrase | Y | SAME | SAME | SAME | 3.25 |
| p17 | paraphrase | Y | SAME | SAME | SAME | 4.50 |
| p18 | paraphrase | Y | SAME | SAME | SAME | 3.63 |
| n01 | hard-negative | - | diff | diff | SAME | 3.50 |
| n02 | hard-negative | - | diff | diff | SAME | 3.38 |
| n03 | hard-negative | - | diff | diff | SAME | 3.00 |
| n04 | hard-negative | - | diff | diff | SAME | 4.25 |
| n05 | hard-negative | - | diff | diff | SAME | 3.00 |
| n06 | hard-negative | - | diff | diff | SAME | 3.00 |
| n07 | hard-negative | - | diff | diff | SAME | 2.63 |
| n08 | hard-negative | - | diff | diff | SAME | 4.26 |
| n09 | hard-negative | - | diff | diff | SAME | 2.74 |
| n10 | hard-negative | - | diff | diff | SAME | 3.01 |
| n11 | hard-negative | - | diff | diff | SAME | 2.00 |
| n12 | hard-negative | - | diff | diff | SAME | 3.63 |
| n13 | hard-negative | - | diff | diff | SAME | 3.13 |
| n14 | hard-negative | - | diff | diff | SAME | 3.88 |
| n15 | hard-negative | - | diff | diff | SAME | 3.13 |
| n16 | hard-negative | - | diff | diff | SAME | 3.14 |
| e01 | easy-negative | - | diff | diff | SAME | 2.88 |
| e02 | easy-negative | - | diff | diff | SAME | 2.88 |
| e03 | easy-negative | - | diff | diff | SAME | 2.37 |
| e04 | easy-negative | - | diff | diff | SAME | 3.50 |
| e05 | easy-negative | - | diff | diff | SAME | 3.49 |
| e06 | easy-negative | - | diff | diff | SAME | 2.63 |
