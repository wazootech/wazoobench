/** Writes the tasks, their right answers and the rule to a file, to commit before the first run. */
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { ORACLE } from "./oracle"
import { FROZEN_AT, frozenFacts, frozenSnapshot, RUN, sha256 } from "./snapshot"
import { PROMPTS, type Task } from "./tasks"

if (existsSync(`${RUN}/tasks.json`)) throw new Error("the tasks are already frozen")
const snapshot = frozenSnapshot()
const facts = frozenFacts()
const tasks: Task[] = Object.entries(PROMPTS).map(([name, prompt]) => ({ name, prompt, expected: ORACLE[name](snapshot) }))
const passMark = {
  correct: "A run is correct when its last JSON block has exactly the expected rows. Order doesn't matter, and the text isn't graded.",
  pilot: "Each task once with the hosted-style world. If waiting for the world takes less than 10% of the total time in all five tasks, a copy can't reach the pass mark: stop.",
  comparison: "Pass: the median over the 5 tasks of the time saved is at least 10%, and the local runs have no more wrong results. A task's time is the median of its 3 runs.",
}
mkdirSync(RUN, { recursive: true })
writeFileSync(`${RUN}/tasks.json`, JSON.stringify({ frozenAt: FROZEN_AT, facts: facts.length, sha256: sha256(facts), passMark, tasks }, null, 2) + "\n")
console.log(tasks.map((task) => `${task.name}: ${task.expected.length} rows`))
