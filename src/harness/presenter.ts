/**
 * Family-mode pruning and inline (presenter) rendering for the memory arm.
 */
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { familySections, GENERAL_SECTION, splitSections } from "./memory-modes"
import { ENTRY_FILE } from "./prompts"

const FAMILY_NAMES = path.join(import.meta.dir, "..", "..", "docs", "family-names.json")

/** PruneStats reports how much of the memory family mode kept. */
export interface PruneStats {
  full_entry_chars: number
  retained_chars: number
  sections_kept: string[]
  skills_kept: number
  skills_total: number
}

/** presenterBlocks extracts the matching family block (else the general block) from presenter.md. */
export function presenterBlocks(presenterText: string, familyId: string): string {
  const names = existsSync(FAMILY_NAMES)
    ? (JSON.parse(readFileSync(FAMILY_NAMES, "utf8")) as Record<string, string>)
    : {}
  // "unassigned" specs are repo/issue work, which repo-work-conventions covers
  const target = names[familyId === "unassigned" ? "repo-work-conventions" : familyId]
  const familyParts: string[] = []
  let generalPart = ""
  for (const [title, body] of splitSections(presenterText)) {
    if (title.startsWith("Family: ") && target && title.slice(8).trim() === target) {
      familyParts.push(`## ${title}\n\n${body}`)
    } else if (title === "Family: General working rules (all tasks)") {
      generalPart = `## ${title}\n\n${body}`
    }
  }
  // wazoobench#7: when a family block matched, the general block is dropped
  return familyParts.length > 0 ? familyParts.join("\n\n") : generalPart
}

function markdownFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  const entries = readdirSync(dir, { recursive: true, withFileTypes: true })
  return entries
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => path.join(e.parentPath, e.name))
    .sort()
}

/** pruneMemoryFolder rewrites the seeded MEMORY.md to the family's sections and drops unreferenced skills. */
export function pruneMemoryFolder(memoryRoot: string, familyId: string): PruneStats {
  const entry = path.join(memoryRoot, ENTRY_FILE)
  const mdText = readFileSync(entry, "utf8")
  const picked = familySections(mdText, familyId)
  // keep the original preamble (everything before the first '## ')
  const preamble = mdText.split("\n## ")[0]!.trim()
  const retained = [preamble, ...picked.map(([title, text]) => `## ${title}\n\n${text}`)]
  const newMd = retained.join("\n\n") + "\n"
  writeFileSync(entry, newMd)
  const keptFiles = new Set<string>()
  for (const [, text] of picked) {
    for (const match of text.matchAll(/skills\/[A-Za-z0-9._/-]+\.md/g))
      keptFiles.add(match[0].split("/").slice(1).join("/"))
  }
  const files = markdownFiles(path.join(memoryRoot, "skills"))
  let removed = 0
  for (const file of files) {
    if (!keptFiles.has(path.basename(file))) {
      rmSync(file)
      removed += 1
    }
  }
  return {
    full_entry_chars: Array.from(mdText).length,
    retained_chars: Array.from(newMd).length,
    sections_kept: [...new Set(picked.map(([title]) => title))].sort(),
    skills_kept: files.length - removed,
    skills_total: files.length,
  }
}

/** inlinePresenterBlock renders the family's rules for injection into the system prompt ("" when none match). */
export function inlinePresenterBlock(memoryRoot: string, familyId: string): string {
  // Prefer the export-side presenter.md; fall back to MEMORY.md sections for older folders.
  const presenterFile = path.join(memoryRoot, "presenter.md")
  if (existsSync(presenterFile)) {
    const blocks = presenterBlocks(readFileSync(presenterFile, "utf8"), familyId)
    if (blocks) return blocks
  }
  let picked = familySections(readFileSync(path.join(memoryRoot, ENTRY_FILE), "utf8"), familyId)
  if (picked.length === 0) return ""
  // when a task-family section matched, the general block is dropped rather than paid for every turn
  if (picked.length > 1) picked = picked.filter(([title]) => title !== GENERAL_SECTION)
  const lines = [
    "The following memory rules apply to THIS task. Treat them as standing",
    "instructions: follow them unless the task explicitly overrides them.",
    `Provenance for each rule lives under ${memoryRoot}/skills/.`,
  ]
  for (const [title, text] of picked) lines.push("", `## ${title}`, "", text)
  return lines.join("\n")
}
