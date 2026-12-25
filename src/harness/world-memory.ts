/**
 * Opens the train-only world for one task's memory arm.
 */
import { existsSync } from "node:fs"
import type { SqliteWorldsSdk } from "@wazootech/worlds-sqlite"
import { createGraphClient } from "../graph"
import { sparqlPrefixes, SCHEMA } from "../ontology"

async function ask(world: SqliteWorldsSdk, pattern: string): Promise<boolean> {
  const response = await world.sparql({ query: `${sparqlPrefixes(SCHEMA._iri)}\nASK { ${pattern} }` })
  if (response.kind !== "ask") throw new Error("the world did not answer an ASK query")
  return response.data.boolean
}

/**
 * openWorld opens the world at dbPath. It throws when the file is missing, has
 * no claims, or holds facts from the task's own run, which would leak the answer.
 */
export async function openWorld(dbPath: string, trajId: string, modelDir?: string): Promise<SqliteWorldsSdk> {
  if (!existsSync(dbPath)) throw new Error(`no world at ${dbPath}; build it with \`bun run world\``)
  const world = await createGraphClient({ dbPath, modelDir })
  try {
    if (!(await ask(world, "?claim a wazoo:Memory"))) throw new Error(`the world at ${dbPath} has no claims`)
    if (await ask(world, `?s schema:identifier ${JSON.stringify(trajId)}`))
      throw new Error(`the world at ${dbPath} holds facts from ${trajId}, the task under test`)
    return world
  } catch (err) {
    world.close()
    throw err
  }
}
