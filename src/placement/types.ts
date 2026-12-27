/** Issue is a GitHub issue or pull request of a public repository. */
export interface Issue {
  repo: string
  number: number
  title: string
  author: string
  created: string
  closed: string | null
  labels: string[]
  pull: boolean
  /** references are the issues its text names, as "repo#12". */
  references: string[]
}

/** Manifest is one committed version of a package.json. */
export interface Manifest {
  repo: string
  file: string
  date: string
  name: string
  version?: string
  /** requires maps each dependency to its version range. */
  requires: Record<string, string>
}
