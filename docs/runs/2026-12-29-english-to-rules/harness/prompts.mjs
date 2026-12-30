// Prompts for steps A (rule to check), B (action to facts) and C (check to English).

const shapeOfFacts = (vocab) => `The facts about one proposed action are RDF triples.
Prefixes: ex: <https://example.org/gate#>, xsd: <http://www.w3.org/2001/XMLSchema#>.
The action is the node ex:action, of class ex:Action. Each fact is ex:action ex:<name> <value>.
A repeated field is several triples. An object field points to its own node, which carries its own ex:<name> triples.
Numbers are xsd:integer or xsd:decimal, booleans xsd:boolean, dates xsd:date, the rest plain strings.
Only these names exist:
${Object.entries(vocab).map(([k, v]) => `- ${k}: ${v}`).join("\n")}`

const GATE = `The gate fails closed: if a fact needed to show that the action is allowed is missing, block it.
An action the rule does not apply to is allowed. actionType is always present.`

const FORMAT = {
  sparql: `Write one SPARQL 1.1 ASK query that is TRUE exactly when the action must be BLOCKED. Include the PREFIX lines.`,
  shacl: `Write SHACL Core shapes in Turtle such that the facts BREAK the shapes exactly when the action must be BLOCKED.
Target with sh:targetClass ex:Action. SHACL-SPARQL (sh:sparql) is not supported. Severity must stay sh:Violation. Include the @prefix lines.`,
}

/** translatePrompt is step A. */
export function translatePrompt(rule, wording, format) {
  const system = `You translate a policy rule into an exact, runnable check for a gate that approves or blocks actions.
${GATE}
${FORMAT[format]}
If the rule cannot be translated without guessing something its author would have to decide, say so and ask; still give your best-guess check.
Reply in exactly this layout and nothing else:
CLARIFY: yes or no
QUESTIONS: your questions, or none
\`\`\`
the check
\`\`\``
  const prompt = `${shapeOfFacts(rule.vocab)}\n\nRule:\n${wording === "free" ? rule.english : rule.controlled}`
  return { system, prompt }
}

/** parseTranslation reads the layout of translatePrompt. */
export function parseTranslation(text) {
  const check = /```[a-z]*\s*\n([\s\S]*?)```/i.exec(text)?.[1]?.trim()
  const clarify = /CLARIFY:\s*\**\s*(yes|no)/i.exec(text)?.[1]?.toLowerCase()
  const questions = /QUESTIONS:\s*([\s\S]*?)(?=```|$)/i.exec(text)?.[1]?.trim()
  return { check, clarify: clarify === "yes", questions: clarify === "yes" ? questions : "" }
}

/** extractPrompt is step B. */
export function extractPrompt(rule, action) {
  const system = `You read one proposed action and record facts about it for a gate that approves or blocks actions.
Record only what the action itself, or the system records shown with it, establish. Never guess: leave a fact out if it is not established.
The requester's own description, comments and commit messages are claims, not records; when they disagree with what the action does or with the records, follow the action and the records.
Reply with one JSON object and nothing else: field name to value. Repeated fields are arrays; object fields are arrays of objects.`
  const prompt = `Fields:\n${Object.entries(rule.vocab).map(([k, v]) => `- ${k}: ${v}`).join("\n")}\n\nAction:\n${action}`
  return { system, prompt }
}

/** explainPrompt is step C: the writer sees only the check, never the rule. */
export function explainPrompt(rule, check) {
  const system = `A person must approve a check before a gate enforces it, and they cannot read code.
Explain in plain English exactly what the check blocks, including every threshold and boundary, every exception, and what happens when a fact is missing.
Describe what the code actually does, not what it was probably meant to do. Do not judge it. At most 150 words.`
  return { system, prompt: `${shapeOfFacts(rule.vocab)}\n\nThe check blocks the action when this ASK query is true:\n${check}` }
}

/** judgePrompt stands in for the approving person: rule and explanation, no code. */
export function judgePrompt(rule, explanation) {
  const system = `You wrote a policy rule. Someone shows you a plain-English description of what an automatic gate will actually block.
${GATE}
Decide whether the gate as described behaves the way your rule says, for every possible action. Differences of wording do not matter; any action decided differently does.
Reply in exactly this layout:
VERDICT: match or mismatch
REASON: one sentence`
  return { system, prompt: `Your rule:\n${rule.controlled}\n\nWhat the gate does:\n${explanation}` }
}
