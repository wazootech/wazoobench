// One headless, tool-less Claude call through the local CLI (subscription auth).
import { mkdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { scrub } from "./scrub.mjs"

export const MODELS = { haiku: "claude-haiku-5-5", sonnet: "claude-sonnet-5-6", opus: "claude-opus-5-6" }

const cwd = path.join(os.tmpdir(), "english-to-rules-empty")
mkdirSync(cwd, { recursive: true })

// Paid keys must never be used, and the parent session must not leak in.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_|CLAUDE)/i.test(k)))

/** ask sends one prompt and returns the reply text with usage. */
export async function ask(model, system, prompt, attempt = 1) {
  const args = ["claude", "-p", "--model", MODELS[model], "--effort", "medium", "--system-prompt", system,
    "--tools", "", "--safe-mode", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "",
    "--no-session-persistence", "--output-format", "json"]
  const started = Date.now()
  const proc = Bun.spawn(args, { cwd, env, stdin: new TextEncoder().encode(prompt), stdout: "pipe", stderr: "pipe" })
  const timer = setTimeout(() => proc.kill(), 240_000)
  const out = await new Response(proc.stdout).text()
  await proc.exited
  clearTimeout(timer)
  try {
    const body = JSON.parse(out)
    if (body.is_error) throw new Error(String(body.result).slice(0, 200))
    return { text: scrub(body.result), ms: Date.now() - started, outputTokens: body.usage?.output_tokens ?? 0, usd: body.total_cost_usd ?? 0 }
  } catch (error) {
    if (attempt >= 3) return { failed: String(error.message ?? error).slice(0, 200) }
    await Bun.sleep(20_000 * attempt)
    return ask(model, system, prompt, attempt + 1)
  }
}

/** pool runs jobs with a fixed number of workers, stopping new jobs at the deadline. */
export async function pool(jobs, workers, deadline, work) {
  let next = 0
  let done = 0
  const worker = async () => {
    while (next < jobs.length && Date.now() < deadline) {
      await work(jobs[next++])
      if (++done % 50 === 0) console.log(`${done}/${jobs.length} ${new Date().toTimeString().slice(0, 8)}`)
    }
  }
  await Promise.all(Array.from({ length: workers }, worker))
  return { done, total: jobs.length }
}
