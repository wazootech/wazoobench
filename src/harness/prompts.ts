/**
 * The task agent's prompts. The arms differ only by MEMORY_PROMPT and the recall tools.
 */
import { SCHEMA, PROV, WAZOO } from "../ontology"

/** DEFAULT_COMPLETION_MARKER is the benchmark's "I'm done" string; the agent echoes it to finish. */
export const DEFAULT_COMPLETION_MARKER = "COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT"

/** TASK_PROMPT is the instruction both arms get. */
export const TASK_PROMPT = `You are a general task-solving agent working inside a Linux sandbox with a shell.

Solve the task given in the user message. Write and run code, inspect files, and
use whatever is installed in the container. Work step by step until the task is
done.

The \`bash\` tool runs a shell command and returns stdout, stderr and the exit
code. Finish by ensuring the task's required artifacts exist on disk; the grader
checks the filesystem, not your prose.`

/** MEMORY_PROMPT tells the memory arm what the world holds and how to query it. */
export const MEMORY_PROMPT = `You also have memory: a knowledge graph of facts from similar past tasks. Search
it before you start, and again when you get stuck. Follow what applies to this
task, and ignore what doesn't.

- \`searchWorld\` finds facts by keyword or meaning.
- \`executeSparql\` runs a read-only SPARQL query, for exact lookups.

Each fact is a wazoo:Memory with schema:about (its subject), schema:text (the
fact), schema:identifier (the past run it came from) and prov:wasDerivedFrom (the
message). schema:actionStatus is schema:CompletedActionStatus when that run
passed, and schema:FailedActionStatus when it failed.

PREFIX schema: <${SCHEMA._iri}>
PREFIX prov: <${PROV._iri}>
PREFIX wazoo: <${WAZOO._iri}>`

/** buildSystemPrompt is the system prompt for a run with or without memory. */
export function buildSystemPrompt(hasMemory: boolean): string {
  return hasMemory ? `${TASK_PROMPT}\n\n${MEMORY_PROMPT}` : TASK_PROMPT
}

/** hasCompletionMarker is true when the marker is set and appears in text. */
export function hasCompletionMarker(text: string, marker: string): boolean {
  return marker !== "" && text.includes(marker)
}
