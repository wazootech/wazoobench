/** The Git baseline: one line of JSON per issue and package, searched with ripgrep. */
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { $ } from "bun"
import { packageIri, V } from "./facts"
import type { Snapshot } from "./facts"
import { ISSUE, PULL } from "./queries"
import type { Store } from "./stores"
import type { Issue, Manifest } from "./types"

const repoIri = (repo: string) => `https://github.com/wazootech/${repo}`
const issueIri = (id: string) => repoIri(id.replace("#", "/issues/"))
const iriOf = (issue: Issue) => issueIri(`${issue.repo}#${issue.number}`)
const SDK = "@wazootech/worlds-sdk"

/** writeFiles writes a snapshot as a Git repository would hold it, and commits it. */
export async function writeFiles(dir: string, snapshot: Snapshot): Promise<void> {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(`${dir}/issues`, { recursive: true })
  for (const [repo, issues] of Map.groupBy(snapshot.issues, (issue) => issue.repo))
    writeFileSync(`${dir}/issues/${repo}.jsonl`, issues.map((issue) => JSON.stringify(issue)).join("\n"))
  writeFileSync(`${dir}/packages.jsonl`, snapshot.manifests.map((manifest) => JSON.stringify(manifest)).join("\n"))
  await $`git init -q && git add . && git -c user.name=bench -c user.email=bench@example.com commit -qm data`.cwd(dir).quiet()
}

/** openFiles answers each question the way a script with ripgrep would: find the lines, then read them. */
export function openFiles(dir: string): Store {
  async function find<T>(pattern: string, path: string): Promise<T[]> {
    const found = await $`rg --no-filename --no-line-number --no-messages -e ${pattern} ${path}`.cwd(dir).quiet().nothrow()
    if (found.exitCode > 1) throw new Error(`rg: ${found.stderr}`)
    return found.stdout.toString().split("\n").filter(Boolean).map((line) => JSON.parse(line))
  }
  const dependents = (name: string) => find<Manifest>(`"requires":.*"${name}":`, "packages.jsonl")
  const open = async (path = "issues") => find<Issue>('"closed":null', path)
  const one = async (iri: string) => {
    const [, repo, number] = iri.match(/([^/]+)\/issues\/(\d+)$/)!
    return (await find<Issue>(`"number":${number},`, `issues/${repo}.jsonl`))[0]
  }
  const perRepo = (issues: Issue[]) => [...Map.groupBy(issues, (i) => i.repo)].map(([repo, all]) => `${all.length} | ${repoIri(repo)}`)
  const titled = (issues: Issue[]) => issues.map((issue) => `${iriOf(issue)} | ${issue.title}`)

  const answers: Record<string, () => Promise<string[]>> = {
    "direct-dependents": async () => (await dependents(SDK)).map((m) => m.name),
    "all-dependents": async () => {
      const seen = new Set<string>()
      const queue = [SDK]
      for (let name = queue.pop(); name; name = queue.pop())
        for (const { name: found } of await dependents(name)) if (!seen.has(found)) seen.add(found), queue.push(found)
      return [...seen]
    },
    "version-ranges": async () => (await dependents("typescript")).map((m) => `${m.name} | ${m.requires.typescript}`),
    "one-issue": async () => {
      const issue = await one(ISSUE)
      const row = (key: string, value: string) => `${value} | ${V}${key}`
      return [
        `${V}Issue | http://www.w3.org/1999/02/22-rdf-syntax-ns#type`,
        row("title", issue.title), row("repo", repoIri(issue.repo)), row("author", issue.author),
        row("state", issue.closed ? "closed" : "open"), row("created", issue.created),
        ...(issue.closed ? [row("closed", issue.closed)] : []),
        ...issue.labels.map((label) => row("label", label)),
        ...issue.references.map((id) => row("references", issueIri(id))),
      ]
    },
    "why-this-pull": async () => {
      const found = await Promise.all((await one(PULL)).references.map((id) => one(issueIri(id))))
      return titled(found.filter(Boolean))
    },
    "open-in-repo": async () => titled(await open("issues/worlds-api.jsonl")),
    "open-bugs": async () => titled((await open()).filter((issue) => issue.labels.includes("bug"))),
    "open-in-dependents": async () => {
      const repos = [...new Set((await dependents(SDK)).map((m) => `issues/${m.repo}.jsonl`))]
      return perRepo((await Promise.all(repos.map((path) => open(path)))).flat())
    },
    "open-per-repo": async () => perRepo(await open()),
    "last-closed": async () =>
      (await find<Issue>('"closed":"', "issues"))
        .sort((a, b) => b.closed!.localeCompare(a.closed!) || iriOf(a).localeCompare(iriOf(b)))
        .slice(0, 10)
        .map((issue) => `${issue.closed} | ${iriOf(issue)}`),
  }
  return {
    query: async (name) => (await answers[name]()).sort(),
    search: async (text) => (await $`rg -i -w --max-count 20 ${text} issues`.cwd(dir).quiet().nothrow()).stdout.toString().split("\n").length - 1,
    close() {},
  }
}
