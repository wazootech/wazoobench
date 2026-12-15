"""Score a judge.py run the way wazoobench scripts/merge-judge.ts does, plus margin analysis.

Usage: python analyze.py RUN_JSON LEXICAL_JSON WAZOOBENCH_REPO
Cosines come from the committed qwen2.5:3b report (same nomic-embed-text embedder, same pairs).
"""

import json
import re
import sys

run = json.load(open(sys.argv[1], encoding="utf-8"))
lexical = json.load(open(sys.argv[2], encoding="utf-8"))
repo = sys.argv[3]
T = 0.73


def report_rows(name: str) -> dict[str, tuple[float, bool]]:
    md = open(f"{repo}/docs/runs/2026-11-08-merge-pairs/{name}", encoding="utf-8").read()
    rows = {}
    for m in re.finditer(r"^\| (\w\d\d) \| [Y-] \| ([\d.]+) \| (SAME|diff) \|", md, re.M):
        rows[m.group(1)] = (float(m.group(2)), m.group(3) == "SAME")
    return rows


r3 = report_rows("merge-judge-qwen2.5_3b.md")
r7 = report_rows("merge-judge-qwen2.5-coder_7b.md")
rows = run["rows"]
ids = [r["id"] for r in rows]
truth = [r["merge"] for r in rows]
cos = [r3[i][0] for i in ids]


def score(dec: list[bool]) -> str:
    tp = sum(d and t for d, t in zip(dec, truth))
    fp = sum(d and not t for d, t in zip(dec, truth))
    fn = sum(t and not d for d, t in zip(dec, truth))
    tn = len(dec) - tp - fp - fn
    p = tp / (tp + fp) if tp + fp else 1.0
    r = tp / (tp + fn) if tp + fn else 1.0
    f1 = 2 * p * r / (p + r) if p + r else 0.0
    return f"| {p:.2f} | {r:.2f} | {f1:.2f} | {tp}/{fp}/{fn}/{tn} |"


def two_stage(judge: list[bool]) -> list[bool]:
    return [lexical[i] or (c >= T and j) for i, c, j in zip(ids, cos, judge)]


said = [r["said_same"] for r in rows]
print(f"# Qwen3.5-0.8B merge judge ({run['dtype']}, think={run['think']}, {run['seconds']}s for {len(rows)} pairs)\n")
print("| judge | arm | P | R | F1 | tp/fp/fn/tn |\n|---|---|---|---|---|---|")
for name, j in (("qwen2.5-coder:7b", [r7[i][1] for i in ids]), ("qwen2.5:3b", [r3[i][1] for i in ids]), ("qwen3.5:0.8b", said)):
    print(f"| {name} | judge alone {score(j)}")
    print(f"| {name} | lexical OR (cos>={T} AND judge) {score(two_stage(j))}")

if "margin" in rows[0]:
    margin = [r["margin"] for r in rows]
    # Ranking quality: AUC of margin for merge vs not.
    pos = [m for m, t in zip(margin, truth) if t]
    neg = [m for m, t in zip(margin, truth) if not t]
    auc = sum((p > n) + 0.5 * (p == n) for p in pos for n in neg) / (len(pos) * len(neg))
    print(f"\nMargin = logP(SAME) - logP(DIFFERENT). AUC merge vs not: {auc:.2f}")
    print(f"Mean margin: paraphrase {sum(pos)/len(pos):.2f}, non-merge {sum(neg)/len(neg):.2f}")

    # Leave-one-out cutoff: for each pair, pick the cutoff that maximizes accuracy on the other 39.
    def best_cut(idx_out: int) -> float:
        cands = sorted(set(margin)) + [max(margin) + 1]
        best, best_acc = 0.0, -1
        for c in cands:
            acc = sum((m >= c) == t for k, (m, t) in enumerate(zip(margin, truth)) if k != idx_out)
            if acc > best_acc:
                best, best_acc = c, acc
        return best

    loo = [margin[k] >= best_cut(k) for k in range(len(rows))]
    print(f"\n| cutoff | arm | P | R | F1 | tp/fp/fn/tn |\n|---|---|---|---|---|---|")
    print(f"| 0 (plain argmax) | judge alone {score([m >= 0 for m in margin])}")
    print(f"| leave-one-out tuned | judge alone {score(loo)}")
    print(f"| leave-one-out tuned | lexical OR (cos>={T} AND judge) {score(two_stage(loo))}")

print("\n| id | kind | merge | 7b | 3b | 0.8b | margin |\n|---|---|---|---|---|---|---|")
for r in rows:
    i = r["id"]
    f = lambda b: "SAME" if b else "diff"
    print(f"| {i} | {r['kind']} | {'Y' if r['merge'] else '-'} | {f(r7[i][1])} | {f(r3[i][1])} | {f(r['said_same'])} | {r.get('margin', float('nan')):.2f} |")
