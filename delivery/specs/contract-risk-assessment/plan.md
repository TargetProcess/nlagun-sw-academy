# Implementation Plan: Contract Risk Assessment Tool

> **Status:** Draft
> **Traces to:** `feature-spec.md`, `architecture.md`, `design.md`
> **Last updated:** 2026-07-31

---

## 1. Summary

The Contract Risk Assessment Tool is a single-user, single-server web application. Users upload PDF or DOCX contracts through a browser UI and receive a simulated risk report with ranked findings. They can record review decisions and add comments on each finding. All data persists server-side across browser refreshes and restarts.

The system has five components: a React SPA, a Node.js/Express API server, an in-process Risk Simulation Engine, a SQLite database, and a local file store. No external services, APIs, or networked databases are involved. The architecture is intentionally minimal and supports both local and simple cloud deployment from a single process.

---

## 2. Technical Context

| Attribute | Value |
|---|---|
| Deployment model | Single server — local or PaaS/VM; no container orchestration |
| Frontend | React SPA, served as static assets by the API server |
| Backend | Node.js / Express |
| Persistence | SQLite (structured data) + local filesystem (uploaded files) |
| Inter-component comms | HTTP/REST between SPA and API server; in-process function call between API server and engine |
| External services | None |
| Authentication | None (explicitly out of scope, A-3) |
| Document parsing | None (risk findings are fully simulated, A-1) |

The backend serves the compiled React SPA as static files from the same Node.js process. SQLite and the file store folder are resolved relative to the application working directory, ensuring no environment-specific configuration is needed between local and cloud (NFR-7, architecture.md §6.4).

---

## 3. Components and Boundaries

### 3.1 Frontend SPA

**Boundary:** All UI rendering, user interaction, and in-browser validation. The SPA has no direct access to SQLite or the file store; the backend is the single source of truth.

**Owns:**
- File format (`.pdf`, `.docx`) and size (≤ 10 MB) enforcement **before** any upload request is issued (NFR-6, NFR-8)
- Contract queue display: file name, upload timestamp, processing status
- Live queue status updates (Pending → Processing → Complete) without page reload, within 1 second of state change (NFR-2)
- Queue filtering by status and upload date range (FR-4)
- Risk report rendering: risk level, summary, ranked findings, severity labels, section references, HIGH-finding visual differentiation (FR-5 through FR-9)
- Per-finding review status UI (Accepted / Overridden / Reviewed / clear) with immediate PATCH on selection (FR-10)
- Per-finding free-text comment with debounced auto-save on input and guaranteed save on blur (FR-11, A-9)
- Optimistic UI updates for review decisions; revert on PATCH failure (design.md §2.4)

**Does not own:** Business logic, risk rule evaluation, persistence.

---

### 3.2 API Server

**Boundary:** HTTP request handling, processing orchestration, and delegation to persistence and simulation. The only component that reads or writes SQLite and the file store.

**Owns:**
- Upload endpoint: receive multipart form data, write file to file store, insert contract record with status `Pending`, respond 201 (FR-2, A-4, A-5)
- Async trigger of the Risk Simulation Engine immediately after insert; update status to `Processing` before the engine delay begins (FR-3)
- Status endpoint: expose current contract status for polling or SSE-based live updates (NFR-2)
- Report endpoint: read report + findings + review decisions from SQLite and return them in a single response (FR-5, NFR-4)
- Decision endpoint: UPSERT review status and comment for a given finding (FR-10, FR-11, FR-12)
- Server-side validation re-checks: reject wrong extension (HTTP 400) or oversized file (HTTP 413) as a safety boundary (design.md §2.3, architecture.md §6.5)
- Partial-file cleanup on failed uploads: no orphaned files on disk (design.md §2.4)
- Report access gating: return HTTP 409 when a report is requested for a non-Complete contract (design.md §2.3 V-6)
- Structured error responses for all 4xx/5xx scenarios (design.md §2.4)
- Structured server logging to stdout (design.md §2.6)
- Serve compiled React SPA as static assets (NFR-7)

**Does not own:** UI rendering, risk rule definitions, file content parsing.

---

### 3.3 Risk Simulation Engine

**Boundary:** Deterministic, in-process report generation. Invoked by the API server as a function call; returns a structured report object. Does not read file content and does not call any external service.

**Owns:**
- Apply four fixed mock rules (R-1 through R-4) to produce findings with severity, explanation text, and simulated section reference (A-1, A-2, design.md §2.5)
- Derive overall report risk level: any HIGH → High; else any MEDIUM → Medium; else Low (A-7)
- Assign `display_order` to findings: HIGH first, then MEDIUM, then LOW; within a tier by rule ID (FR-7)
- Introduce a 2–5 second delay before returning results (NFR-1, AR-5)

**Does not own:** Persistence, HTTP concerns, UI state.

---

### 3.4 SQLite Database

**Boundary:** All server-side structured persistence. Accessed only by the API server. Data survives application restarts (A-5, NFR-5).

**Stores:** Contracts, Reports, Findings, Review Decisions (see Section 5 — Data Model Summary).

---

### 3.5 Local File Store

**Boundary:** Raw file persistence for uploaded contracts. A dedicated folder within the application directory (A-4). The file path on disk is recorded in SQLite by the API server; the file store has no business logic.

---

## 4. Interfaces and Integrations

All communication between the SPA and the backend is HTTP/REST. There are no external integrations.

| Interaction | Direction | Mechanism | Notes |
|---|---|---|---|
| Upload contract | SPA → API | `POST /contracts` (multipart) | Client validation runs first; server validates as safety net |
| Live status updates | API → SPA | Polling (`GET /contracts` or equivalent status endpoint) **or** SSE | Must reflect state change within 1 second (NFR-2); mechanism choice deferred to implementation (AR-2) |
| Fetch report | SPA → API | `GET /contracts/:id/report` | Returns report + findings + existing review decisions in one response |
| Save review decision | SPA → API | `PATCH /findings/:id/decision` | Payload: `{ status, comment }`; UPSERT semantics; `null` status clears the review state (A-8) |
| Serve SPA assets | API → Browser | Static file serving from same Node.js process | No separate web server required (NFR-7) |
| Engine invocation | API Server → Engine | In-process async function call | No HTTP, no message queue (architecture.md §4.3) |

**Live status update mechanism (AR-2):** The implementation team must choose between short-interval polling and SSE before development begins. Either approach must meet the 1-second threshold (NFR-2). The choice must be consistent throughout the frontend and backend.

---

## 5. Data Model Summary

Four entities in SQLite. All are owned and accessed exclusively by the API server.

### Contracts

| Field | Type | Notes |
|---|---|---|
| id | Unique identifier | Server-assigned on receipt |
| file_name | Text | Original browser-supplied name |
| file_path | Text | Relative path on disk; not exposed to the client |
| upload_timestamp | Timestamp | Set once on INSERT; never changed |
| status | Enum | `Pending` → `Processing` → `Complete`; one-directional (design.md §2.2) |

### Reports

| Field | Type | Notes |
|---|---|---|
| id | Unique identifier | |
| contract_id | Foreign reference | One report per contract |
| risk_level | Enum | `Low`, `Medium`, or `High`; derived deterministically from findings (A-7) |
| summary | Text | Fixed plain-language text produced by the engine |

### Findings

| Field | Type | Notes |
|---|---|---|
| id | Unique identifier | |
| report_id | Foreign reference | Multiple findings per report |
| severity | Enum | `HIGH`, `MEDIUM`, or `LOW` |
| explanation | Text | Fixed plain-language risk description |
| section_reference | Text | Simulated section label (e.g., "Section 4.2 — Indemnification") |
| display_order | Integer | Assigned by the engine; lower = higher severity; drives ranked list (FR-7) |

### Review Decisions

| Field | Type | Notes |
|---|---|---|
| id | Unique identifier | |
| finding_id | Foreign reference | One optional decision row per finding |
| review_status | Enum / Nullable | `Accepted`, `Overridden`, `Reviewed`, or absent (unreviewed) |
| comment | Text / Nullable | Empty string and absent are equivalent to no comment |
| last_updated | Timestamp | Set on every UPSERT |

**Write behaviour:** UPSERT — insert on first save, update on subsequent saves. Setting `review_status` to `null` returns the finding to the unreviewed state (A-8).

---

## 6. Key Decisions and Rationale

| Decision | Rationale | Traces to |
|---|---|---|
| Single Node.js process serves both API and static SPA | Eliminates a separate web server or reverse proxy; satisfies single-server constraint with no environment-specific config | NFR-7, A-6 |
| SQLite as the only database | Zero-configuration, single-file, no separate process; sufficient for single-user MVP | A-3, A-5, A-6 |
| Risk simulation is an in-process module | No IPC, no message queue, no separate service; simulation is trivial and CPU-negligible | A-1, A-2 |
| All persistence is server-side (SQLite + local FS); no browser storage | The spec requires data to survive browser session changes, which browser storage cannot guarantee | A-5, FR-12, NFR-5 |
| Fixed mock risk rules at build time; no admin UI | Four rules are sufficient for MVP demonstration; removes rule management complexity | A-2 |
| Overall risk level derived deterministically from finding severities | Removes ambiguity; predictable output without ML or scoring | A-7 |
| Client-side file validation runs before any upload request | Immediate user feedback; prevents rejected files from traveling over the network | NFR-6, NFR-8 |
| Server also re-checks format and size | Safety boundary in case client validation is bypassed; not the primary user-facing path | architecture.md §6.5 |
| No authentication layer | Explicitly excluded from scope; single-user MVP | A-3, feature-spec.md §3 |
| Report access gated on `Complete` status | Prevents the frontend from requesting a report before the engine has finished; returns HTTP 409 for in-progress contracts | FR-5, design.md §2.3 V-6 |
| Partial-file cleanup on failed uploads | Keeps the file store consistent; no orphaned files after error paths | design.md §2.4 |
| Comment save: debounce on input + guaranteed save on blur | Balances server request volume against the requirement to never lose a typed comment | A-9, FR-11 |
| Every contract always produces the same four findings | Determinism ensures the HIGH visual differentiation path (FR-9) is exercised on every demo run; content-based differentiation is explicitly out of scope | A-1, A-2, AR-1 |

---

## 7. Risks and Assumptions

### Risks

| ID | Risk | Mitigation / Note |
|---|---|---|
| RK-1 | Live status update mechanism (polling vs. SSE) is unresolved at plan time | Must be selected before implementation begins; both approaches satisfy NFR-2 if the interval/latency constraint is met (AR-2) |
| RK-2 | No upload concurrency control; rapid successive uploads each trigger an independent simulation | Acceptable for the single-user MVP; would require revisiting under concurrent-user load (AR-3) |
| RK-3 | Local file store has no cleanup mechanism; uploaded files accumulate indefinitely | Acknowledged operational gap for demo purposes; no mitigation required at MVP (AR-4) |
| RK-4 | SQLite WAL mode is not mandated but is recommended | Without WAL, simultaneous polling reads and report writes could produce contention; recommended as a configuration detail before go-live (AR-6) |
| RK-5 | Simulated delay is a single timer of 2–5 seconds; fixed or randomised value is left to implementation | Either satisfies NFR-1; implementation must confirm the chosen value before coding the engine (AR-5) |

### Assumptions

| ID | Assumption | Source |
|---|---|---|
| A-1 | Document intelligence is fully simulated; the backend never reads file content | feature-spec.md A-1 |
| A-2 | The four fixed mock rules (indemnification clause, unlimited liability, auto-renewal, jurisdiction clause) are the complete set; no admin UI or runtime rule management is needed | feature-spec.md A-2 |
| A-3 | The application is single-user; no session isolation or data separation between users | feature-spec.md A-3 |
| A-4 | File storage is local to the application server; no object storage or CDN | feature-spec.md A-4 |
| A-5 | Persistence is server-side; data survives application restarts without data loss; browser-side storage is not the persistence layer | feature-spec.md A-5 |
| A-6 | "Simple cloud environment" means a single-server PaaS dyno or small VM; no container orchestration | feature-spec.md A-6 |
| A-7 | Overall risk level is derived deterministically: any HIGH finding → High; no HIGH but any MEDIUM → Medium; all LOW → Low. Because R-1 and R-2 are always HIGH, every MVP report will always be rated High | feature-spec.md A-7, design.md §2.5 |
| A-8 | Review status is clearable; selecting the same status again or explicitly clearing it returns the finding to unreviewed state | feature-spec.md A-8 |
| A-9 | Comments auto-save on input change (debounced) and on blur (unconditional) | feature-spec.md A-9 |
