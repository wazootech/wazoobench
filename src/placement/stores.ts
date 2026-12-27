/** The three places a query can go: a SQLite file, the Worlds API, or files searched with ripgrep. */
import { Database } from "bun:sqlite"
import { createSqliteWorldsSdk } from "@wazootech/worlds-sqlite"
import { answer } from "./queries"

/** Store answers the experiment's queries. */
export interface Store {
  query(name: string, sparql: string): Promise<string[]>
  /** search returns how many results a keyword search gave. */
  search(text: string): Promise<number>
  close(): void
}

/** IMPORT_FACTS is the most facts the API takes in one import. */
export const IMPORT_FACTS = 10_000

/** openLocal opens a world in a SQLite file. */
export async function openLocal(path: string) {
  const sdk = await createSqliteWorldsSdk({ path, createHandle: (file) => new Database(file) as never })
  const store: Store = {
    async query(_name, sparql) {
      const response = await sdk.sparql({ query: sparql })
      if (response.kind !== "select") throw new Error(`expected rows, got ${response.kind}`)
      return answer(response.data as never)
    },
    async search(text) {
      return ((await sdk.search({ query: text, limit: 20 } as never)).results ?? []).length
    },
    close: () => sdk.close(),
  }
  return { sdk, store }
}

/** Api is where a world is served, and the token that opens it. The token is never printed. */
export interface Api {
  base: string
  world: string
  token?: string
}

/** callApi sends one request, and fails on any status but a success. */
export async function callApi(api: Api, path: string, init: { method?: string; body?: string } = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  if (api.token) headers.Authorization = `Bearer ${api.token}`
  const response = await fetch(`${api.base}/worlds/${api.world}${path}`, { method: init.method ?? "GET", headers, body: init.body })
  const text = await response.text()
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return { text, response }
}

/** openApi queries a world over HTTP. */
export function openApi(api: Api): Store {
  const post = (path: string, body: unknown) => callApi(api, path, { method: "POST", body: JSON.stringify(body) })
  return {
    query: async (_name, sparql) => answer(JSON.parse((await post("/sparql", { query: sparql })).text)),
    search: async (text) => JSON.parse((await post("/search", { query: text, limit: 20 })).text).results.length,
    close() {},
  }
}
