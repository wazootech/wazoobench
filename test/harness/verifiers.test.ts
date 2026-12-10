/**
 * Verifiers, secret scrubbing and memory delivery modes (all offline).
 */
import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { familySections, splitSections } from "@/harness/memory-modes"
import { pruneMemoryFolder } from "@/harness/presenter"
import { redactResult, redactSecrets } from "@/harness/secrets"
import { parseContractOutput } from "@/harness/verifier-contract"
import { artifactCheck, messageCheck, runChecks } from "@/harness/verifiers"

describe("verifiers", () => {
  test("message checks grade an embedded regex, else quoted strings", () => {
    const regex = { name: "r", spec: 'final message matches r"\\$542\\.2231\\s*USD"' }
    expect(messageCheck(regex, "total $542.2231 USD").passed).toBe(true)
    expect(messageCheck(regex, "total 542").passed).toBe(false)
    const quoted = { name: "q", spec: 'says "hello world" and "goodbye now"' }
    expect(messageCheck(quoted, "hello world, goodbye now").passed).toBe(true)
    expect(messageCheck({ name: "x", spec: "vague" }, "").gradedBy).toBe("ungradeable-spec")
  })

  test("artifact checks resolve absolute names like Python's workdir / name", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wb-art-"))
    writeFileSync(path.join(dir, "solution.py"), "")
    expect(artifactCheck({ name: "a", spec: "writes solution.py" }, dir).passed).toBe(true)
    const abs = path.join(dir, "plan.md").replaceAll("\\", "/")
    writeFileSync(abs, "")
    expect(artifactCheck({ name: "b", spec: `writes ${abs}` }, "/nonexistent").passed).toBe(true)
  })

  test("contract output lines become named results", () => {
    expect(parseContractOutput("noise\nPASS a: ok\nFAIL b: broke: badly\n")).toEqual([
      { name: "a", passed: true, detail: "ok", gradedBy: "contract-command" },
      { name: "b", passed: false, detail: "broke: badly", gradedBy: "contract-command" },
    ])
  })

  test("a shared contract command runs once and container-only checks are skipped", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wb-run-"))
    const counter = path.join(dir, "count").replaceAll("\\", "/")
    const command = `echo x >> ${counter}; echo 'PASS one: ok'; echo 'FAIL two: no'`
    const spec = {
      trajId: "t9999",
      prompt: "",
      verifier: {
        checks: [
          { name: "one", command, locallyVerified: true },
          { name: "two", command, locallyVerified: true },
          { name: "box", locallyVerified: false, localVerification: "container-required" },
        ],
      },
    }
    const results = runChecks(spec, dir, "")
    expect(results.map((r) => [r.name, r.passed, r.skipped ?? false])).toEqual([
      ["one", true, false],
      ["two", false, false],
      ["box", false, true],
    ])
    expect(readFileSync(counter, "utf8").trim().split("\n")).toHaveLength(1)
  })
})

describe("secrets", () => {
  test("hyphenated Anthropic keys, env assignments and nested values are scrubbed", () => {
    const text = "ANTHROPIC_API_KEY=sk-ant-api03-AbCdEf_123-xyz456789012345 and sk-abcdefghijklmnop1234"
    const out = redactSecrets(text)
    expect(out).not.toContain("AbCdEf")
    expect(out).not.toContain("abcdefghijklmnop")
    expect(redactResult({ a: [{ b: "Bearer abcdefghijklmnopqrstu" }], n: 3 })).toEqual({
      a: [{ b: "Bearer [REDACTED]" }],
      n: 3,
    })
  })
})

describe("memory modes", () => {
  const md = [
    "# Memory",
    "preamble",
    "",
    "## Repo work conventions",
    "see skills/repo.md",
    "",
    "## Word2Vec pipeline builder",
    "see skills/w2v.md",
    "",
    "## General working rules",
    "be careful",
  ].join("\n")

  test("sections split in order and the family picks its section plus the general rules", () => {
    expect([...splitSections(md).keys()]).toEqual([
      "Repo work conventions",
      "Word2Vec pipeline builder",
      "General working rules",
    ])
    expect(familySections(md, "unassigned").map(([t]) => t)).toEqual(["Repo work conventions", "General working rules"])
    expect(familySections(md, "nope").map(([t]) => t)).toEqual(["General working rules"])
  })

  test("family mode prunes MEMORY.md and unreferenced skills", () => {
    const root = mkdtempSync(path.join(tmpdir(), "wb-mem-"))
    mkdirSync(path.join(root, "skills"))
    writeFileSync(path.join(root, "MEMORY.md"), md)
    for (const f of ["repo.md", "w2v.md"]) writeFileSync(path.join(root, "skills", f), "x")
    const stats = pruneMemoryFolder(root, "unassigned")
    expect([stats.skills_kept, stats.skills_total]).toEqual([1, 2])
    expect(readFileSync(path.join(root, "MEMORY.md"), "utf8")).not.toContain("Word2Vec")
  })
})
