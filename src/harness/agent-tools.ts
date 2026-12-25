/**
 * The task agent's tools: bash in both arms, plus Worlds recall in the memory arm.
 */
import { createRecallTools } from "@wazootech/tools"
import type { WorldsSdkInterface } from "@wazootech/worlds-sdk"
import { asSchema } from "ai"
import { runBash, truncate } from "./shell"
import type { ToolSpec } from "./providers"

/** ToolOutcome is what one tool call returned; exitCode 0 means it worked. */
export interface ToolOutcome {
  exitCode: number
  output: string
}

/** AgentTool is a tool the model can call, and the code that runs it. */
export interface AgentTool extends ToolSpec {
  run(args: Record<string, unknown>): Promise<ToolOutcome>
}

/** BASH is the name of the shell tool. Every other tool reads memory. */
export const BASH = "bash"

/** bashTool runs shell commands in workdir. */
export function bashTool(workdir: string): AgentTool {
  return {
    name: BASH,
    description: "Run a shell command inside the task container. Returns the exit code, then stdout and stderr.",
    inputSchema: {
      type: "object",
      properties: { command: { type: "string", description: "The shell command to run." } },
      required: ["command"],
      additionalProperties: false,
    },
    strict: true,
    run: (args) => Promise.resolve(runBash(String(args.command ?? ""), workdir)),
  }
}

/** RecallTool is the part of an AI SDK tool that the harness uses. */
type RecallTool = ReturnType<typeof createRecallTools>["searchWorld" | "executeSparql"]

async function recallTool(name: string, tool: RecallTool): Promise<AgentTool> {
  const schema = asSchema(tool.inputSchema as Parameters<typeof asSchema>[0])
  const execute = tool.execute as (input: unknown, options: unknown) => Promise<{ success: boolean }>
  return {
    name,
    description: String(tool.description),
    inputSchema: (await schema.jsonSchema) as Record<string, unknown>,
    async run(args) {
      // The AI SDK checks inputs before it runs a tool, so this loop has to as well.
      const input = await schema.validate!(args)
      if (!input.success) return { exitCode: 1, output: `invalid input: ${input.error.message}` }
      const result = await execute(input.value, { toolCallId: name, messages: [] })
      return { exitCode: result.success ? 0 : 1, output: truncate(JSON.stringify(result)) }
    },
  }
}

/** recallTools are the published read-only Worlds tools: searchWorld and executeSparql. */
export function recallTools(client: WorldsSdkInterface): Promise<AgentTool[]> {
  const { searchWorld, executeSparql } = createRecallTools({ client })
  return Promise.all([recallTool("searchWorld", searchWorld), recallTool("executeSparql", executeSparql)])
}

/** runTool runs the named tool. An unknown name or a crash is an error the model can read. */
export async function runTool(
  tools: AgentTool[],
  name: string,
  args: Record<string, unknown>,
): Promise<ToolOutcome> {
  const tool = tools.find((t) => t.name === name)
  if (!tool) return { exitCode: 1, output: `unknown tool ${name}; use ${tools.map((t) => t.name).join(", ")}` }
  try {
    return await tool.run(args)
  } catch (err) {
    return { exitCode: 1, output: `${name} failed: ${err instanceof Error ? err.message : String(err)}` }
  }
}
