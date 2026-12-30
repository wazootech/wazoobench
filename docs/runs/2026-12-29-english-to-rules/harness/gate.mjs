// The gate: turns an action's facts into RDF and runs a check over it on the
// published @wazootech packages.
import { dataFactory as f, MemoryStore, parseTurtleQuads, WazooSparqlEngine } from "@wazootech/sparql-engine"
import { createRdfjsShaclSource, SHAPES_GRAPH, validateWrite } from "@wazootech/worlds-sdk/shacl"

export const EX = "https://example.org/gate#"
const XSD = "http://www.w3.org/2001/XMLSchema#"
const TYPE = f.namedNode("http://www.w3.org/1999/02/22-rdf-syntax-ns#type")
const ex = (name) => f.namedNode(EX + name)

/** datatypeOf picks the literal type of a value from the vocabulary description. */
function literal(value, description) {
  if (typeof value === "boolean") return f.literal(String(value), f.namedNode(XSD + "boolean"))
  if (typeof value === "number") {
    const type = /^decimal/.test(description ?? "") || !Number.isInteger(value) ? "decimal" : "integer"
    return f.literal(String(value), f.namedNode(XSD + type))
  }
  if (/^dateTime\b/.test(description ?? "")) return f.literal(value, f.namedNode(XSD + "dateTime"))
  if (/^date\b/.test(description ?? "")) return f.literal(value, f.namedNode(XSD + "date"))
  return f.literal(String(value))
}

/** nestedTypes reads "object, may repeat: {name: string, startHour: decimal ...}". */
function nestedTypes(description) {
  const body = /\{(.*)\}/.exec(description ?? "")?.[1] ?? ""
  return Object.fromEntries(body.split(",").map((part) => part.split(":").map((s) => s.trim())).filter((p) => p.length === 2))
}

/** quadsOf writes an action's facts as triples about ex:action. */
export function quadsOf(facts, vocab) {
  const action = ex("action")
  const quads = [f.quad(action, TYPE, ex("Action"))]
  for (const [key, raw] of Object.entries(facts)) {
    for (const [i, value] of [raw].flat().entries()) {
      if (value === null || value === undefined) continue
      if (typeof value !== "object") {
        quads.push(f.quad(action, ex(key), literal(value, vocab[key])))
        continue
      }
      const node = ex(`${key}${i + 1}`)
      const types = nestedTypes(vocab[key])
      quads.push(f.quad(action, ex(key), node))
      for (const [k, v] of Object.entries(value)) {
        if (v !== null && v !== undefined) quads.push(f.quad(node, ex(k), literal(v, types[k])))
      }
    }
  }
  return quads
}

const storeOf = (quads) => {
  const store = new MemoryStore()
  for (const quad of quads) store.addQuad(quad)
  return store
}

/** runSparql returns "block" when the ASK query is true. */
export async function runSparql(query, quads) {
  if (!/\bASK\b/i.test(query)) throw new Error("not an ASK query")
  const engine = new WazooSparqlEngine({ store: storeOf(quads) })
  const response = await engine.execute({ query, timeoutMs: 5000 })
  if (response.kind !== "ask") throw new Error(`not an ASK query: ${response.kind}`)
  return response.data.boolean ? "block" : "allow"
}

/** runShacl returns "block" when writing the action would break the shapes. */
export async function runShacl(turtle, quads) {
  const graph = f.namedNode(SHAPES_GRAPH)
  const shapes = parseTurtleQuads(turtle).map((q) => f.quad(q.subject, q.predicate, q.object, graph))
  if (shapes.length === 0) throw new Error("no shapes")
  try {
    await validateWrite({ patch: { insertions: quads, deletions: [] }, source: createRdfjsShaclSource(storeOf(shapes)) })
    return "allow"
  } catch (error) {
    if (error.name === "ShaclViolationError") return "block"
    throw error
  }
}

export const run = (format, check, quads) => (format === "shacl" ? runShacl(check, quads) : runSparql(check, quads))
