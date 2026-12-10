/**
 * Builds the task agent's system prompt for each memory delivery mode.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import type { MemoryMode } from "./memory-modes"
import { inlinePresenterBlock } from "./presenter"
import { ENTRY_FILE, memoryPrompt, NO_MEMORY_PROMPT, systemPrompt } from "./prompts"

/** PromptInputs is what the system prompt depends on. */
export interface PromptInputs {
  /** The seeded memory folder in the workdir; null for the control arm and inline mode. */
  memoryDir: string | null
  memoryMode: MemoryMode
  /** The source memory folder, read by inline mode. */
  memorySource: string | null
  familyId: string
}

/** BuiltPrompt is a system prompt plus the presenter block it injected (if any). */
export interface BuiltPrompt {
  prompt: string
  presenter: string
}

/** buildSystemPrompt assembles the system prompt: folder pointer + MEMORY.md, or inline rules. */
export function buildSystemPrompt(inputs: PromptInputs): BuiltPrompt {
  const { memoryDir, memoryMode, memorySource, familyId } = inputs
  if (memoryMode === "inline") {
    // presenter model: rules injected directly; no folder exists, so no pointer in the
    // prompt (pointing at "(none)" would contradict the injected rules).
    const presenter = memorySource !== null ? inlinePresenterBlock(memorySource, familyId) : ""
    let prompt = systemPrompt("(injected below)", "(injected below)")
    prompt += "\n\n=== MEMORY RULES — distilled from similar past tasks; follow every rule that applies ===\n"
    prompt += presenter + "\n=== END MEMORY RULES ==="
    return { prompt, presenter }
  }
  let prompt = systemPrompt(memoryDir ?? "(none)", ENTRY_FILE)
  if (memoryDir === null) return { prompt: `${prompt}\n\n${NO_MEMORY_PROMPT}`, presenter: "" }
  const entry = path.join(memoryDir, ENTRY_FILE)
  prompt += `\n\n${memoryPrompt(memoryDir, entry)}`
  const entryText = readFileSync(entry, "utf8")
  if (entryText) prompt += `\n\n${ENTRY_FILE} content:\n\n${entryText}`
  return { prompt, presenter: "" }
}
