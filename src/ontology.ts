/**
 * RDF vocabulary for the FrontierMemory claim graph.
 *
 * The subset of the shared Wazoo vocabulary (https://schema.wazoo.dev/) that
 * this pipeline emits, with schema.org and PROV for trajectory provenance:
 * which trajectory a claim was derived from, at which turn, and with which
 * PASS/FAIL outcome. Provenance is the thing SPARQL gives us that plain note
 * stores do not.
 */

import type { ClaimType } from "./extraction"

export const RDF = Object.freeze({
  _iri: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  type: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
  Statement: "http://www.w3.org/1999/02/22-rdf-syntax-ns#Statement",
} as const)

export const RDFS = Object.freeze({
  _iri: "http://www.w3.org/2000/01/rdf-schema#",
  label: "http://www.w3.org/2000/01/rdf-schema#label",
  comment: "http://www.w3.org/2000/01/rdf-schema#comment",
} as const)

export const XSD = Object.freeze({
  _iri: "http://www.w3.org/2001/XMLSchema#",
  string: "http://www.w3.org/2001/XMLSchema#string",
  integer: "http://www.w3.org/2001/XMLSchema#integer",
} as const)

export const SCHEMA = Object.freeze({
  _iri: "https://schema.org/",
  Conversation: "https://schema.org/Conversation",
  Message: "https://schema.org/Message",
  text: "https://schema.org/text",
  dateCreated: "https://schema.org/dateCreated",
  position: "https://schema.org/position",
  author: "https://schema.org/author",
  creator: "https://schema.org/creator",
  hasPart: "https://schema.org/hasPart",
  name: "https://schema.org/name",
  Claim: "https://schema.org/Claim",
  about: "https://schema.org/about",
  temporalCoverage: "https://schema.org/temporalCoverage",
  spatialCoverage: "https://schema.org/spatialCoverage",
  identifier: "https://schema.org/identifier",
  actionStatus: "https://schema.org/actionStatus",
  CompletedActionStatus: "https://schema.org/CompletedActionStatus",
  FailedActionStatus: "https://schema.org/FailedActionStatus",
} as const)

export const PROV = Object.freeze({
  _iri: "http://www.w3.org/ns/prov#",
  Entity: "http://www.w3.org/ns/prov#Entity",
  Activity: "http://www.w3.org/ns/prov#Activity",
  wasGeneratedBy: "http://www.w3.org/ns/prov#wasGeneratedBy",
  wasDerivedFrom: "http://www.w3.org/ns/prov#wasDerivedFrom",
  atTime: "http://www.w3.org/ns/prov#atTime",
} as const)

/** The older form of the schema.org namespace. We read it but never write it. */
export const SCHEMA_HTTP_IRI = "http://schema.org/"

/** Terms of the shared Wazoo vocabulary, defined at https://schema.wazoo.dev/. */
export const WAZOO = Object.freeze({
  _iri: "https://schema.wazoo.dev/",
  Memory: "https://schema.wazoo.dev/Memory",
  EventMemory: "https://schema.wazoo.dev/EventMemory",
  PreferenceMemory: "https://schema.wazoo.dev/PreferenceMemory",
  RelationshipMemory: "https://schema.wazoo.dev/RelationshipMemory",
  PlanMemory: "https://schema.wazoo.dev/PlanMemory",
  predicate: "https://schema.wazoo.dev/predicate",
  object: "https://schema.wazoo.dev/object",
  extractor: "https://schema.wazoo.dev/extractor",
  Run: "https://schema.wazoo.dev/Run",
} as const)

export const TURTLE_PREFIXES = [
  `@prefix rdf: <${RDF._iri}> .`,
  `@prefix rdfs: <${RDFS._iri}> .`,
  `@prefix xsd: <${XSD._iri}> .`,
  `@prefix schema: <${SCHEMA._iri}> .`,
  `@prefix prov: <${PROV._iri}> .`,
  `@prefix wazoo: <${WAZOO._iri}> .`,
  `@prefix urn: <urn:> .`,
].join("\n")

/** sparqlPrefixes returns the prefixes, with schema: for one form of schema.org. */
export function sparqlPrefixes(schemaIri: string): string {
  return [
    `PREFIX rdf: <${RDF._iri}>`,
    `PREFIX rdfs: <${RDFS._iri}>`,
    `PREFIX xsd: <${XSD._iri}>`,
    `PREFIX schema: <${schemaIri}>`,
    `PREFIX prov: <${PROV._iri}>`,
    `PREFIX wazoo: <${WAZOO._iri}>`,
  ].join("\n")
}

export const CLAIM_TYPE_BY_NAME: Record<ClaimType, string> = {
  fact: SCHEMA.Claim,
  event: WAZOO.EventMemory,
  preference: WAZOO.PreferenceMemory,
  relationship: WAZOO.RelationshipMemory,
  plan: WAZOO.PlanMemory,
}

/** claimTypeOf returns the claim type that a class stands for, or "fact" if none. */
export function claimTypeOf(iri: string | undefined): ClaimType {
  const names = Object.keys(CLAIM_TYPE_BY_NAME) as ClaimType[]
  const term = iri?.replace(SCHEMA_HTTP_IRI, SCHEMA._iri)
  return names.find((name) => CLAIM_TYPE_BY_NAME[name] === term) ?? "fact"
}

/** The status of a run with this outcome. An unknown outcome has no status. */
export function outcomeTerm(outcome: Outcome): string | undefined {
  if (outcome === "PASS") return SCHEMA.CompletedActionStatus
  if (outcome === "FAIL") return SCHEMA.FailedActionStatus
  return undefined
}

/** outcomeOf returns the outcome that a status stands for. No status means unknown. */
export function outcomeOf(iri: string | undefined): Outcome {
  const status = iri?.replace(SCHEMA_HTTP_IRI, SCHEMA._iri)
  if (status === SCHEMA.CompletedActionStatus) return "PASS"
  if (status === SCHEMA.FailedActionStatus) return "FAIL"
  return "unknown"
}

export type Outcome = "PASS" | "FAIL" | "unknown"
