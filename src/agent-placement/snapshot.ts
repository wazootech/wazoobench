/** The frozen facts that every run uses. fetch.ts of the earlier experiment downloads them. */
import { createHash } from "node:crypto"
import { at, loadHistory, subset, toFacts, type Snapshot } from "@/placement/facts"

/** RUN is where the committed files of this experiment live. */
export const RUN = "docs/runs/2026-12-26-agent-placement"
/** FROZEN_AT is the moment the snapshot shows. */
export const FROZEN_AT = "2026-12-27T06:13:47Z"
/** SIZE is about how many facts the world holds. */
const SIZE = 14_000

/** frozenSnapshot keeps every package and the newest issues. */
export const frozenSnapshot = (): Snapshot => subset(at(loadHistory(), FROZEN_AT), SIZE)

/** frozenFacts are the same facts as N-Quads. */
export const frozenFacts = (): string[] => toFacts(frozenSnapshot())

/** sha256 names a set of facts, whatever their order. */
export const sha256 = (facts: string[]): string => createHash("sha256").update(facts.toSorted().join("\n")).digest("hex")
