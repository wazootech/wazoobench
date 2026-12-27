/** The five tasks. freeze.ts writes them down with their right answers before the first run. */
import { SINCE, type Row } from "./oracle"

const INTRO = `You are a coding agent working on the public repositories of the GitHub organization wazootech.
You have no checkouts and no internet here. A "world" (an RDF graph) holds the facts, and the command \`world\` asks it:

  world sparql 'SELECT ...'     the rows as tab-separated text, at most 1,000 (it also reads the query from stdin)
  world search 'some words'     keyword search

Prefix: PREFIX p: <urn:placement:>
- Packages, one for each package.json: <https://www.npmjs.com/package/NAME> a p:Package ; p:name ; p:repo ; p:version ; p:dependsOn (another package).
  Each dependency, runtime or development, also has an edge with its version range: ?edge p:from ?package ; p:to ?dependency ; p:range ?range.
  A package without a p:Package type is an outside package.
- Issues and pull requests: <https://github.com/wazootech/REPO/issues/NUMBER> a p:Issue or p:Pull ; p:title ; p:repo ; p:author ; p:state ("open" or "closed") ; p:created ; p:closed (xsd:dateTime) ; p:label ; p:references (issues and pull requests its text names; a target without a p:title isn't in the world).
  Pull requests use /issues/ in their address too.
- Repositories: <https://github.com/wazootech/REPO>.

Get every fact from the world. In your answer, write issues and pull requests as REPO#NUMBER and repositories by name only.

Task: `

const END = (rows: string) => `

Finish with the short text asked for, then one \`\`\`json block: an array with one object for each row, shaped like ${rows}. Lists can be in any order, and are [] when empty.`

/** Task is one prompt and its right answer. */
export interface Task {
  name: string
  prompt: string
  expected: Row[]
}

const tasks: Record<string, [text: string, rows: string]> = {
  rollout: [
    `we want to release a breaking change in @wazootech/sparql-engine. Find every package in the world that depends on it, directly or through other packages, including development dependencies. Write a rollout plan of at most 200 words that says in which order to update the repositories and why.`,
    `{"package": "NAME", "repo": "REPO", "range": "its declared range for @wazootech/sparql-engine, or \\"indirect\\" if it has none"}`,
  ],
  typescript: [
    `we are moving every package to TypeScript 7.1.2. Find each package whose declared range for typescript doesn't allow 7.1.2 (npm's rules). For each, list the open pull requests in its repository, because the change may conflict with them. Write the text of a tracking issue of at most 200 words that says where to start.`,
    `{"package": "NAME", "repo": "REPO", "range": "RANGE", "openPulls": ["REPO#NUMBER"]}`,
  ],
  bugs: [
    `triage the open issues (not pull requests) labelled "bug" in all repositories. For each, list every other issue or pull request that references it, open or closed, so that we can see which ones somebody has already worked on. Write a triage note of at most 200 words that says which three to take first and why.`,
    `{"issue": "REPO#NUMBER", "mentionedBy": ["REPO#NUMBER"]}`,
  ],
  context: [
    `you are about to start on wazoo-cli#73. Collect its context: every issue and pull request in the world that is at most two references away from it, following references in both directions. Leave out wazoo-cli#73 itself and anything without a title in the world. Write a briefing of at most 200 words that says what is done, what is open and what to do first.`,
    `{"item": "REPO#NUMBER", "kind": "issue" or "pull", "state": "open" or "closed"}`,
  ],
  notes: [
    `write the release notes for wazoo-console and the @wazootech packages it depends on, directly or through other @wazootech packages. Take the repositories those packages live in, wazoo-console's included. For each repository, count the pull requests closed at or after ${SINCE}, and list the issues (not pull requests) that those pull requests reference and that are still open, in any repository. Write the notes in at most 250 words, grouped by repository, from the titles.`,
    `{"repo": "REPO", "closedPulls": 0, "openIssues": ["REPO#NUMBER"]}`,
  ],
}

/** PROMPTS maps each task's name to its whole prompt. */
export const PROMPTS: Record<string, string> = Object.fromEntries(
  Object.entries(tasks).map(([name, [text, rows]]) => [name, INTRO + text + END(rows)]),
)

/** canonical writes rows so that the order of rows, keys and lists doesn't matter. */
export function canonical(rows: Row[]): string[] {
  return rows
    .map((row) => JSON.stringify(Object.keys(row).sort().map((key) => [key, Array.isArray(row[key]) ? row[key].toSorted() : row[key]])))
    .sort()
}

/** grade compares the last JSON block of an answer with the expected rows. The text around it isn't graded. */
export function grade(answer: string, expected: Row[]): { correct: boolean; missing: string[]; extra: string[] } {
  const block = [...answer.matchAll(/```json\s*([\s\S]*?)```/g)].at(-1)?.[1]
  let found: string[] = []
  try {
    found = canonical(JSON.parse(block ?? "[]"))
  } catch {
    // Broken JSON counts as an empty answer.
  }
  const right = canonical(expected)
  const missing = right.filter((row) => !found.includes(row))
  const extra = found.filter((row, i) => !right.includes(row) || found.indexOf(row) !== i)
  return { correct: !missing.length && !extra.length, missing, extra }
}
