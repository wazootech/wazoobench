import { describe, expect, test } from "bun:test"
import { selectClaimBindings } from "../src/dream"
import type { Claim, ClaimType } from "../src/extraction"
import { createGraphClient, serializeGraph } from "../src/graph"
import type { Outcome } from "../src/ontology"
import type { Trajectory } from "../src/corpus"

const TYPES: ClaimType[] = ["fact", "event", "preference", "relationship", "plan"]
const OUTCOMES: Outcome[] = ["PASS", "FAIL", "unknown"]

// One claim of each type for each outcome. The trajectories have no events,
// because the dream phase imports them that way.
const claims: Claim[] = OUTCOMES.flatMap((outcome) =>
  TYPES.map((type, i) => ({
    id: `urn:claim:${outcome}:${type}`,
    type,
    subject: `subject ${i}`,
    action: "uses",
    object: `object ${i}`,
    when: `day ${i}`,
    where: `place ${i}`,
    claimText: `${type} claim of a ${outcome} run`,
    speaker: "assistant",
    extractor: "llm",
    trajId: `t-${outcome}`,
    turn: i + 1,
    outcome,
  }))
)
const trajs: Trajectory[] = OUTCOMES.map((outcome) => ({
  trajId: `t-${outcome}`,
  path: `${outcome}.json`,
  sessionId: undefined,
  events: [],
  outcome,
  lineCount: 1,
}))
const turtle = serializeGraph(trajs, claims)

async function select(...sources: string[]) {
  const client = await createGraphClient({ dbPath: ":memory:", searchIndexOnImport: "disabled" })
  for (const data of sources) {
    await client.import({ source: { kind: "serialized", data, contentType: "text/turtle" } })
  }
  const bindings = await selectClaimBindings(client)
  client.close()
  return bindings
    .map((b) => [b.claimText, b.type, b.subject, b.action, b.object, b.where, b.trajId, b.turn, b.outcome, b.speaker])
    .sort()
}

const expected = claims
  .map((c) => [c.claimText, c.type, c.subject, c.action, c.object, c.where, c.trajId, c.turn, c.outcome, c.speaker])
  .sort()

describe("claims in the shared vocabulary", () => {
  test("every claim is selected once, with no status, whatever its type and outcome", async () => {
    expect(await select(turtle)).toEqual(expected)
  })

  test("a leftover status from an older graph does not change the selection", async () => {
    const memory = "https://worlds.wazoo.dev/ns/memory#"
    const old = claims
      .map((c, i) => `<${c.id}> <${memory}status> <${memory}${i % 2 ? "Active" : "Superseded"}> .`)
      .join("\n")
    expect(await select(turtle, old)).toEqual(expected)
  })

  test("http://schema.org/ reads the same, alone or next to https", async () => {
    const http = turtle.replaceAll("https://schema.org/", "http://schema.org/")
    expect(http).not.toBe(turtle)
    expect(await select(http)).toEqual(expected)
    expect(await select(turtle, http)).toEqual(expected)
  })

  test("writes no replaced term, and leaves an unknown outcome out", () => {
    expect(turtle).not.toMatch(/http:\/\/schema\.org|worlds\.wazoo\.dev|wazoo\.dev\/ns\/|OutcomeUnknown/)
    const unknown = serializeGraph(trajs.slice(2), claims.slice(10))
    expect(unknown).not.toContain("schema:actionStatus")
  })
})
