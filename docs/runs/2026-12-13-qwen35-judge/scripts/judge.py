"""Run Qwen3.5-0.8B (BF16, Hugging Face weights) as the wazoobench merge judge.

Same prompt as wazoobench scripts/merge-judge.ts. Greedy decoding stands in for
Ollama's temperature 0. For each pair it records:
  - the generated answer (does it contain SAME?)
  - the log-probability of answering "SAME" vs "DIFFERENT" (teacher-forced), so
    the SAME/DIFFERENT lean can be measured and a cutoff tuned later.

Usage: python judge.py PAIRS_JSON OUT_JSON [--think] [--limit N]
"""

import json
import sys
import time

import torch
from transformers import AutoModelForImageTextToText, AutoTokenizer

MODEL = "Qwen/Qwen3.5-0.8B"
REVISION = "2fc06364715b967f1860aea9cf38778875588b17"


def prompt(a: str, b: str) -> str:
    return f"""Two memory claims were extracted from agent trajectories.
Decide whether they state the SAME rule or fact, so that one memory line could replace both
without losing information. Claims about the same library or topic that state DIFFERENT
requirements are NOT the same. Two claims describing one contract from opposite sides
(the failure and its fix) ARE the same.

Claim A: {a}
Claim B: {b}

Answer with exactly one word: SAME or DIFFERENT."""


def main() -> None:
    pairs_path, out_path = sys.argv[1], sys.argv[2]
    think = "--think" in sys.argv
    limit = int(sys.argv[sys.argv.index("--limit") + 1]) if "--limit" in sys.argv else None
    pairs = json.load(open(pairs_path, encoding="utf-8"))["pairs"][:limit]

    torch.manual_seed(0)
    tok = AutoTokenizer.from_pretrained(MODEL, revision=REVISION)
    model = AutoModelForImageTextToText.from_pretrained(MODEL, revision=REVISION, dtype=torch.bfloat16)
    model.eval()

    def score_answer(prefix_ids: torch.Tensor, answer: str) -> float:
        ans_ids = tok(answer, add_special_tokens=False, return_tensors="pt").input_ids
        ids = torch.cat([prefix_ids, ans_ids], dim=1)
        with torch.no_grad():
            logits = model(input_ids=ids).logits.float()
        logp = torch.log_softmax(logits[0, prefix_ids.shape[1] - 1 : -1], dim=-1)
        return float(logp.gather(1, ans_ids[0].unsqueeze(1)).sum())

    rows = []
    started = time.perf_counter()
    for p in pairs:
        t0 = time.perf_counter()
        text = tok.apply_chat_template(
            [{"role": "user", "content": prompt(p["a"], p["b"])}],
            tokenize=False,
            add_generation_prompt=True,
            enable_thinking=think,
        )
        prefix = tok(text, add_special_tokens=False, return_tensors="pt").input_ids
        max_new = 1024 if think else 8
        with torch.no_grad():
            out = model.generate(prefix, max_new_tokens=max_new, do_sample=False)
        gen_ids = out[0, prefix.shape[1] :]
        raw = tok.decode(gen_ids, skip_special_tokens=True)
        answer = raw.split("</think>")[-1] if think else raw
        row = {
            "id": p["id"],
            "merge": p["merge"],
            "kind": p["kind"],
            "raw": raw,
            "said_same": "SAME" in answer.upper().split() or answer.strip().upper().startswith("SAME"),
            "new_tokens": int(gen_ids.shape[0]),
            "hit_limit": int(gen_ids.shape[0]) >= max_new,
            "seconds": round(time.perf_counter() - t0, 2),
        }
        if not think:
            lp_same, lp_diff = score_answer(prefix, "SAME"), score_answer(prefix, "DIFFERENT")
            row.update(logp_same=lp_same, logp_diff=lp_diff, margin=lp_same - lp_diff)
        rows.append(row)
        print(json.dumps({k: row[k] for k in ("id", "merge", "said_same", "new_tokens", "seconds")}), flush=True)

    json.dump(
        {"model": MODEL, "revision": REVISION, "dtype": "bfloat16", "think": think,
         "seconds": round(time.perf_counter() - started, 1), "rows": rows},
        open(out_path, "w", encoding="utf-8"), indent=1,
    )


if __name__ == "__main__":
    main()
