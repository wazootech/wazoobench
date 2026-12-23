/**
 * Where the corpus-derived material lives: task specs, verifier assets, the
 * train/held-out split and labeled claim pairs. The FrontierMemory corpus may
 * not be republished outside a gated repository, so none of it is kept here.
 */
import path from "node:path"

/** DATA is the private wazoobench-data checkout: $WAZOOBENCH_DATA, or the folder next to this repo. */
export const DATA = path.resolve(
  process.env.WAZOOBENCH_DATA || path.join(import.meta.dir, "..", "..", "wazoobench-data"),
)

/** dataPath joins a path inside the private data checkout. */
export function dataPath(...parts: string[]): string {
  return path.join(DATA, ...parts)
}
