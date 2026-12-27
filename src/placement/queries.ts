/** The questions a coding agent asks about several repositories, in SPARQL. */
import { packageIri, V } from "./facts"

const SDK = `<${packageIri("@wazootech/worlds-sdk")}>`
const API = "<https://github.com/wazootech/worlds-api>"
const PREFIX = `PREFIX p: <${V}>\n`

/** ISSUE is an issue in every size of the data. PULL is a pull request that names issues. */
export const ISSUE = "https://github.com/wazootech/worlds-sdk-ts/issues/507"
export const PULL = "https://github.com/wazootech/worlds-sdk-ts/issues/509"

const sparql: Record<string, string> = {
  "direct-dependents": `SELECT ?name WHERE { ?x p:dependsOn ${SDK} ; p:name ?name }`,
  "all-dependents": `SELECT DISTINCT ?name WHERE { ?x p:dependsOn+ ${SDK} ; p:name ?name }`,
  "version-ranges": `SELECT ?name ?range WHERE { ?e p:to <${packageIri("typescript")}> ; p:from ?x ; p:range ?range . ?x p:name ?name }`,
  "one-issue": `SELECT ?p ?o WHERE { <${ISSUE}> ?p ?o }`,
  "why-this-pull": `SELECT ?issue ?title WHERE { <${PULL}> p:references ?issue . ?issue p:title ?title }`,
  "open-in-repo": `SELECT ?issue ?title WHERE { ?issue p:repo ${API} ; p:state "open" ; p:title ?title }`,
  "open-bugs": `SELECT ?issue ?title WHERE { ?issue p:label "bug" ; p:state "open" ; p:title ?title }`,
  "open-in-dependents": `SELECT ?repo (COUNT(DISTINCT ?issue) AS ?open) WHERE { ?x p:dependsOn ${SDK} ; p:repo ?repo . ?issue p:repo ?repo ; p:state "open" } GROUP BY ?repo`,
  "open-per-repo": `SELECT ?repo (COUNT(?issue) AS ?open) WHERE { ?issue p:state "open" ; p:repo ?repo } GROUP BY ?repo`,
  "last-closed": `SELECT ?issue ?closed WHERE { ?issue p:closed ?closed } ORDER BY DESC(?closed) ?issue LIMIT 10`,
}

/** QUERIES maps each question's name to its SPARQL. */
export const QUERIES: Record<string, string> = Object.fromEntries(
  Object.entries(sparql).map(([name, query]) => [name, PREFIX + query]),
)

/** SEARCH is the keyword search every setup runs. */
export const SEARCH = "export"

type Binding = Record<string, { value: string }>

/** answer turns SPARQL JSON results into sorted rows, so that two setups can be compared. */
export function answer(result: { results: { bindings: Binding[] } }): string[] {
  return result.results.bindings
    .map((row) => Object.keys(row).sort().map((key) => row[key].value).join(" | "))
    .sort()
}
