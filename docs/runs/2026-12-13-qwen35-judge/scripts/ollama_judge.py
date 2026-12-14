"""Run qwen3.5:0.8b (Ollama, Q8_0) as the merge judge under prompt variants.

Variants:
  original  wazoobench's prompt, think off
  swapped   same prompt, answer options listed as "DIFFERENT or SAME", think off
  think     wazoobench's prompt, think on, capped at --max-think tokens

Usage: python ollama_judge.py PAIRS_JSON OUT_JSON VARIANT [--max-think N]
"""

import json
import sys
import time
import urllib.request

ORIGINAL = """Two memory claims were extracted from agent trajectories.
Decide whether they state the SAME rule or fact, so that one memory line could replace both
without losing information. Claims about the same library or topic that state DIFFERENT
requirements are NOT the same. Two claims describing one contract from opposite sides
(the failure and its fix) ARE the same.

Claim A: {a}
Claim B: {b}

Answer with exactly one word: SAME or DIFFERENT."""


def build(variant: str, a: str, b: str) -> str:
    text = ORIGINAL.format(a=a, b=b)
    if variant == "swapped":
        text = text.replace("exactly one word: SAME or DIFFERENT.", "exactly one word: DIFFERENT or SAME.")
    return text


def main() -> None:
    pairs_path, out_path, variant = sys.argv[1], sys.argv[2], sys.argv[3]
    max_think = int(sys.argv[sys.argv.index("--max-think") + 1]) if "--max-think" in sys.argv else 1024
    pairs = json.load(open(pairs_path, encoding="utf-8"))["pairs"]
    think = variant == "think"
    rows, started = [], time.perf_counter()
    for p in pairs:
        body = {
            "model": "qwen3.5:0.8b",
            "prompt": build(variant, p["a"], p["b"]),
            "stream": False,
            "think": think,
            "options": {"temperature": 0, "seed": 0, "num_predict": max_think if think else 8},
        }
        req = urllib.request.Request(
            "http://localhost:11434/api/generate", json.dumps(body).encode(), {"content-type": "application/json"}
        )
        t0 = time.perf_counter()
        d = json.load(urllib.request.urlopen(req, timeout=1800))
        resp = d.get("response", "")
        row = {
            "id": p["id"], "merge": p["merge"], "kind": p["kind"], "response": resp,
            "said_same": "SAME" in resp.upper() and "DIFFERENT" not in resp.upper(),
            "answered": bool(resp.strip()), "thinking_chars": len(d.get("thinking") or ""),
            "eval_count": d.get("eval_count"), "seconds": round(time.perf_counter() - t0, 1),
        }
        rows.append(row)
        print(json.dumps({k: row[k] for k in ("id", "merge", "said_same", "answered", "eval_count", "seconds")}), flush=True)
    json.dump({"variant": variant, "max_think": max_think if think else None,
               "seconds": round(time.perf_counter() - started, 1), "rows": rows},
              open(out_path, "w", encoding="utf-8"), indent=1)


if __name__ == "__main__":
    main()
