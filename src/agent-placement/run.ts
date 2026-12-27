/**
 * Runs a task with headless Claude Code against the world that load.ts filled, and records its times.
 * It uses the Claude subscription, never an API key. Usage: bun src/agent-placement/run.ts <task|smoke>...
 */
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join, resolve } from "node:path"
import { RUN } from "./snapshot"
import { summarize, type Line } from "./summary"
import { grade, type Task } from "./tasks"

const MODEL = "claude-sonnet-5-6"
const DELAY_MS = 150
const MAX_TURNS = 60
const LIMIT_MS = 10 * 60_000
const LOCAL = resolve(".local/agent-placement")

/** SMOKE checks the setup with a question that no task asks. */
const SMOKE: Task = {
  name: "smoke",
  prompt: `Run: world sparql 'SELECT (COUNT(*) AS ?n) WHERE { ?s ?p ?o }' and answer with one \`\`\`json block: [{"n": NUMBER}]`,
  expected: [{ n: JSON.parse(readFileSync(`${RUN}/tasks.json`, "utf8")).facts }],
}

/** childEnv drops every Anthropic and Claude variable of this session, so that the child uses the subscription login, and every token. */
function childEnv(extra: Record<string, string>): Record<string, string> {
  const kept = Object.entries(process.env).filter(([key]) => !/^(ANTHROPIC|CLAUDE|WORLD_|GH_|GITHUB_)|TOKEN|SECRET|API_KEY/i.test(key))
  return { ...(Object.fromEntries(kept) as Record<string, string>), ...extra }
}

/** prepare makes an empty folder for the agent, and beside it the `world` command. */
async function prepare() {
  const root = mkdtempSync(join(tmpdir(), "placement-"))
  const [cwd, bin] = [join(root, "work"), join(root, "bin")]
  mkdirSync(cwd)
  mkdirSync(bin)
  const built = await Bun.build({ entrypoints: [resolve("src/agent-placement/world.ts")], target: "bun", outdir: bin })
  if (!built.success) throw new Error("could not build the world command")
  const slashes = (path: string) => path.replaceAll("\\", "/")
  writeFileSync(join(bin, "world"), `#!/bin/sh\nexec "${slashes(process.execPath)}" "${slashes(join(bin, "world.js"))}" "$@"\n`)
  chmodSync(join(bin, "world"), 0o755)
  return { cwd, bin, log: join(root, "world.jsonl") }
}

async function run(task: Task) {
  const { cwd, bin, log } = await prepare()
  const api = JSON.parse(readFileSync(".local/agent-placement-world.json", "utf8"))
  const env = childEnv({ WORLD_BASE: api.base, WORLD_ID: api.world, WORLD_LOG: log, WORLD_DELAY_MS: String(DELAY_MS) })
  const path = Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH"
  env[path] = bin + delimiter + env[path]
  const deny = ["Read(//c/Users/*/workspaces/**)", "WebFetch", "WebSearch"]
  const args = [
    "-p", "--model", MODEL, "--output-format", "stream-json", "--verbose", "--max-turns", String(MAX_TURNS),
    "--restricted", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--no-chrome",
    "--permission-mode", "dontAsk", "--tools", "Bash,Read,Glob,Grep", "--allowedTools", "Bash(world:*)",
    "--settings", JSON.stringify({ permissions: { deny }, autoMemoryEnabled: false }),
  ]
  const started = Date.now()
  const child = Bun.spawn(["claude", ...args], { cwd, env, stdin: new Blob([task.prompt]), stdout: "pipe", stderr: "pipe" })
  const timer = setTimeout(() => child.kill(), LIMIT_MS)
  const errors = new Response(child.stderr).text()
  const lines: Line[] = []
  let rest = ""
  const decoder = new TextDecoder()
  for await (const chunk of child.stdout) {
    const parts = (rest + decoder.decode(chunk, { stream: true })).split("\n")
    rest = parts.pop()!
    for (const part of parts) if (part.trim()) lines.push({ at: Date.now(), event: JSON.parse(part) })
  }
  const exit = await child.exited
  clearTimeout(timer)
  const totalMs = Date.now() - started
  const calls = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []

  const answer: string = lines.findLast(({ event }) => event.type === "result")?.event.result ?? ""
  const row = { task: task.name, model: MODEL, exit, ...summarize(totalMs, calls, lines), ...grade(answer, task.expected) }
  mkdirSync(LOCAL, { recursive: true })
  const name = `${task.name}-${started}`
  writeFileSync(`${LOCAL}/${name}.transcript.json`, JSON.stringify({ lines, calls, stderr: await errors, cwd }, null, 1))
  appendFileSync(`${LOCAL}/runs.jsonl`, JSON.stringify({ started: new Date(started).toISOString(), ...row }) + "\n")
  console.log(JSON.stringify(row))
}

const { tasks }: { tasks: Task[] } = JSON.parse(readFileSync(`${RUN}/tasks.json`, "utf8"))
for (const name of process.argv.slice(2)) {
  const task = [...tasks, SMOKE].find((one) => one.name === name)
  if (!task) throw new Error(`no task ${name}`)
  await run(task)
}
