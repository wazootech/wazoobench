/** Turns issues and manifests into N-Quads. */
import { readFileSync } from "node:fs"
import type { Issue, Manifest } from "./types"

/** V is the experiment's own vocabulary. It is only for this benchmark. */
export const V = "urn:placement:"
const TYPE = "<http://www.w3.org/1999/02/22-rdf-syntax-ns#type>"
const DATE = "^^<http://www.w3.org/2001/XMLSchema#dateTime>"

/** Snapshot is the state of the projects at one moment. */
export interface Snapshot {
  issues: Issue[]
  manifests: Manifest[]
}

/** loadHistory reads what fetch.ts downloaded. */
export function loadHistory(dir = ".local/placement/raw"): Snapshot {
  const read = (name: string) => JSON.parse(readFileSync(`${dir}/${name}.json`, "utf8"))
  return { issues: read("issues"), manifests: read("manifests") }
}

/** at returns the projects as they were at a date: titles and labels are today's, because GitHub's list has no older ones. */
export function at(history: Snapshot, date: string): Snapshot {
  const latest = new Map<string, Manifest>()
  for (const manifest of history.manifests) {
    if (manifest.date > date) continue
    const key = `${manifest.repo}/${manifest.file}`
    const known = latest.get(key)
    if (!known || manifest.date >= known.date) latest.set(key, manifest)
  }
  const issues = history.issues
    .filter((issue) => issue.created <= date)
    .map((issue) => (issue.closed && issue.closed > date ? { ...issue, closed: null } : issue))
  return { issues, manifests: [...latest.values()] }
}

const iri = (value: string) => `<${value}>`
const text = (value: string) => JSON.stringify(value.replace(/[\u0000-\u001f\u007f]/g, " "))
const repoIri = (repo: string) => iri(`https://github.com/wazootech/${repo}`)
const issueIri = (id: string) => iri(`https://github.com/wazootech/${id.replace("#", "/issues/")}`)
export const packageIri = (name: string) => `https://www.npmjs.com/package/${name}`

function manifestFacts(manifest: Manifest): string[] {
  const subject = iri(packageIri(manifest.name))
  const facts = [
    `${subject} ${TYPE} <${V}Package> .`,
    `${subject} <${V}name> ${text(manifest.name)} .`,
    `${subject} <${V}repo> ${repoIri(manifest.repo)} .`,
  ]
  if (manifest.version) facts.push(`${subject} <${V}version> ${text(manifest.version)} .`)
  for (const [name, range] of Object.entries(manifest.requires)) {
    const edge = iri(`${V}requires/${encodeURIComponent(`${manifest.name}>${name}`)}`)
    facts.push(
      `${subject} <${V}dependsOn> ${iri(packageIri(name))} .`,
      `${edge} <${V}from> ${subject} .`,
      `${edge} <${V}to> ${iri(packageIri(name))} .`,
      `${edge} <${V}range> ${text(range)} .`,
    )
  }
  return facts
}

function issueFacts(issue: Issue): string[] {
  const subject = issueIri(`${issue.repo}#${issue.number}`)
  const facts = [
    `${subject} ${TYPE} <${V}${issue.pull ? "Pull" : "Issue"}> .`,
    `${subject} <${V}title> ${text(issue.title)} .`,
    `${subject} <${V}repo> ${repoIri(issue.repo)} .`,
    `${subject} <${V}author> ${text(issue.author)} .`,
    `${subject} <${V}state> ${text(issue.closed ? "closed" : "open")} .`,
    `${subject} <${V}created> ${text(issue.created)}${DATE} .`,
  ]
  if (issue.closed) facts.push(`${subject} <${V}closed> ${text(issue.closed)}${DATE} .`)
  for (const label of issue.labels) facts.push(`${subject} <${V}label> ${text(label)} .`)
  for (const other of issue.references) facts.push(`${subject} <${V}references> ${issueIri(other)} .`)
  return facts
}

/** subset keeps every package and the newest issues, until it has about `size` facts. */
export function subset(snapshot: Snapshot, size: number): Snapshot {
  let count = new Set(snapshot.manifests.flatMap(manifestFacts)).size
  const issues: Issue[] = []
  for (const issue of snapshot.issues.toSorted((a, b) => b.created.localeCompare(a.created))) {
    const facts = issueFacts(issue).length
    if (count + facts > size) break
    issues.push(issue)
    count += facts
  }
  return { manifests: snapshot.manifests, issues }
}

/** toFacts returns the distinct facts of a snapshot. */
export function toFacts(snapshot: Snapshot): string[] {
  return [...new Set([...snapshot.manifests.flatMap(manifestFacts), ...snapshot.issues.flatMap(issueFacts)])]
}

/** copies repeats a snapshot under other repository and package names, to reach sizes we have no real data for. */
export function copies(snapshot: Snapshot, count: number): Snapshot {
  const all: Snapshot = { issues: [...snapshot.issues], manifests: [...snapshot.manifests] }
  for (let i = 1; i < count; i++) {
    const rename = (name: string) => `${name}-copy${i}`
    for (const issue of snapshot.issues) {
      const references = issue.references.map((id) => id.replace("#", `-copy${i}#`))
      all.issues.push({ ...issue, repo: rename(issue.repo), references })
    }
    for (const manifest of snapshot.manifests) {
      const requires = Object.fromEntries(Object.entries(manifest.requires).map(([name, range]) => [rename(name), range]))
      all.manifests.push({ ...manifest, repo: rename(manifest.repo), name: rename(manifest.name), requires })
    }
  }
  return all
}
