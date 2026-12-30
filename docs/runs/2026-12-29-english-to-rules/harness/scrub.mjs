// Replaces local paths and email addresses in model output before it is saved.
// A headless call still sees its working folder, so replies can quote it.
import os from "node:os"
import path from "node:path"

/** pattern matches a folder with any separator, including JSON-escaped ones. */
const pattern = (folder) => new RegExp(folder.split(/[\\/]+/).filter(Boolean)
  .map((part) => part.replace(/[.*+?^${}()|[\]]/g, "\\$&")).join("[\\\\/]+"), "gi")

const cwd = path.join(os.tmpdir(), "english-to-rules-empty")
const folders = [[cwd, "<workspace>"], [os.tmpdir(), "<tmp>"], [os.homedir(), "<home>"]].map(([f, name]) => [pattern(f), name])
const email = /[\w.%+-]+@(?!example\.)[\w-]+(\.[\w-]+)*\.[a-z]{2,}/gi

/** scrub returns text with local folders and non-example emails replaced. */
export const scrub = (text) => folders.reduce((t, [find, name]) => t.replace(find, name), text).replace(email, "<email>")
