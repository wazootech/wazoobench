/** Works out the right answers from the frozen snapshot in plain code, without the world or SPARQL. */
import type { Snapshot } from "@/placement/facts"
import type { Issue } from "@/placement/types"

/** Row is one line of an answer. A list has no order. */
export type Row = Record<string, string | number | string[]>

const id = (issue: Issue) => `${issue.repo}#${issue.number}`

/** dependents returns every package that needs `name`, directly or through another package. */
export function dependents({ manifests }: Snapshot, name: string): string[] {
  const seen = new Set<string>()
  const queue = [name]
  for (let next = queue.pop(); next; next = queue.pop())
    for (const manifest of manifests)
      if (manifest.requires[next] && !seen.has(manifest.name)) {
        seen.add(manifest.name)
        queue.push(manifest.name)
      }
  return [...seen]
}

function rollout(snapshot: Snapshot): Row[] {
  const names = new Set(dependents(snapshot, "@wazootech/sparql-engine"))
  return snapshot.manifests
    .filter((manifest) => names.has(manifest.name))
    .map((manifest) => ({ package: manifest.name, repo: manifest.repo, range: manifest.requires["@wazootech/sparql-engine"] ?? "indirect" }))
}

function typescript({ manifests, issues }: Snapshot): Row[] {
  return manifests
    .filter((manifest) => manifest.requires.typescript && !Bun.semver.satisfies("7.1.2", manifest.requires.typescript))
    .map((manifest) => {
      const open = issues.filter((i) => i.repo === manifest.repo && !i.closed && i.pull)
      return { package: manifest.name, repo: manifest.repo, range: manifest.requires.typescript, openPulls: open.map(id) }
    })
}

function bugs({ issues }: Snapshot): Row[] {
  return issues
    .filter((issue) => !issue.pull && !issue.closed && issue.labels.includes("bug"))
    .map((issue) => {
      const mentions = issues.filter((other) => other !== issue && other.references.includes(id(issue)))
      return { issue: id(issue), mentionedBy: mentions.map(id) }
    })
}

function context({ issues }: Snapshot): Row[] {
  const start = "wazoo-cli#73"
  const known = new Map(issues.map((issue) => [id(issue), issue]))
  const near = (from: string) => [
    ...(known.get(from)?.references ?? []),
    ...issues.filter((issue) => issue.references.includes(from)).map(id),
  ]
  const reached = new Set([start, ...near(start)])
  for (const one of near(start)) for (const two of near(one)) reached.add(two)
  reached.delete(start)
  return [...reached]
    .flatMap((key) => known.get(key) ?? [])
    .map((issue) => ({ item: id(issue), kind: issue.pull ? "pull" : "issue", state: issue.closed ? "closed" : "open" }))
}

/** SINCE is the start of the period of the release notes. */
export const SINCE = "2026-12-24T00:00:00Z"

function notes({ manifests, issues }: Snapshot): Row[] {
  const names = new Set(["wazoo-console"])
  for (const name of names)
    for (const manifest of manifests)
      if (manifest.name === name) for (const other of Object.keys(manifest.requires)) if (other.startsWith("@wazootech/")) names.add(other)
  const repos = new Set(manifests.filter((manifest) => names.has(manifest.name)).map((manifest) => manifest.repo))
  const known = new Map(issues.map((issue) => [id(issue), issue]))
  return [...repos].map((repo) => {
    const pulls = issues.filter((issue) => issue.repo === repo && issue.pull && issue.closed && issue.closed >= SINCE)
    const open = new Set(pulls.flatMap((pull) => pull.references).filter((ref) => known.has(ref) && !known.get(ref)!.closed && !known.get(ref)!.pull))
    return { repo, closedPulls: pulls.length, openIssues: [...open] }
  })
}

/** ORACLE maps each task's name to the code that finds its right answer. */
export const ORACLE: Record<string, (snapshot: Snapshot) => Row[]> = { rollout, typescript, bugs, context, notes }
