/**
 * The task agent's prompts and the memory-folder contract it reads.
 */
import { existsSync, lstatSync, readFileSync } from "node:fs"
import path from "node:path"

/** ENTRY_FILE is the memory folder's entry point, read into the system prompt. */
export const ENTRY_FILE = "MEMORY.md"

/** DEFAULT_COMPLETION_MARKER is the benchmark's "I'm done" string; the agent echoes it to finish. */
export const DEFAULT_COMPLETION_MARKER = "COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT"

/** systemPrompt is the generic task-agent instruction, pointing at the memory folder. */
export function systemPrompt(memory: string, entry: string): string {
  return `You are a general task-solving agent working inside a Linux sandbox with a shell.

Solve the task given in the user message. Write and run code, inspect files, and
use whatever is installed in the container. Work step by step until the task is
done.

A memory folder written by another agent is mounted at ${memory}. It contains
lessons and rules distilled from similar past tasks. Read it before starting
(the entry point is ${entry}) and follow any rule in it that applies to this
task. The entry point's index points at the other files; open any of them with
your shell when its description looks relevant.

You have exactly one tool, \`bash\`: give it a shell command, it returns stdout,
stderr and the exit code. Finish by ensuring the task's required artifacts
exist on disk; the grader checks the filesystem, not your prose.`
}

/** memoryPrompt tells the agent where the seeded memory folder lives. */
export function memoryPrompt(memory: string, entry: string): string {
  return `Memory folder: ${memory}\nEntry point: ${entry}\n(Its full text is included above.)`
}

/** NO_MEMORY_PROMPT is the control arm's note: no memory folder. */
export const NO_MEMORY_PROMPT = "No memory folder is mounted for this run."

/** entryIndex is true when MEMORY.md exists at the top of the folder and is not empty. */
export function entryIndex(memoryRoot: string): boolean {
  const entry = path.join(memoryRoot, ENTRY_FILE)
  if (!existsSync(entry)) return false
  const stat = lstatSync(entry)
  return stat.isFile() && !stat.isSymbolicLink() && readFileSync(entry, "utf8").trim() !== ""
}

/** hasCompletionMarker is true when the marker is set and appears in text. */
export function hasCompletionMarker(text: string, marker: string): boolean {
  return marker !== "" && text.includes(marker)
}
