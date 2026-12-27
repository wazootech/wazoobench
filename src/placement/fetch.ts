/** Downloads issue data of the public wazootech repositories, and the history of their package.json files. */
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { $ } from "bun"
import type { Issue, Manifest } from "./types"

const OUT = ".local/placement/raw"
/** REPOS holds the workspace's checkouts, for the history of package.json. */
const REPOS = resolve(process.env.WAZOO_REPOS ?? "../../../repos")

/** REFERENCES finds "#12" and "wazootech/repo#12" in an issue body. */
const REFERENCES = `[(.body // "") | scan("(?:wazootech/([A-Za-z0-9._-]+))?#([0-9]+)")]`
const ROW = `{number, title, author: .user.login, created: .created_at, closed: .closed_at, labels: [.labels[].name], pull: (.pull_request != null), references: ${REFERENCES}}`

async function issues(repo: string): Promise<Issue[]> {
  const path = `repos/wazootech/${repo}/issues?state=all&per_page=100`
  const text = await $`gh api --paginate ${path} --jq ${`.[] | ${ROW}`}`.text()
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const row = JSON.parse(line)
      const found: [string | null, string][] = row.references
      const references = [...new Set(found.map(([other, number]) => `${other ?? repo}#${number}`))]
      return { ...row, repo, references }
    })
}

/** manifests reads every committed version of every package.json, oldest first. */
async function manifests(repo: string): Promise<Manifest[]> {
  const dir = `${REPOS}/${repo}`
  if (!existsSync(dir)) return []
  const files = (await $`git -C ${dir} ls-tree -r --name-only origin/main`.quiet().text())
    .split("\n")
    .filter((file) => /(^|\/)package\.json$/.test(file) && !/fixture|example/.test(file))
  const found: Manifest[] = []
  for (const file of files) {
    const log = await $`git -C ${dir} log --reverse --format=${"%H %cI"} origin/main -- ${file}`.quiet().text()
    for (const [commit, date] of log.split("\n").filter(Boolean).map((line) => line.split(" "))) {
      const shown = await $`git -C ${dir} show ${`${commit}:${file}`}`.quiet().nothrow().text()
      try {
        const { name, version, dependencies, devDependencies } = JSON.parse(shown)
        if (!name) continue
        found.push({ repo, file, date: new Date(date).toISOString(), name, version, requires: { ...devDependencies, ...dependencies } })
      } catch {
        // The commit deleted the file, or left it broken.
      }
    }
  }
  return found
}

const listed = await $`gh repo list wazootech --visibility public --no-archived --limit 100 --json name --jq ${".[].name"}`.text()
const repos = listed.split("\n").filter(Boolean).sort()
mkdirSync(OUT, { recursive: true })
const allIssues: Issue[] = []
const allManifests: Manifest[] = []
for (let i = 0; i < repos.length; i += 8) {
  const group = repos.slice(i, i + 8)
  for (const found of await Promise.all(group.map(issues))) allIssues.push(...found)
  for (const found of await Promise.all(group.map(manifests))) allManifests.push(...found)
}
writeFileSync(`${OUT}/issues.json`, JSON.stringify(allIssues))
writeFileSync(`${OUT}/manifests.json`, JSON.stringify(allManifests))
console.log({ repos: repos.length, issues: allIssues.length, manifestVersions: allManifests.length })
