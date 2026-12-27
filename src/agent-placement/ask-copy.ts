/** Answers one question from a SQLite copy in its own process, as a command would, and prints how long that took. */
const start = performance.now()
const [file, command, input, limit] = process.argv.slice(2)
// Loaded here so that the time includes it: a command without a copy doesn't need the package.
const { openLocal } = await import("@/placement/stores")
const { sdk } = await openLocal(file)
let ok = true
try {
  if (command === "sparql") await sdk.sparql({ query: input, timeoutMs: Number(limit) })
  else await sdk.search({ query: input, limit: 20 } as never)
} catch {
  ok = false
}
console.log(JSON.stringify({ ms: performance.now() - start, ok }))
sdk.close()

export {}
