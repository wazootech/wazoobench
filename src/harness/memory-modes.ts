/**
 * Memory delivery modes (iteration 3).
 *
 * iter2 finding: the memory arm read MEMORY.md but opened ZERO skill files
 * (the pointers were never followed) and the control beat the memory arm 3/3
 * vs 2/3 at the 800k ceiling. The memory is present but inert — a
 * delivery-interface problem. Two candidate fixes, selected by --memory-mode:
 *
 *   folder (default) = iter2 behavior: full MEMORY.md dumped into the prompt
 *   family           = librarian fix: seed only the task family's sections
 *                      plus their referenced skill files
 *   inline           = presenter fix: no full-index dump; the family's rules
 *                      go straight into the system prompt as imperatives
 */
import { cpSync, existsSync, rmSync, statSync } from "node:fs"
import path from "node:path"
import { entryIndex } from "./prompts"

/** MemoryMode selects how the memory arm receives its memory. */
export type MemoryMode = "folder" | "family" | "inline"

/** FAMILY_TO_SECTION maps a spec family to its MEMORY.md section title. */
export const FAMILY_TO_SECTION: Record<string, string> = {
  "word2vec-pipeline": "Word2Vec pipeline builder",
  "dapt-pcap-network-stats": "DAPT pcap network stats",
  "algotune-optimization": "Solver speedup optimization",
  "agentic-mcp-sheets": "Agentic MCP workplace (world server)",
  "repo-work-conventions": "Repo work conventions",
  // READY-set tasks whose spec family is "unassigned" are code-issue solving,
  // which the memory's repo-work family covers.
  unassigned: "Repo work conventions",
}

/** GENERAL_SECTION is the MEMORY.md section that applies to every task. */
export const GENERAL_SECTION = "General working rules"

/** resolveFamilyId is a spec's family, or "unassigned". */
export function resolveFamilyId(spec: { family?: string }): string {
  return spec.family || "unassigned"
}

/** seedMemory copies the memory folder into <workdir>/memory/; true when it has a usable entry point. */
export function seedMemory(memorySource: string | null, workdir: string): boolean {
  const target = path.join(workdir, "memory")
  if (existsSync(target)) rmSync(target, { recursive: true, force: true })
  if (memorySource === null || !existsSync(memorySource) || !statSync(memorySource).isDirectory()) return false
  cpSync(memorySource, target, { recursive: true })
  return entryIndex(target)
}

/** splitSections splits markdown on '## ' headers into title -> body (header excluded), in file order. */
export function splitSections(mdText: string): Map<string, string> {
  const sections = new Map<string, string>()
  let title: string | null = null
  let lines: string[] = []
  for (const line of mdText.split(/\r?\n/)) {
    if (line.startsWith("## ")) {
      if (title !== null) sections.set(title, lines.join("\n").trim())
      title = line.slice(3).trim()
      lines = []
    } else if (title !== null) {
      lines.push(line)
    }
  }
  if (title !== null) sections.set(title, lines.join("\n").trim())
  return sections
}

/** familySections picks the family's section, then the general rules, as [title, body] pairs. */
export function familySections(mdText: string, familyId: string): [string, string][] {
  const sections = splitSections(mdText)
  const wanted = FAMILY_TO_SECTION[familyId]
  const picked: [string, string][] = []
  for (const [title, text] of sections) {
    if (title !== GENERAL_SECTION && wanted !== undefined && title === wanted) picked.push([title, text])
  }
  const general = sections.get(GENERAL_SECTION)
  if (general !== undefined) picked.push([GENERAL_SECTION, general])
  return picked
}
