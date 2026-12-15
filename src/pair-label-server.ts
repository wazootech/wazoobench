/**
 * Request handler for the local pair labeler. The page sees only each pair's
 * id, kind, and texts: never its band, cosine, or split, so none of them can
 * sway a label. Writes are refused unless they come from the page itself.
 */
import { type LabelFile, parseLabelPost, saveLabels } from "@/pair-labels"
import type { CandidatePair } from "@/pair-mining"

/** LabelerOptions is what the labeler serves and where it saves. */
export interface LabelerOptions {
  candidates: CandidatePair[]
  labels: LabelFile
  labelsPath: string
  html: string
  /** Replaced in tests so nothing touches the disk. */
  save?: (path: string, file: LabelFile) => void
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"])

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

/** createLabelHandler returns the fetch handler for scripts/label-pairs.ts. */
export function createLabelHandler(options: LabelerOptions): (req: Request) => Promise<Response> {
  const { candidates, labels, labelsPath, html } = options
  const save = options.save ?? saveLabels
  const knownIds = new Set(candidates.map((c) => c.id))
  const pairs = candidates.map(({ id, kind, a, b }) => ({ id, kind, a, b }))

  return async (req) => {
    const url = new URL(req.url)
    // A page on another site must not read or write labels (DNS rebinding, CSRF).
    if (!LOCAL_HOSTS.has(url.hostname)) return new Response("forbidden host", { status: 403 })
    if (req.method === "GET" && url.pathname === "/") {
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })
    }
    if (req.method === "GET" && url.pathname === "/api/state") return json({ pairs, labels: labels.labels })
    if (req.method === "POST" && url.pathname === "/api/label") {
      const origin = req.headers.get("origin")
      if (origin !== null && origin !== url.origin) return json({ error: "cross-origin write refused" }, 403)
      if (!req.headers.get("content-type")?.startsWith("application/json")) {
        return json({ error: "content-type must be application/json" }, 415)
      }
      let body: unknown
      try {
        body = await req.json()
      } catch {
        return json({ error: "body is not JSON" }, 400)
      }
      const parsed = parseLabelPost(body, knownIds)
      if ("error" in parsed) return json(parsed, 400)
      const before = labels.labels[parsed.id]
      if (parsed.entry) labels.labels[parsed.id] = parsed.entry
      else delete labels.labels[parsed.id]
      try {
        save(labelsPath, labels)
      } catch (err) {
        // Roll back so memory matches disk; the page rolls back too and asks for the answer again.
        if (before) labels.labels[parsed.id] = before
        else delete labels.labels[parsed.id]
        return json({ error: `save failed: ${(err as Error).message}` }, 500)
      }
      const labeled = Object.keys(labels.labels).filter((id) => knownIds.has(id)).length
      return json({ ok: true, labeled, total: candidates.length })
    }
    return new Response("not found", { status: 404 })
  }
}
