# Design: Contract Risk Assessment Tool

> **Status:** Draft
> **Traces to:** `delivery/specs/contract-risk-assessment/feature-spec.md`
> **Architecture source:** `delivery/specs/contract-risk-assessment/architecture.md`
> **Last updated:** 2026-07-31

---

## 1. High-Level Design (HLD)

### 1.1 Overview

The Contract Risk Assessment Tool is a single-server web application. A browser-based React SPA communicates with a Node.js/Express backend over HTTP/REST. The backend owns all persistence (SQLite + local file system) and hosts an in-process Risk Simulation Engine. There are no external services, message queues, or networked databases.

This section describes the main user flow, the system flow it produces, how the five components interact, how data moves across them, and the spec requirements each step satisfies.

---

### 1.2 Main User Flow

The complete end-to-end journey a user takes from uploading a contract to reviewing its findings.

```
┌─────────────────────────────────────────────────────────────────────┐
│  USER ACTIONS                                                        │
│                                                                      │
│  1. Select a PDF or DOCX file (≤ 10 MB)                             │
│         │                                                            │
│         ▼                                                            │
│  2. File is validated in the browser — rejected files never upload  │
│         │                                                            │
│         ▼                                                            │
│  3. Contract appears in queue with status: Pending                   │
│         │                                                            │
│         ▼                                                            │
│  4. Status transitions to Processing (visible for 2–5 s)            │
│         │                                                            │
│         ▼                                                            │
│  5. Status transitions to Complete — report link becomes active      │
│         │                                                            │
│         ▼                                                            │
│  6. User opens the risk report                                       │
│         │                                                            │
│         ▼                                                            │
│  7. User reads risk level, summary, and ranked findings              │
│         │                                                            │
│         ▼                                                            │
│  8. User marks findings (Accepted / Overridden / Reviewed)          │
│         │   and adds free-text comments                              │
│         ▼                                                            │
│  9. User returns in a later session — queue, report, and decisions  │
│     are all still present                                            │
└─────────────────────────────────────────────────────────────────────┘
```

**Spec traceability:**

| Step | Requirement(s) |
|------|----------------|
| 1–2  | FR-1, NFR-6, NFR-8 |
| 3    | FR-2, NFR-3 |
| 4–5  | FR-3, NFR-1, NFR-2 |
| 4    | FR-4 (user may filter queue by status or date at any time) |
| 6    | FR-5, NFR-4 |
| 7    | FR-6, FR-7, FR-8, FR-9 |
| 8    | FR-10, FR-11 |
| 9    | FR-12, NFR-5 |

---

### 1.3 Main System Flow

The sequence of internal operations triggered by user actions, across all five components.

#### Phase 1 — Upload and Queue Entry

```
[User] selects file in browser
        │
        ▼
[Frontend SPA]
  • Validates format (.pdf / .docx) and size (≤ 10 MB) — client-side only
  • Rejects invalid files immediately; no request is sent          → FR-1, NFR-6, NFR-8
  • Sends POST /contracts (multipart) for valid files
        │
        ▼
[API Server]
  • Writes file to Local File Store (disk)                         → A-4
  • INSERTs contract record into SQLite (status: Pending)          → FR-2, A-5
  • Responds 201 with contract id, file name, timestamp
        │
        ▼
[Frontend SPA]
  • Adds queue entry — file name, upload timestamp, Pending        → FR-2, NFR-3
```

#### Phase 2 — Simulated Processing

```
[API Server]  (immediately after INSERT)
  • Triggers Risk Simulation Engine — async, in-process            → FR-3
  • UPDATEs contract status → Processing in SQLite
        │
[Frontend SPA]  (via polling or SSE)
  • Receives status: Processing — updates queue entry              → FR-3, NFR-2
        │
        ▼  (2–5 second simulated delay inside Risk Engine)          → NFR-1
[Risk Simulation Engine]
  • Applies 4 fixed mock rules:
      indemnification clause, unlimited liability,
      auto-renewal, jurisdiction clause                            → A-1, A-2
  • Produces findings with severity, explanation, section ref      → FR-8
  • Derives overall risk level (HIGH → High; else MEDIUM → Medium;
      all LOW → Low)                                               → A-7, FR-6
  • Returns structured report object to API Server
        │
        ▼
[API Server]
  • INSERTs report (risk level, summary) into SQLite               → FR-6, A-7
  • INSERTs findings (severity, explanation, section ref,
      display order) into SQLite                                   → FR-7, FR-8
  • UPDATEs contract status → Complete in SQLite
        │
[Frontend SPA]  (via polling or SSE)
  • Receives status: Complete — activates report link in queue     → FR-5, NFR-2
```

#### Phase 3 — Report Viewing

```
[User] clicks contract row (status: Complete)
        │
        ▼
[Frontend SPA]
  • Sends GET /contracts/:id/report                                → FR-5, NFR-4
        │
        ▼
[API Server]
  • SELECTs report + findings + review decisions from SQLite
        │
        ▼
[Frontend SPA]
  • Renders risk level and summary                                 → FR-6
  • Renders findings ranked by severity (HIGH first)              → FR-7
  • Renders severity label, explanation, section ref per finding  → FR-8
  • Applies visual differentiation to HIGH findings               → FR-9
  • Renders current review status and comment per finding         → FR-10, FR-11
```

#### Phase 4 — Finding Review

```
[User] selects review status or types a comment on a finding
        │
        ▼
[Frontend SPA]
  • For review status: sends PATCH immediately on selection        → FR-10
  • For comments: debounces on input; sends PATCH on blur
      regardless of debounce state                                 → FR-11, A-9
  • Sends PATCH /findings/:id/decision
      { status: "Accepted"|"Overridden"|"Reviewed"|null,
        comment: "<text>" }
        │
        ▼
[API Server]
  • UPSERTs review decision in SQLite                             → FR-12, A-5
  • Responds 200
        │
        ▼
[Frontend SPA]
  • Updates the finding display with the saved status / comment
```

---

### 1.4 Component Interactions

The diagram below shows which components communicate directly with which others, and through what mechanism.

```
┌─────────────────────────────────────────────────────────────────┐
│                        Single Server                            │
│                                                                 │
│  ┌──────────────────┐   HTTP/REST    ┌──────────────────────┐  │
│  │  Frontend SPA    │ ◄────────────► │  API Server          │  │
│  │  (React)         │                │  (Node.js / Express) │  │
│  └──────────────────┘                └──────────┬───────────┘  │
│                                                 │               │
│                                      ┌──────────▼───────────┐  │
│                                      │  Risk Simulation     │  │
│                                      │  Engine              │  │
│                                      │  (in-process module) │  │
│                                      └──────────┬───────────┘  │
│                                                 │               │
│                              ┌──────────────────▼───────────┐  │
│                              │  SQLite Database             │  │
│                              │  (contracts, reports,        │  │
│                              │   findings, decisions)       │  │
│                              └──────────────────────────────┘  │
│                                                 │               │
│                              ┌──────────────────▼───────────┐  │
│                              │  Local File Store            │  │
│                              │  (uploaded PDF / DOCX)       │  │
│                              └──────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

**Interaction rules:**

| From | To | Channel | Notes |
|------|----|---------|-------|
| Frontend SPA | API Server | HTTP/REST | All reads and writes; SPA treats backend as single source of truth |
| API Server | Risk Simulation Engine | In-process function call | Async trigger; no HTTP, no queue |
| Risk Simulation Engine | API Server | Return value | Structured report object returned after simulated delay |
| API Server | SQLite | SQL (read/write) | Only the API Server accesses SQLite directly |
| API Server | Local File Store | Filesystem read/write | File written on upload; path stored in SQLite |
| Frontend SPA | SQLite | — | No direct access |
| Frontend SPA | Local File Store | — | No direct access |

---

### 1.5 Data Movement Across Components

This section traces each data entity through the system — from creation to display to persistence.

#### Contract Record

| Step | Data | Held by |
|------|------|---------|
| File selected | File object (name, size, type) | Browser / Frontend SPA |
| After client validation | Same file object | Frontend SPA (pre-upload) |
| POST /contracts | Multipart file + metadata | In transit (HTTP) |
| On server receipt | File bytes → disk path | Local File Store |
| After INSERT | id, name, path, timestamp, status: Pending | SQLite |
| Queue status update | id, name, timestamp, status | Frontend SPA (received via polling/SSE) |
| Status change (Processing → Complete) | id, updated status | SQLite → Frontend SPA via polling/SSE |

#### Report and Findings

| Step | Data | Held by |
|------|------|---------|
| Engine output | Risk level, summary, array of findings (severity, explanation, section ref) | Risk Engine → API Server (in-memory) |
| After INSERT | report id + fields; finding rows with display order | SQLite |
| GET /contracts/:id/report | Report + all findings | API Server → Frontend SPA (HTTP response) |
| Report display | Risk level, summary, ranked findings, severity labels, section refs | Frontend SPA (rendered) |

#### Review Decisions

| Step | Data | Held by |
|------|------|---------|
| User action | finding id, status, comment text | Frontend SPA (pre-request) |
| PATCH /findings/:id/decision | status, comment | In transit (HTTP) |
| After UPSERT | decision row linked to finding id | SQLite |
| Next report load (GET) | Decisions included in report response | SQLite → Frontend SPA |
| Displayed | Review status label + comment text | Frontend SPA (rendered) |

---

### 1.6 Spec Traceability Summary

The table below maps every functional requirement and key non-functional requirement to the component(s) that satisfy it in this design.

| Req | Description (abbreviated) | Component(s) |
|-----|---------------------------|--------------|
| FR-1 | Upload PDF/DOCX | Frontend SPA (validation) + API Server (receipt) + Local File Store (storage) |
| FR-2 | Queue entry on upload with Pending status | API Server (INSERT) + Frontend SPA (display) |
| FR-3 | Status transitions Pending → Processing → Complete | API Server (UPDATE) + Risk Engine (delay) + Frontend SPA (polling/SSE) |
| FR-4 | Queue filtering by status and date range | Frontend SPA (UI filter applied to data from API Server) |
| FR-5 | Open report from Complete contract | Frontend SPA (link active when Complete) + API Server (GET endpoint) |
| FR-6 | Report shows risk level and summary | Risk Engine (derives level per A-7) + SQLite (stores) + Frontend SPA (renders) |
| FR-7 | Findings ranked by severity | Risk Engine (orders findings) + SQLite (stores display order) + Frontend SPA (renders ranked) |
| FR-8 | Findings show severity, explanation, section ref | Risk Engine (produces) + SQLite (stores) + Frontend SPA (renders) |
| FR-9 | HIGH findings visually differentiated | Frontend SPA (visual treatment based on severity field) |
| FR-10 | Per-finding review status (Accepted / Overridden / Reviewed) | Frontend SPA (UI) + API Server (UPSERT) + SQLite (stores) |
| FR-11 | Per-finding free-text comment, auto-save on change + blur | Frontend SPA (debounce + blur) + API Server (UPSERT) + SQLite (stores) |
| FR-12 | Persistence across refreshes and sessions | SQLite (server-side only — no browser storage, per A-5) |
| NFR-1 | Processing delay 2–5 s | Risk Engine (timer) |
| NFR-2 | Status update in UI within 1 s | Frontend SPA (polling ≤ 1 s interval, or SSE) + API Server (status endpoint) |
| NFR-3 | File appears in queue within 2 s of selection | Frontend SPA + API Server (fast INSERT + 201 response) |
| NFR-4 | Report loads within 2 s | API Server (single SELECT) + Frontend SPA (render on receipt) |
| NFR-5 | Data persists across browser/app restarts | SQLite + Local File Store (no browser-side storage) |
| NFR-6 | Unsupported formats rejected before upload | Frontend SPA (client-side format check) |
| NFR-7 | Runs identically local and cloud | API Server (serves SPA as static assets; single process/port) |
| NFR-8 | Files > 10 MB rejected before upload | Frontend SPA (client-side size check) |

---

## 2. Low-Level Design (LLD)

> All decisions in this section trace to `feature-spec.md` (FR-N, NFR-N, A-N) and/or `architecture.md` (AR-N) references noted inline.

---

### 2.1 Data Model Overview

The persistence layer is SQLite. Four logical entities cover every piece of data the system owns. No entity is accessible from the browser directly; all reads and writes go through the API Server (architecture.md §4.4).

#### Contracts

Represents a single uploaded file and its processing lifecycle.

| Field | Type | Notes |
|---|---|---|
| id | Unique identifier | Assigned by the server on receipt |
| file_name | Text | Original file name as supplied by the browser |
| file_path | Text | Relative path within the local file store; never exposed to the client |
| upload_timestamp | Timestamp | Set once on INSERT; never updated (FR-2) |
| status | Enum | See §2.2 — Status Model |

**Traceability:** FR-2, FR-3, FR-4, A-4, A-5 · architecture.md §4.4

---

#### Reports

One report per contract; created when the Risk Simulation Engine completes.

| Field | Type | Notes |
|---|---|---|
| id | Unique identifier | Assigned by the server |
| contract_id | Foreign reference | Links to the owning contract; one-to-one |
| risk_level | Enum | `Low`, `Medium`, or `High`; derived deterministically (A-7) |
| summary | Text | Short plain-language paragraph produced by the simulation engine |

**Traceability:** FR-6, A-7 · architecture.md §4.3, §4.4

---

#### Findings

Multiple findings per report; ordered by severity for display.

| Field | Type | Notes |
|---|---|---|
| id | Unique identifier | Assigned by the server |
| report_id | Foreign reference | Links to the owning report |
| severity | Enum | `HIGH`, `MEDIUM`, or `LOW` |
| explanation | Text | Short plain-language description of the risk |
| section_reference | Text | Simulated contract section label (e.g., "Section 4.2 — Indemnification") |
| display_order | Integer | Determined by the engine; lower index = higher severity; drives ranked list (FR-7) |

**Traceability:** FR-7, FR-8, FR-9, A-2 · architecture.md §4.3, §4.4

---

#### Review Decisions

One optional decision row per finding; created or updated when the user acts.

| Field | Type | Notes |
|---|---|---|
| id | Unique identifier | Assigned by the server |
| finding_id | Foreign reference | Links to the finding being reviewed; one-to-one |
| review_status | Enum / Nullable | `Accepted`, `Overridden`, `Reviewed`, or absent (unreviewed state) |
| comment | Text / Nullable | Free-text; empty string and absent are treated as no comment |
| last_updated | Timestamp | Set on every UPSERT |

**Write behaviour:** The API Server performs an UPSERT — insert on first save, update on subsequent saves. A `null` review_status means the finding is unreviewed; this is the toggle-off case (A-8).

**Traceability:** FR-10, FR-11, FR-12, A-8, A-9 · architecture.md §4.4, §5.3

---

### 2.2 Status Model

Contract processing progresses through three states in strict linear order. Transitions are one-directional; no rollback is defined for the MVP.

```
Pending ──► Processing ──► Complete
```

| Status | Set by | Condition |
|---|---|---|
| `Pending` | API Server | Immediately after the contract record is INSERTed (upload accepted) |
| `Processing` | API Server | Immediately after the Risk Simulation Engine is triggered (async, before the delay starts) |
| `Complete` | API Server | After the engine returns its result and the report + findings are persisted |

**UI consequences of status (frontend rules):**

| Status | Queue display | Report link | Filter label |
|---|---|---|---|
| `Pending` | Visible; status label shown | Absent or disabled | "Pending" |
| `Processing` | Visible; animated or labeled indicator | Absent or disabled | "Processing" |
| `Complete` | Visible; status label shown | Active | "Complete" |

**Why no Failed status:** The Risk Simulation Engine is deterministic and in-process; it cannot produce a runtime error from external input (A-1, A-2). A failed state is therefore not required for the MVP.

**Traceability:** FR-2, FR-3, FR-5, NFR-1, NFR-2 · architecture.md §4.2, §4.3, AR-5

---

### 2.3 Validation Rules

Validation is applied in two places. Client-side rules run in the browser before any network request is made. Server-side rules apply to every request that reaches the API Server.

#### Client-Side (Frontend SPA — before upload request is sent)

| Rule | Condition | Response |
|---|---|---|
| V-1 File format | File extension is not `.pdf` or `.docx` (case-insensitive) | Block upload; display format error inline; no request sent |
| V-2 File size | File size exceeds 10 MB | Block upload; display the exact message: "You have reach file limit, only files lower or equal to 10MB supported"; no request sent |
| V-3 No file selected | User triggers upload with no file chosen | Block upload; no request sent |

Extension checking is performed on the `name` property of the browser File object. MIME type is not the primary check because it can be spoofed; extension is authoritative for this MVP (NFR-6, NFR-8).

#### Server-Side (API Server — upload endpoint)

| Rule | Condition | Response |
|---|---|---|
| V-4 File extension re-check | Saved file extension is not `.pdf` or `.docx` | Reject with HTTP 400; do not write to disk |
| V-5 File size re-check | Received payload exceeds 10 MB | Reject with HTTP 413; do not write to disk |

Server-side re-checks act as a safety boundary in case the client check is bypassed (architecture.md §6.5). They are not the primary user-facing path.

**Status / report access rules (not upload-related):**

| Rule | Condition | Response |
|---|---|---|
| V-6 Report access gating | Client requests a report for a contract whose status is not `Complete` | API Server returns HTTP 404 or HTTP 409; no report data returned |

**Traceability:** FR-1, NFR-6, NFR-8, FR-5 · architecture.md §6.5

---

### 2.4 Error Handling Rules

Error handling is defined per boundary. The goal is to give the user an actionable message wherever possible and to leave the system in a consistent state.

#### Frontend — Upload Errors

| Scenario | Source | User-facing response |
|---|---|---|
| Invalid format (V-1) | Client-side check | Inline error near the upload control; upload button remains available |
| File too large (V-2) | Client-side check | Inline error with the exact mandated message; upload button remains available |
| Server returns 4xx on upload | Network response | Inline error; queue entry is not added |
| Server returns 5xx on upload | Network response | Inline error; queue entry is not added; user can retry |
| Network timeout on upload | No response received | Inline error; no partial queue entry |

#### Frontend — Report and Decision Errors

| Scenario | Source | User-facing response |
|---|---|---|
| GET report returns non-200 | Network response | Error state in the report view; queue entry remains visible |
| PATCH decision returns non-200 | Network response | Optimistic UI update is reversed; user sees previous state |
| Comment PATCH fails | Network response | Comment field reverts to last successfully saved value |

#### API Server — Error Responses

| Scenario | HTTP Status | Body |
|---|---|---|
| Upload: invalid format | 400 | Structured error indicating unsupported file type |
| Upload: file too large | 413 | Structured error indicating size limit |
| Report not found | 404 | Structured error |
| Report not yet ready (contract not Complete) | 409 | Structured error indicating processing not complete |
| Unexpected server error | 500 | Generic structured error; no internal detail exposed |

**Consistency rule:** When an upload fails after the file has been partially written to disk, the API Server must remove the partial file before responding with an error. No orphaned files should remain from failed uploads.

**Traceability:** FR-1, FR-5, FR-10, FR-11, NFR-6, NFR-8 · architecture.md §4.2, §6.5

---

### 2.5 Simulated Assessment Rules

The Risk Simulation Engine applies four fixed mock rules to every uploaded contract regardless of file content (A-1, A-2). The output is deterministic — every contract produces the same set of findings.

#### Fixed Mock Rules

| Rule ID | Finding label | Severity | Simulated section reference |
|---|---|---|---|
| R-1 | Indemnification clause | HIGH | Section 4.2 — Indemnification |
| R-2 | Unlimited liability | HIGH | Section 7.1 — Liability |
| R-3 | Auto-renewal | MEDIUM | Section 2.5 — Term and Renewal |
| R-4 | Jurisdiction clause | LOW | Section 9.3 — Governing Law |

Each rule produces exactly one finding. The four findings are always present in every report.

#### Explanation Text

Each finding carries a short plain-language explanation assigned at rule definition time. The text is fixed (not generated); it describes why the clause is a risk. The exact wording is a build-time constant in the Risk Simulation Engine.

#### Overall Risk Level Derivation (A-7)

The report risk level is derived from finding severities using the following priority rule applied in order:

1. If any finding has severity `HIGH` → report risk level is **High**
2. Else if any finding has severity `MEDIUM` → report risk level is **Medium**
3. Else → report risk level is **Low**

Because R-1 and R-2 are always HIGH, every report produced by this MVP engine will always have an overall risk level of **High**. This is intentional — the fixed rules demonstrate the HIGH visual differentiation path (FR-9) on every demo run.

#### Display Order

Findings are ordered HIGH → MEDIUM → LOW. Within a severity tier, findings are ordered by rule ID (R-1 before R-2, etc.). The `display_order` field on the Finding entity encodes this sequence (§2.1).

#### Simulated Delay

The engine introduces a delay of between 2 and 5 seconds before returning its result to the API Server. The delay is applied as a single timer before the findings are returned — it is not spread across individual rule evaluations. The exact value within the 2–5 second range may be fixed or randomised; either satisfies NFR-1 (architecture.md AR-5).

**Traceability:** FR-3, FR-6, FR-7, FR-8, FR-9, NFR-1, A-1, A-2, A-7 · architecture.md §4.3, AR-1, AR-5

---

### 2.6 Logging Rules

Logging is minimal. The application is a single-user MVP demo; no audit trail, no PII, and no external log sink are required.

#### What the API Server logs

| Event | Level | Content |
|---|---|---|
| Application start | INFO | Port number; path to SQLite file; path to file store directory |
| File upload received | INFO | Contract id; file name; file size (bytes); timestamp |
| Contract status change | INFO | Contract id; previous status; new status; timestamp |
| Report + findings persisted | INFO | Contract id; risk level; finding count |
| Review decision saved | INFO | Finding id; new review status (if set); whether a comment is present (boolean only — no comment text) |
| Upload validation failure (server-side) | WARN | Reason (format or size); file name |
| Unhandled server error | ERROR | Error message and stack trace |

#### What is never logged

- File content (bytes or text) from uploaded documents
- Comment text (to avoid inadvertent capture of contract-related information)
- Any user-identifying information (none exists in this single-user MVP)

#### Log format and destination

Logs are written to standard output (stdout/stderr). No log file rotation, no structured JSON log format, and no log aggregation service are required for the MVP. Standard output is sufficient for local development and is compatible with PaaS platforms that capture process output (NFR-7).

**Traceability:** A-3, A-5, NFR-7 · architecture.md §4.2, §6.4

---

### 2.7 Traceability Summary

The table below maps every LLD section to the feature-spec and architecture requirements it satisfies.

| LLD Section | Feature-spec refs | Architecture refs |
|---|---|---|
| 2.1 Data Model Overview | FR-2, FR-6, FR-7, FR-8, FR-10, FR-11, FR-12, A-4, A-5, A-7, A-8, A-9 | architecture.md §4.4, §5.3 |
| 2.2 Status Model | FR-2, FR-3, FR-5, NFR-1, NFR-2 | architecture.md §4.2, §4.3, AR-5 |
| 2.3 Validation Rules | FR-1, FR-5, NFR-6, NFR-8 | architecture.md §6.5 |
| 2.4 Error Handling Rules | FR-1, FR-5, FR-10, FR-11, NFR-6, NFR-8 | architecture.md §4.2, §6.5 |
| 2.5 Simulated Assessment Rules | FR-3, FR-6, FR-7, FR-8, FR-9, NFR-1, A-1, A-2, A-7 | architecture.md §4.3, AR-1, AR-5 |
| 2.6 Logging Rules | A-3, A-5, NFR-7 | architecture.md §4.2, §6.4 |

