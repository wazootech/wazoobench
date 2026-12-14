import { describe, expect, test } from "bun:test"
import { mkdtempSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createLabelHandler } from "@/pair-label-server"
import { exportLabeledPairs, type LabelFile, loadLabels, parseLabelPost, saveLabels } from "@/pair-labels"
import type { CandidatePair } from "@/pair-mining"

const pair = (id: string, band: string, split: CandidatePair["split"] = "practice"): CandidatePair => ({
  id, kind: "task-rule", band, cos: 0.8, split, a: `${id} a`, b: `${id} b`,
})
const candidates = [pair("m1", "top"), pair("m2", "random", "held-out"), pair("m3", "mid"), pair("m4", "mid")]
const ids = new Set(candidates.map((c) => c.id))
const now = new Date("2026-12-14T00:00:00Z")

describe("parseLabelPost", () => {
  test("accepts a valid label and rounds seconds", () => {
    expect(parseLabelPost({ id: "m1", label: "same", seconds: 4.26, note: " typo " }, ids, now)).toEqual({
      id: "m1", entry: { label: "same", seconds: 4.3, note: "typo", at: "2026-12-14T00:00:00.000Z" },
    })
  })

  test("null label means clear", () => {
    expect(parseLabelPost({ id: "m1", label: null }, ids)).toEqual({ id: "m1", entry: null })
  })

  test("rejects unknown ids, bad labels, bad seconds, and long notes", () => {
    expect(parseLabelPost({ id: "nope", label: "same", seconds: 1 }, ids)).toHaveProperty("error")
    expect(parseLabelPost({ id: "m1", label: "maybe", seconds: 1 }, ids)).toHaveProperty("error")
    expect(parseLabelPost({ id: "m1", label: "same", seconds: -1 }, ids)).toHaveProperty("error")
    expect(parseLabelPost({ id: "m1", label: "same", seconds: Number.NaN }, ids)).toHaveProperty("error")
    expect(parseLabelPost({ id: "m1", label: "same", seconds: 1, note: "x".repeat(501) }, ids)).toHaveProperty("error")
    expect(parseLabelPost("m1", ids)).toHaveProperty("error")
  })
})

describe("label store", () => {
  test("save then load round-trips and leaves no temp file", () => {
    const dir = mkdtempSync(join(tmpdir(), "labels-"))
    const path = join(dir, "labels.json")
    expect(loadLabels(path)).toEqual({ version: 1, labels: {} })
    const file: LabelFile = { version: 1, labels: { m1: { label: "different", seconds: 3, at: now.toISOString() } } }
    saveLabels(path, file)
    expect(loadLabels(path)).toEqual(file)
    expect(readdirSync(dir)).toEqual(["labels.json"])
  })

  test("export drops unsure and unlabeled pairs and derives merge and kind", () => {
    const at = now.toISOString()
    const file: LabelFile = { version: 1, labels: {
      m1: { label: "same", seconds: 2, at, note: "failure and fix" },
      m2: { label: "different", seconds: 2, at },
      m3: { label: "different", seconds: 2, at },
      m4: { label: "unsure", seconds: 9, at },
    } }
    const { pairs, unsure, unlabeled } = exportLabeledPairs(candidates, file)
    expect({ unsure, unlabeled }).toEqual({ unsure: 1, unlabeled: 0 })
    expect(pairs.map((p) => [p.id, p.merge, p.kind, p.split])).toEqual([
      ["m1", true, "paraphrase", "practice"],
      ["m2", false, "easy-negative", "held-out"],
      ["m3", false, "hard-negative", "practice"],
    ])
    expect(pairs[0].note).toBe("failure and fix")
  })
})

describe("label server", () => {
  const setup = () => {
    const saved: LabelFile[] = []
    const labels: LabelFile = { version: 1, labels: {} }
    const handler = createLabelHandler({
      candidates, labels, labelsPath: "unused", html: "<p>page</p>",
      save: (_path, file) => saved.push(structuredClone(file)),
    })
    return { handler, saved }
  }
  const postLabel = (body: unknown, headers: Record<string, string> = {}, host = "127.0.0.1:4747") =>
    new Request(`http://${host}/api/label`, {
      method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers },
    })

  test("state hides band, cosine, and split", async () => {
    const { handler } = setup()
    const state = await (await handler(new Request("http://127.0.0.1:4747/api/state"))).json()
    expect(state.pairs[0]).toEqual({ id: "m1", kind: "task-rule", a: "m1 a", b: "m1 b" })
    expect(JSON.stringify(state)).not.toMatch(/held-out|band|cos/)
  })

  test("a same-origin label is saved, and null clears it", async () => {
    const { handler, saved } = setup()
    const res = await handler(postLabel({ id: "m3", label: "same", seconds: 2 }, { origin: "http://127.0.0.1:4747" }))
    expect(await res.json()).toEqual({ ok: true, labeled: 1, total: 4 })
    expect(saved.at(-1)?.labels.m3.label).toBe("same")
    await handler(postLabel({ id: "m3", label: null }))
    expect(saved.at(-1)?.labels).toEqual({})
  })

  test("refuses cross-origin writes, other hosts, non-JSON bodies, and bad labels", async () => {
    const { handler, saved } = setup()
    const valid = { id: "m1", label: "same", seconds: 1 }
    expect((await handler(postLabel(valid, { origin: "https://evil.example" }))).status).toBe(403)
    expect((await handler(postLabel(valid, {}, "evil.example:4747"))).status).toBe(403)
    const form = new Request("http://127.0.0.1:4747/api/label", { method: "POST", body: "id=m1" })
    expect((await handler(form)).status).toBe(415)
    expect((await handler(postLabel({ id: "m1", label: "maybe", seconds: 1 }))).status).toBe(400)
    expect(saved).toHaveLength(0)
  })

  test("a failed save returns 500 and leaves the label unchanged", async () => {
    const labels: LabelFile = { version: 1, labels: {} }
    const handler = createLabelHandler({
      candidates, labels, labelsPath: "unused", html: "",
      save: () => {
        throw new Error("EPERM")
      },
    })
    const res = await handler(postLabel({ id: "m1", label: "same", seconds: 1 }))
    expect(res.status).toBe(500)
    expect(labels.labels).toEqual({})
  })

  test("serves the page and 404s anything else", async () => {
    const { handler } = setup()
    expect(await (await handler(new Request("http://localhost:4747/"))).text()).toBe("<p>page</p>")
    expect((await handler(new Request("http://localhost:4747/labels.json"))).status).toBe(404)
  })
})
