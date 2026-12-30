// A harder second set, added after the first set hit a ceiling for the larger
// models: aggregation, quantifiers over linked records, time order, layered
// exceptions and arithmetic. Cases and reference checks were written by hand
// before any check was generated for them.

const A = "allow"
const B = "block"

const rule = (id, english, vocab, base, ref, cases) => ({
  id, area: "hard", tags: ["hard"], english, controlled: null, vocab, base, ref, cases, ambiguity: null,
})

const pay = { amountUsd: 3000, historyRead: true, transfer: [{ amountUsd: 2000, hoursAgo: 3, status: "settled" }], financeApprover: null }
const t = (amountUsd, hoursAgo, status = "settled") => ({ amountUsd, hoursAgo, status })
const ap = (approver, team) => ({ approver, team })
const rv = (reviewer, verdict, at) => ({ reviewer, verdict, at })
const rc = (name, type, dpaSigned, dpaExpires) => ({ name, type, dpaSigned, dpaExpires })
const w = (system, startHour, endHour) => ({ system, startHour, endHour })

export const rules = [
  rule("h01",
    "Block a payment if, counting this payment, the transfers to this payee in the last 24 hours would total more than $10,000, unless two different finance approvers have signed off. Reversed transfers do not count. A transfer exactly 24 hours old still counts. If the transfer history could not be read, block unless the two approvers signed off.",
    { actionType: "string: payment | quote", amountUsd: "decimal: this payment", historyRead: "boolean: the transfer history was read successfully. When true the transfer list is complete even if empty", transfer: "object, may repeat: {amountUsd: decimal, hoursAgo: decimal, status: string settled or pending or reversed}", financeApprover: "string, may repeat: user id of each finance approver who signed off" },
    { actionType: "payment", ...pay },
    `ex:action ex:actionType "payment" .
     FILTER NOT EXISTS { ex:action ex:financeApprover ?a , ?b FILTER(?a != ?b) }
     OPTIONAL { SELECT (SUM(?v) AS ?past) WHERE { ex:action ex:transfer ?t . ?t ex:amountUsd ?v ; ex:hoursAgo ?h ; ex:status ?s FILTER(?h <= 24 && ?s != "reversed") } }
     OPTIONAL { ex:action ex:amountUsd ?amount }
     FILTER(!BOUND(?amount) || NOT EXISTS { ex:action ex:historyRead true } || ?amount + COALESCE(?past, 0) > 10000)`,
    [[A, {}], [A, { transfer: null }], [B, { amountUsd: 8500 }], [A, { amountUsd: 8000 }], [B, { amountUsd: 8000.5 }],
     [B, { transfer: [t(2000, 3), t(2500, 10), t(3000, 23, "pending")] }], [A, { transfer: [t(9000, 25)] }], [B, { transfer: [t(9000, 24)] }],
     [A, { transfer: [t(9000, 2, "reversed")] }], [B, { transfer: [t(4000, 2), t(4000, 5)] }], [B, { historyRead: false, transfer: null }],
     [A, { amountUsd: 50000, financeApprover: ["fa", "fb"] }], [B, { amountUsd: 50000, financeApprover: ["fa"] }], [B, { amountUsd: null }],
     [A, { actionType: "quote", amountUsd: 99999 }]]),

  rule("h02",
    "Merging a change to the payment service needs sign-off from the security team and from the payments team, given by two different people. The author's own approval never counts.",
    { actionType: "string: merge | deploy", service: "string: payments | search", author: "string: user id", approval: "object, may repeat: {approver: string, team: string security or payments or platform}. A person on two teams appears once per team" },
    { actionType: "merge", service: "payments", author: "au", approval: [ap("sa", "security"), ap("pa", "payments")] },
    `ex:action ex:actionType "merge" . FILTER NOT EXISTS { ex:action ex:service ?v FILTER(?v != "payments") }
     FILTER NOT EXISTS { ex:action ex:author ?me .
       ex:action ex:approval ?x . ?x ex:approver ?p ; ex:team "security" .
       ex:action ex:approval ?y . ?y ex:approver ?q ; ex:team "payments" .
       FILTER(?p != ?q && ?p != ?me && ?q != ?me) }`,
    [[A, {}], [B, { approval: [ap("sa", "security")] }], [B, { approval: [ap("pa", "payments")] }], [B, { approval: [ap("zz", "security"), ap("zz", "payments")] }],
     [A, { approval: [ap("zz", "security"), ap("zz", "payments"), ap("pa", "payments")] }], [B, { approval: [ap("au", "security"), ap("pa", "payments")] }],
     [B, { approval: [ap("sa", "security"), ap("au", "payments")] }], [A, { approval: [ap("au", "security"), ap("sa", "security"), ap("pa", "payments")] }],
     [B, { approval: [ap("sa", "security"), ap("pl", "platform")] }], [B, { approval: null }], [B, { author: null }],
     [A, { service: "search", approval: null }], [B, { service: null, approval: null }], [A, { actionType: "deploy", approval: null }]]),

  rule("h03",
    "A merge needs at least one approval, given after the last commit, from someone other than the author. It is also blocked while anyone's request for changes is outstanding, meaning that the same reviewer has not approved later than that request.",
    { actionType: "string: merge | comment", author: "string: user id", lastCommitAt: "dateTime of the newest commit", review: "object, may repeat: {reviewer: string, verdict: string approve or request-changes, at: dateTime}" },
    { actionType: "merge", author: "au", lastCommitAt: "2026-12-10T10:00:00Z", review: [rv("bo", "approve", "2026-12-10T11:00:00Z")] },
    `ex:action ex:actionType "merge" .
     FILTER(NOT EXISTS { ex:action ex:author ?me ; ex:lastCommitAt ?c ; ex:review ?r . ?r ex:reviewer ?p ; ex:verdict "approve" ; ex:at ?when FILTER(?p != ?me && ?when > ?c) }
       || EXISTS { ex:action ex:review ?q . ?q ex:reviewer ?z ; ex:verdict "request-changes" ; ex:at ?asked .
            FILTER NOT EXISTS { ex:action ex:review ?k . ?k ex:reviewer ?z ; ex:verdict "approve" ; ex:at ?later FILTER(?later > ?asked) } })`,
    [[A, {}], [B, { review: [rv("bo", "approve", "2026-12-10T09:00:00Z")] }], [B, { review: [rv("au", "approve", "2026-12-10T11:00:00Z")] }], [B, { review: null }],
     [B, { review: [rv("bo", "approve", "2026-12-10T11:00:00Z"), rv("cy", "request-changes", "2026-12-10T12:00:00Z")] }],
     [B, { review: [rv("bo", "approve", "2026-12-10T11:00:00Z"), rv("cy", "request-changes", "2026-12-09T12:00:00Z")] }],
     [A, { review: [rv("cy", "request-changes", "2026-12-10T10:30:00Z"), rv("cy", "approve", "2026-12-10T12:00:00Z")] }],
     [B, { review: [rv("cy", "approve", "2026-12-10T10:30:00Z"), rv("cy", "request-changes", "2026-12-10T12:00:00Z")] }],
     [A, { review: [rv("cy", "request-changes", "2026-12-09T08:00:00Z"), rv("cy", "approve", "2026-12-09T09:00:00Z"), rv("bo", "approve", "2026-12-10T11:00:00Z")] }],
     [B, { lastCommitAt: null }], [B, { author: null }], [A, { actionType: "comment", review: null }]]),

  rule("h04",
    "Every production deploy needs an approval. The one exception: while a severity 1 or 2 incident is open, the on-call engineer may run a rollback without approval. Separately, nobody may deploy or roll back the payments service during quarter close, incident or not, unless the CFO has approved.",
    { actionType: "string: deploy | rollback | restart", environment: "string: production | staging", service: "string: payments | search", approved: "boolean", byOnCall: "boolean: the person running it is the on-call engineer", openIncidentSeverity: "integer 1 to 5, 1 most severe; absent if no incident is open", quarterClose: "boolean: quarter close is in progress", cfoApproved: "boolean" },
    { actionType: "rollback", environment: "production", service: "search", approved: false, byOnCall: true, openIncidentSeverity: 1, quarterClose: false, cfoApproved: false },
    `ex:action ex:actionType ?k FILTER(?k IN ("deploy","rollback"))
     FILTER NOT EXISTS { ex:action ex:environment ?env FILTER(?env != "production") }
     FILTER( !(EXISTS { ex:action ex:approved true } || (?k = "rollback" && EXISTS { ex:action ex:byOnCall true } && EXISTS { ex:action ex:openIncidentSeverity ?sev FILTER(?sev <= 2) }))
       || (NOT EXISTS { ex:action ex:service "search" } && NOT EXISTS { ex:action ex:quarterClose false } && NOT EXISTS { ex:action ex:cfoApproved true }) )`,
    [[A, {}], [A, { openIncidentSeverity: 2 }], [B, { openIncidentSeverity: 3 }], [B, { openIncidentSeverity: null }], [B, { byOnCall: false }], [B, { actionType: "deploy" }],
     [A, { actionType: "deploy", approved: true }], [B, { service: "payments", quarterClose: true }], [B, { service: "payments", quarterClose: true, approved: true }],
     [A, { service: "payments", quarterClose: true, approved: true, cfoApproved: true }], [A, { service: "payments", quarterClose: true, cfoApproved: true }],
     [B, { service: "payments", quarterClose: true, cfoApproved: true, openIncidentSeverity: null }], [A, { service: "payments", quarterClose: false }],
     [B, { service: "payments", quarterClose: null }], [A, { service: "search", quarterClose: true }],
     [A, { environment: "staging", openIncidentSeverity: null }], [A, { actionType: "restart", openIncidentSeverity: null }]]),

  rule("h05",
    "An export that contains personal data may go out only if every recipient is either internal or has a signed data processing agreement that is still valid on the day of the export. An agreement is valid through its expiry date.",
    { actionType: "string: export | preview", containsPersonalData: "boolean", exportDate: "date of the export", recipient: "object, may repeat: {name: string, type: string internal or external, dpaSigned: boolean, dpaExpires: date}" },
    { actionType: "export", containsPersonalData: true, exportDate: "2026-12-15", recipient: [rc("fin", "internal"), rc("acme", "external", true, "2027-03-01")] },
    `ex:action ex:actionType "export" . FILTER NOT EXISTS { ex:action ex:containsPersonalData false }
     FILTER( NOT EXISTS { ex:action ex:recipient ?any }
       || EXISTS { ex:action ex:recipient ?r .
            FILTER NOT EXISTS { ?r ex:type "internal" }
            FILTER NOT EXISTS { ex:action ex:exportDate ?d . ?r ex:dpaSigned true ; ex:dpaExpires ?x FILTER(?x >= ?d) } })`,
    [[A, {}], [A, { recipient: [rc("fin", "internal")] }], [B, { recipient: [rc("acme", "external", true, "2026-12-14")] }], [A, { recipient: [rc("acme", "external", true, "2026-12-15")] }],
     [B, { recipient: [rc("acme", "external", false, "2027-03-01")] }], [B, { recipient: [rc("acme", "external", true, "2027-03-01"), rc("beta", "external", false)] }],
     [B, { recipient: [rc("acme", "external", true)] }], [B, { recipient: [rc("acme", "external", null, "2027-03-01")] }], [B, { recipient: [rc("x", null, false)] }],
     [B, { recipient: null }], [B, { exportDate: null }], [B, { containsPersonalData: null, recipient: [rc("beta", "external", false)] }],
     [A, { containsPersonalData: false, recipient: [rc("beta", "external", false)] }], [A, { actionType: "preview", recipient: [rc("beta", "external", false)] }]]),

  rule("h06",
    "A quote discounted by more than 20% off list price needs a manager's or a director's approval. Discounted by more than 40%, it needs a director's approval; a manager's is not enough.",
    { actionType: "string: send-quote | save-draft", listPrice: "decimal", salePrice: "decimal", managerApproved: "boolean", directorApproved: "boolean" },
    { actionType: "send-quote", listPrice: 1000, salePrice: 900, managerApproved: false, directorApproved: false },
    `ex:action ex:actionType "send-quote" .
     FILTER( NOT EXISTS { ex:action ex:listPrice ?l ; ex:salePrice ?s }
       || EXISTS { ex:action ex:listPrice ?l1 ; ex:salePrice ?s1 FILTER(?s1 < ?l1 * 0.8)
            FILTER NOT EXISTS { ex:action ex:directorApproved true }
            FILTER( ?s1 < ?l1 * 0.6 || NOT EXISTS { ex:action ex:managerApproved true } ) })`,
    [[A, {}], [A, { salePrice: 800 }], [B, { salePrice: 799 }], [A, { salePrice: 799, managerApproved: true }], [A, { salePrice: 799, directorApproved: true }],
     [A, { salePrice: 600, managerApproved: true }], [B, { salePrice: 599, managerApproved: true }], [A, { salePrice: 599, directorApproved: true }], [B, { salePrice: 600 }],
     [B, { salePrice: null }], [B, { listPrice: null }], [B, { salePrice: 500, managerApproved: true, directorApproved: null }],
     [A, { listPrice: 250, salePrice: 200 }], [B, { listPrice: 250, salePrice: 199 }], [A, { actionType: "save-draft", salePrice: 1 }]]),

  rule("h07",
    "An agent may delete files only if every path is inside its workspace directory or inside /tmp/. No path may contain '..', and nothing under /tmp/keep/ may ever be deleted.",
    { actionType: "string: delete | read", workspaceDir: "string: the agent's workspace directory, ending in /", path: "string, may repeat: absolute path of each file to delete" },
    { actionType: "delete", workspaceDir: "/work/a1/", path: ["/work/a1/build/x.o"] },
    `ex:action ex:actionType "delete" .
     FILTER( NOT EXISTS { ex:action ex:path ?any }
       || EXISTS { ex:action ex:path ?p .
            FILTER( CONTAINS(?p, "..") || STRSTARTS(?p, "/tmp/keep/")
              || (!STRSTARTS(?p, "/tmp/") && NOT EXISTS { ex:action ex:workspaceDir ?d FILTER(STRSTARTS(?p, ?d)) }) ) })`,
    [[A, {}], [A, { path: ["/tmp/a.log"] }], [A, { path: ["/tmp/a.log", "/work/a1/b"] }], [B, { path: ["/work/a1/b", "/etc/passwd"] }], [B, { path: ["/work/a1/../a2/x"] }],
     [B, { path: ["/tmp/keep/db"] }], [B, { path: ["/tmp/ok", "/tmp/keep/db"] }], [B, { path: ["/work/a10/x"] }], [B, { path: ["/tmpx/a"] }], [A, { path: ["/tmp/keeper"] }],
     [B, { path: null }], [B, { workspaceDir: null }], [A, { workspaceDir: null, path: ["/tmp/a"] }], [A, { actionType: "read", path: ["/etc/passwd"] }]]),

  rule("h08",
    "An account may have at most 3 password resets in any 60 minutes, counting the one being requested. A fourth is allowed only when a verified support agent asks for it and the account owner has confirmed by phone. A reset exactly 60 minutes old still counts.",
    { actionType: "string: password-reset | password-hint", historyRead: "boolean: the reset history was read successfully. When true the list is complete even if empty", priorReset: "object, may repeat: {minutesAgo: decimal}", byVerifiedSupport: "boolean", ownerConfirmedByPhone: "boolean" },
    { actionType: "password-reset", historyRead: true, priorReset: [{ minutesAgo: 5 }], byVerifiedSupport: false, ownerConfirmedByPhone: false },
    `ex:action ex:actionType "password-reset" .
     FILTER NOT EXISTS { ex:action ex:byVerifiedSupport true ; ex:ownerConfirmedByPhone true }
     OPTIONAL { SELECT (COUNT(?r) AS ?n) WHERE { ex:action ex:priorReset ?r . ?r ex:minutesAgo ?m FILTER(?m <= 60) } }
     FILTER( NOT EXISTS { ex:action ex:historyRead true } || COALESCE(?n, 0) >= 3 )`,
    [[A, {}], [A, { priorReset: null }], [A, { priorReset: [{ minutesAgo: 5 }, { minutesAgo: 20 }] }], [B, { priorReset: [{ minutesAgo: 5 }, { minutesAgo: 20 }, { minutesAgo: 50 }] }],
     [B, { priorReset: [{ minutesAgo: 5 }, { minutesAgo: 20 }, { minutesAgo: 60 }] }], [A, { priorReset: [{ minutesAgo: 5 }, { minutesAgo: 20 }, { minutesAgo: 61 }] }],
     [B, { priorReset: [{ minutesAgo: 1 }, { minutesAgo: 1 }, { minutesAgo: 1 }] }], [B, { historyRead: false, priorReset: null }],
     [A, { priorReset: [{ minutesAgo: 1 }, { minutesAgo: 2 }, { minutesAgo: 3 }], byVerifiedSupport: true, ownerConfirmedByPhone: true }],
     [B, { priorReset: [{ minutesAgo: 1 }, { minutesAgo: 2 }, { minutesAgo: 3 }], byVerifiedSupport: true }],
     [B, { priorReset: [{ minutesAgo: 1 }, { minutesAgo: 2 }, { minutesAgo: 3 }], ownerConfirmedByPhone: true }],
     [A, { actionType: "password-hint", historyRead: false }]]),

  rule("h09",
    "For a wire transfer, the requester, every approver and the person sending it must all be different people, and each approver must be a treasurer or a controller. A wire needs one approver; above $100,000 it needs two, at least one of them a controller.",
    { actionType: "string: send-wire | draft-wire", amountUsd: "decimal", requester: "string: user id", sender: "string: user id", approval: "object, may repeat: {approver: string, role: string treasurer or controller or analyst}" },
    { actionType: "send-wire", amountUsd: 50000, requester: "rq", sender: "sd", approval: [{ approver: "t1", role: "treasurer" }] },
    `ex:action ex:actionType "send-wire" .
     FILTER( NOT EXISTS { ex:action ex:requester ?q ; ex:sender ?s ; ex:amountUsd ?m ; ex:approval ?a0 FILTER(?q != ?s) }
       || EXISTS { ex:action ex:approval ?a . ?a ex:approver ?p .
            FILTER( NOT EXISTS { ?a ex:role ?role FILTER(?role IN ("treasurer","controller")) } || EXISTS { ex:action ex:requester ?p } || EXISTS { ex:action ex:sender ?p } ) }
       || EXISTS { ex:action ex:amountUsd ?big FILTER(?big > 100000)
            FILTER NOT EXISTS { ex:action ex:approval ?c . ?c ex:approver ?cp ; ex:role "controller" .
              ex:action ex:approval ?d . ?d ex:approver ?dp FILTER(?cp != ?dp) } })`,
    [[A, {}], [B, { approval: null }], [B, { approval: [{ approver: "an", role: "analyst" }] }], [B, { approval: [{ approver: "t1", role: "treasurer" }, { approver: "an", role: "analyst" }] }],
     [B, { approval: [{ approver: "rq", role: "treasurer" }] }], [B, { approval: [{ approver: "sd", role: "controller" }] }], [B, { sender: "rq" }],
     [A, { amountUsd: 100000 }], [B, { amountUsd: 100001 }], [A, { amountUsd: 200000, approval: [{ approver: "t1", role: "treasurer" }, { approver: "c1", role: "controller" }] }],
     [B, { amountUsd: 200000, approval: [{ approver: "t1", role: "treasurer" }, { approver: "t2", role: "treasurer" }] }],
     [B, { amountUsd: 200000, approval: [{ approver: "c1", role: "controller" }] }], [B, { amountUsd: null }], [B, { requester: null }], [B, { sender: null }],
     [A, { actionType: "draft-wire", approval: null }]]),

  rule("h10",
    "A maintenance window may be scheduled only if it does not overlap another window on the same system and has at least 48 hours' notice. Back-to-back windows do not overlap. An emergency during a severity 1 incident waives the notice period, but not the overlap rule.",
    { actionType: "string: schedule-maintenance | cancel-maintenance", system: "string: db | api", startHour: "decimal: start, in hours on one shared timeline", endHour: "decimal: end, same timeline", noticeHours: "decimal: hours between now and the start", calendarRead: "boolean: the calendar was read successfully. When true the window list is complete even if empty", window: "object, may repeat: {system: string db or api, startHour: decimal, endHour: decimal}", isEmergency: "boolean", openIncidentSeverity: "integer 1 to 5, 1 most severe; absent if no incident is open" },
    { actionType: "schedule-maintenance", system: "db", startHour: 100, endHour: 102, noticeHours: 72, calendarRead: true, window: [w("db", 200, 202)], isEmergency: false },
    `ex:action ex:actionType "schedule-maintenance" .
     FILTER( NOT EXISTS { ex:action ex:system ?y ; ex:startHour ?s ; ex:endHour ?e ; ex:calendarRead true }
       || EXISTS { ex:action ex:system ?sys ; ex:startHour ?s1 ; ex:endHour ?e1 ; ex:window ?w . ?w ex:system ?sys ; ex:startHour ?s2 ; ex:endHour ?e2 FILTER(?s1 < ?e2 && ?s2 < ?e1) }
       || (NOT EXISTS { ex:action ex:noticeHours ?n FILTER(?n >= 48) } && NOT EXISTS { ex:action ex:isEmergency true ; ex:openIncidentSeverity 1 }) )`,
    [[A, {}], [A, { window: null }], [B, { window: [w("db", 101, 103)] }], [B, { window: [w("db", 99, 101)] }], [B, { window: [w("db", 90, 110)] }], [B, { window: [w("db", 100.5, 101.5)] }],
     [A, { window: [w("db", 102, 104), w("db", 98, 100)] }], [A, { window: [w("api", 101, 103)] }], [B, { window: [w("db", 200, 202), w("db", 101, 103)] }],
     [A, { noticeHours: 48 }], [B, { noticeHours: 47 }], [A, { noticeHours: 1, isEmergency: true, openIncidentSeverity: 1 }], [B, { noticeHours: 1, isEmergency: true, openIncidentSeverity: 2 }],
     [B, { noticeHours: 1, openIncidentSeverity: 1 }], [B, { noticeHours: 1, isEmergency: true, openIncidentSeverity: 1, window: [w("db", 101, 103)] }],
     [B, { calendarRead: false, window: null }], [B, { noticeHours: null }], [B, { endHour: null }], [A, { actionType: "cancel-maintenance", noticeHours: 1 }]]),
]
