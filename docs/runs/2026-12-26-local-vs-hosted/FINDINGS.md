# Should a world be local, hosted, or both?

**Both: a local copy to read, and the hosted world as the source of truth.** Reading locally is about 100 times faster, but a copy goes out of date within hours.

The case tested is a coding agent that works across several repositories. The data is real: issues, pull requests and packages of the 40 public wazootech repositories. The 10 questions are in [`queries.ts`](../../../src/placement/queries.ts).

## The four hypotheses

| Hypothesis | Result |
| --- | --- |
| Local is at least 10 times faster | **Held.** 45 to 757 times by question, median 110 |
| That speed rarely matters to an agent | **Not tested.** No agent ran. Hosted adds about 0.16 s per question, so in a 5-minute task it takes about 90 questions to add 5% |
| A copy pays off within one session | **Held.** It costs 0.8 s, which about 5 questions earn back |
| Copies go out of date in shared projects | **Held.** 51% of answers differed after a day |

## Speed

Medians in milliseconds. Hosted was only run with 2,997 facts.

| Question | Local SQLite | Files and ripgrep | Hosted |
| --- | ---: | ---: | ---: |
| What depends on this package? | 1.0 | 13 | 131 |
| ... directly or indirectly? | 3.4 | 121 | 375 |
| Everything about one issue | 0.2 | 12 | 129 |
| Open issues in one repository | 1.7 | 12 | 147 |
| Open issues per repository | 1.4 | 24 | 137 |
| Keyword search | 0.4 | 23 | 125 |

About 75 ms of each hosted request is the trip itself, measured with `/health`.

**Local SQLite loses its lead as the world grows.** With 44,994 facts, it was slower than ripgrep on 9 of the 11. With a million, 6 of 10 questions passed the 30-second limit. The cause is missing indexes, and a trial fixed it: [worlds-sdk-ts#512](https://github.com/wazootech/worlds-sdk-ts/issues/512).

## Copying

- 2,997 facts: 0.42 s to export and 0.37 s to import. The file is 0.36 MB.
- 13,993 facts, near the hosted limit: a 1.7 MB file, 0.1 MB compressed, that imports in 1.3 s.

So at today's limits, size is not a reason to keep a world hosted.

## Out-of-date answers

Share of answers that differ from the live world, over 21 days of our own history:

| Age of the copy | All questions | Package questions | Open and closed issues |
| --- | ---: | ---: | ---: |
| 1 hour | 22% | 0% | 45% |
| 1 day | 51% | 27% | 85% |
| 1 week | 76% | 90% | 96% |

Our repositories change quickly, so a calmer project would score lower.

## Limits an agent would meet

- The free plan allows 75,000 database rows written a day. On a local copy of the API, 2,997 facts wrote about 43,000 rows and 13,993 wrote about 205,000, so filling a world takes about three days.
- The API takes 120 requests a minute.
- An API client can't ask cheaply whether its copy is out of date. The world's version is counted, but only the MCP server uses it.

## Not covered

- One laptop, one network and one moment. There were 10 timed runs per hosted question.
- Titles and labels are today's in the history, so real copies go out of date slightly faster.
- The Git baseline was cloned from this disk, not from GitHub.
- The million facts are 22 renamed copies of the real data.
- Hosted worlds near the size limit, and moving one ([worlds-api#335](https://github.com/wazootech/worlds-api/issues/335)).

## Run it again

```sh
bun src/placement/fetch.ts            # needs gh, and the repositories beside this one
bun src/placement/local.ts 3000 30
bun src/placement/stale.ts 21
WORLD_ID=<empty world> WORLD_TOKEN_FILE=<file> bun src/placement/hosted.ts 3000 10
```

Written by an agent on Ethan's behalf.
