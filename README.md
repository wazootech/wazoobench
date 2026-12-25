# Wazoobench

Wazoo's owned memory-lift benchmark. It answers one question, cheaply and
repeatably: **does Wazoo memory make an agent pass more tasks?**

Pass@1 with memory vs. without, on held-out tasks the memory has provably
never seen — same agent, same model, deterministic verifiers. Runs locally or
on Modal in minutes, no Harbor tax.

## Design

```
corpus (750 trajs) ──► stratified split ──► train-only memory ──► held-out tasks
                        (675 train /          (dream on train      (10–20, with
                         75 held-out)          claims only, $0)     verifiers +
                                                                    dependency tags)
                                                                  ──► runner (agent + bash tool)
                                                                  ──► scorer (pass@1, with vs without)
```

The evidence trick: **memory generation is split into extract (expensive) and
dream (local, free)**. Filtering claims to train trajectories before graph
import produces a train-only memory at zero token cost, and the claim graph's
provenance (trajId on every claim) makes "never saw the held-out data"
machine-verifiable rather than promised.

Tasks carry a dependency tag from Letta's taxonomy — task / user / environment
memory — so results decompose into *which kind* of memory produces lift, not
just how much.

## Why this exists

FrontierMemory is the external-credibility channel (high rigor, high
overhead). Wazoobench is the internal channel: fast, cheap, CI-able, and
it doubles as a regression suite for every dream-phase curation change.
The two are complementary, not competing.

## Status

- [x] Name + repo
- [x] Stratified split (train/held-out) from the v1.1 corpus lineage (`docs/data-split.json` in wazoobench-data, seed 20261101)
- [x] Train-only world (zero tokens; `bun run world`)
- [x] Held-out task shortlist with dependency tags; v2 curation: 19 tasks, 3 unverifiable FAILs replaced by t0188 + t0611
- [x] Runner (agent loop + bash tool, both arms; the memory arm also gets the Worlds tools) — `src/harness/runner.ts`, provider-neutral loop in-process (`src/harness/providers/`: DeepSeek or Claude)
- [x] Scorer (pass@1 delta, turn/token cost, per-tag breakdown) — `src/harness/eval.ts`
- [x] Both-ways verifier checks on the swapped tasks (t0188, t0611) — `src/harness/naive-baseline.ts`, `docs/naive-baseline-report.json` in wazoobench-data

## Private data

The tasks, verifier assets, split, labeled pairs and eval findings come from the
gated [FrontierMemory corpus](https://huggingface.co/datasets/letta-ai/frontier-memory-corpus),
whose terms don't allow republishing it outside a gated repository. They live in
the private `wazootech/wazoobench-data` repo. Check it out next to this one, or
set `WAZOOBENCH_DATA` to its path. Without it the unit tests still run, but the
evals don't.

Never commit corpus text here: no task prompts, trajectory excerpts, extracted
claims, recorded solutions or run transcripts.

## Running the first eval

```sh
bun install                     # once after cloning; node_modules is not in Git
bun run world                   # build the train-only world (no API spend)
bun run eval:list               # what would run (no API spend)
bun run eval                    # the first PAID eval: 3 READY tasks x 2 arms
bun run eval:claude             # the same eval with Claude
```

`bun run eval` maps to `bun run src/harness/eval.ts --model deepseek-v4-flash`;
`bun run eval:claude` passes `--provider claude` instead (default model `claude-opus-5-5`, effort `high`;
change them with `--model` and `--effort`). Claude credentials: `ant auth login`, or set `ANTHROPIC_API_KEY`.
READY tasks (locally verifiable without the task container): **t0505** (Word2Vec
component, generic python), **t0611** (vulture cache, clone + `pip install -e .`),
**t0188** (prometheus label comparator, standalone Go module with a pinned
`CompareLabelValues` entry point). Everything else stays container-required and
is recorded as skipped — never faked.

Each task gets: a provider pre-flight (DeepSeek: abort under $1.00 remaining;
Claude has no balance endpoint, so the token ceiling is its guard),
max 30 turns, and a 400k-token ceiling per task (breach aborts with
`status=budget-aborted`). Results land in `docs/runs/<date>-eval/`
(`results.json` + `report.md`: pass@1 by arm, delta, by-family, by-tag,
per-task turns, tokens and memory queries).

### How the agent gets memory

The memory arm measures the memory we ship. Its agent gets `searchWorld` and
`executeSparql` from [`@wazootech/tools`](https://www.npmjs.com/package/@wazootech/tools)
over a world of facts from training runs only. The control arm gets neither. A
run stops before any paid call if the world holds facts from its own task.

By default, search uses the built-in test embeddings, which match words more than
meaning. For real embeddings, pass `--model-dir <dir>` to both `bun run world` and
the eval, with the same model.

Earlier runs gave the agent memory as files or as text in its prompt, and used a
different system prompt, so don't compare their scores with new ones. That code is
in the Git history at `69455ee`.

## Labeling merge pairs

The merge judge's 40 hand-labeled pairs (`test/fixtures/merge-pairs/pairs.json` in wazoobench-data)
are too few to split into practice and held-out sets. To build a larger set
from the train-only claims (needs the private `wazoobench-data` checkout next to
this one, and Ollama with `nomic-embed-text`):

```sh
bun run pairs:mine      # 200 pairs -> .local/merge-pairs/candidates.json, 40 held out
# More likely merges, no claim reused, environment facts included:
bun run pairs:mine --bands top-up --env-facts --exclude .local/merge-pairs/candidates.json \
  --seed 20261215 --out .local/merge-pairs/candidates-topup.json
bun run pairs:label     # label at http://127.0.0.1:4747 (S same, D different, U unsure, ? keys)
bun run scripts/label-pairs.ts --export .local/merge-pairs/pairs-v2.json
```

The export has the fixture's shape, so `scripts/merge-judge.ts --pairs` reads
it. The labeler shows only the two claims: never the cosine, band, split, or
any model's answer, so none of them can sway a label. The claims come from a
gated dataset, so everything stays under the gitignored `.local/`.

## Principles

1. **Verifiers are born trivial** — file exists, JSON field equals value,
   command output matches. Letta had to repair 53% of theirs; ours never ship
   ambiguous.
2. **The split is auditable** — every memory item carries trajId provenance;
   a lint proves no held-out trajectory contributed to the memory.
3. **Cheap to fail** — every stage after extraction is local and free.
