# Does a local copy of a world make an agent's tasks faster?

**The pilot doesn't rule it out by the agreed rule, but a pass looks unlikely.** Waiting for the world took 6% to 22% of the time, and at least 10% in four of five tasks. Most of that wait is the query itself, which a copy also has to run. An estimate from the same questions puts the time saved at a median of −2.5%, or 1.2% with a better-tuned copy. The pass mark is 10%.

This is the "Start small" step of [wazoobench#59](https://github.com/wazootech/wazoobench/issues/59): five tasks, once each, with the hosted-style world only. The 30-run comparison didn't run, so no agent has used a copy yet.

## Every run

Claude Code 2.1.358 with `claude-sonnet-5-6`, on 2026-12-26. The [tasks, right answers and rule](tasks.json) were committed in `78b05f4`, before the first run, and haven't changed.

| Task | Total | Waiting for the world | Share | Questions | Failed | Output tokens | All input tokens | Correct |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| rollout | 37.5 s | 8.1 s | 21.6% | 11 | 1 | 4,024 | 63,684 | yes |
| typescript | 31.3 s | 3.3 s | 10.4% | 8 | 0 | 3,632 | 45,598 | yes |
| bugs | 47.1 s | 6.7 s | 14.2% | 11 | 1 | 4,437 | 98,472 | yes |
| context | 29.2 s | 6.1 s | 20.9% | 4 | 1 | 2,619 | 47,658 | yes |
| notes | 30.6 s | 1.7 s | 5.7% | 5 | 0 | 3,446 | 99,244 | yes |

One more run, `smoke`, checked the setup with a question that no task asks. It is in [`runs.json`](runs.json) with the token details.

- No request got a 429 or a 503, so the API's limits didn't change the times.
- The three failures were heavy queries: two hit the API's 5-second limit (`QUERY_TIMEOUT`), and one its row limit (`QUERY_TOO_LARGE`). The two timeouts are 10.4 s of the 25.9 s waited in total.
- The transcripts show that the agent used only the `world` command, and once read its own saved output of it.

## What the rule says

**The rule doesn't stop the experiment.** It stops only if the share is under 10% in all five tasks, and four are over, one of them only just.

The rule is sound but weak. The share is the most a copy could save if it answered in no time, and a real copy doesn't. It could also be stricter: the pass mark is a median of five, so three tasks under 10% are enough to rule out a pass.

## How much of the wait can a copy remove?

I added this check after seeing the pilot, so it is an estimate and not part of the rule. It asks the pilot's 39 questions again, each in a new process, without an agent:

- **API:** the local API without the added delay.
- **Copy:** a SQLite copy with the published `@wazootech/worlds-sqlite`.
- **Tuned copy:** the same after SQLite's `ANALYZE`, because the published package reads the whole graph for some queries ([worlds-sdk-ts#512](https://github.com/wazootech/worlds-sdk-ts/issues/512)).

Sums in seconds, from [`replay.json`](replay.json):

| Task | Waited in the pilot | Added delay | API | Copy | Tuned copy | Saved, copy | Saved, tuned copy |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| rollout | 8.1 | 1.7 | 6.0 | 23.5 | 22.6 | −2.5% | −0.7% |
| typescript | 3.3 | 1.2 | 0.3 | 1.6 | 1.2 | −0.1% | 1.2% |
| bugs | 6.7 | 1.7 | 1.4 | 4.0 | 2.9 | 2.1% | 4.5% |
| context | 6.1 | 0.6 | 5.6 | 31.0 | 2.9 | −4.6% | 5.2% |
| notes | 1.7 | 0.8 | 0.4 | 1.5 | 1.1 | −4.5% | −3.2% |

"Saved" is the pilot's wait, less the copy's answers and 1.6 s to make the copy, as a share of the total time. It assumes that the copy also gives up after 5 seconds. Without that limit, one question took 21 s on both copies, and another reached the replay's 30-second limit on the untuned one.

- **Without the cost of making the copy**, the medians are 1.9% and 6.5%.
- **The network is a small part.** The added delay is 2% to 4% of each task's time.
- **A local read isn't free.** The copy's quickest answers took 0.12 to 0.2 s, about as long as the network delay. Most of that is starting the SQLite package: a keyword search took 0.15 s in a new process and 0.5 ms in one already open.

## Why these numbers are uncertain

- **One run for each task.** The number of questions and the model's own time change from run to run. The typescript wait is 0.14 s above the 10% line.
- **The estimate assumes the same questions.** An agent with a copy may ask others.
- **The pilot was slower than the replay.** Its waits, less the added delay, were longer than the API's times in the replay in four of five tasks. The copy would probably slow down in the same conditions, so the savings are more likely too high than too low. A first replay on the same day gave higher times for the untuned copy.
- **The tasks are mostly lookups.** They end in a short text, and the agent edits no code and runs no tests. Longer tasks would have a smaller share.
- **The hosted world is a stand-in:** `worlds-api` at `c8a032c` on this laptop, plus 150 ms for each request. Production's own query times with 13,997 facts are unknown.
- **The setup cost time too.** The sandbox refused three harmless commands, and each cost the agent a turn. The first command of the smoke run also waited about 4 s for the shell to start. A copy changes neither.
- The agent got the vocabulary in its prompt. Without it, it would ask more questions.

## What the full comparison would use

Six times the pilot: about 18 minutes of agent time, 110,000 output tokens, 0.5 million cache-write tokens and 1.7 million cache-read tokens. At list prices that is about $3. On the subscription it costs nothing extra: the pilot moved the 5-hour usage from 11% to 12%, with other sessions running too.

**Recommendation: don't run it yet.** The likely saving is a second or two in a 30-second task, which 3 runs each can't separate from noise. Two changes would make it worth testing: worlds-sdk-ts#512, and a copy that stays open between questions. The slow queries are also worth fixing on the API, where they cost more than the network.

## Run it again

```sh
bun src/placement/fetch.ts                 # needs gh, and WAZOO_REPOS if the repositories aren't beside this one
# in worlds-api: pnpm dev --local --ip 127.0.0.1 --port 9931
bun src/agent-placement/load.ts            # fails if the facts differ from the frozen ones
bun src/agent-placement/run.ts smoke rollout typescript bugs context notes
bun src/agent-placement/replay.ts
```

New downloads have newer titles and labels, so `load.ts` will probably refuse them. For new facts, change `FROZEN_AT` and `RUN` in `snapshot.ts` and run `freeze.ts` first. The runs use the Claude subscription and drop any API key. Transcripts stay in the ignored `.local/`.

Written by an agent on Ethan's behalf.
