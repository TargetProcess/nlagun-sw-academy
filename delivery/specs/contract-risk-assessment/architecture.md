# Architecture: Contract Risk Assessment Tool

> **Status:** Draft
> **Traces to:** `delivery/specs/contract-risk-assessment/feature-spec.md`
> **Last updated:** 2026-07-31

---

## 1. Purpose

This document describes the MVP architecture for the Contract Risk Assessment Tool. It defines the system boundary, the major components, their responsibilities, the data flow between them, and the key decisions made to satisfy the functional and non-functional requirements in the feature specification.

The architecture is intentionally minimal. It supports a single-user, single-server deployment and defers every concern that is explicitly out of scope in the specification (authentication, real document parsing, external APIs, container orchestration).

---

## 2. System Context

The system is a web application served and stored entirely on one machine — either a developer laptop or a single cloud server. There are no external services, third-party APIs, or networked databases.

```
┌─────────────────────────────────────────────────────────────┐
│                        Single Server                        │
│                                                             │
│   ┌──────────────┐   HTTP/REST   ┌───────────────────────┐ │
│   │   Browser    │ ◄───────────► │   Node.js Backend     │ │
│   │ (React SPA)  │               │   (Express)           │ │
│   └──────────────┘               └──────────┬────────────┘ │
│                                             │               │
│                              ┌──────────────▼────────────┐  │
│                              │  SQLite Database          │  │
│                              │  (contracts, reports,     │  │
│                              │   findings, decisions)    │  │
│                              └───────────────────────────┘  │
│                                             │               │
│                              ┌──────────────▼────────────┐  │
│                              │  Local File Storage       │  │
│                              │  (uploaded PDF / DOCX)    │  │
│                              └───────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

**What is not present:** authentication layer, external AI/ML API, message queue, object storage, CDN, container orchestration.

---

## 3. Major Components

| Component | Technology | Role |
|---|---|---|
| Frontend SPA | React | Renders the contract queue, file upload, and risk report UI |
| API Server | Node.js / Express | Handles HTTP requests, orchestrates processing, writes to persistence |
| Risk Simulation Engine | Node.js module (in-process) | Applies predefined mock rules and produces a deterministic report |
| Database | SQLite | Stores contract metadata, reports, findings, and review decisions |
| File Store | Local application folder | Holds the raw uploaded files on disk |

---

## 4. Component Responsibilities and Boundaries

### 4.1 Frontend SPA

**Owns:** All UI rendering, user interaction, and in-browser validation.

**Responsibilities:**
- Enforce file format (`.pdf`, `.docx`) and size (≤ 10 MB) constraints **before** any upload request is sent (NFR-6, NFR-8, FR-1).
- Display the contract queue with file name, upload timestamp, and processing status (FR-2).
- Poll or receive live status updates and reflect status transitions (Pending → Processing → Complete) without a page reload, within 1 second of the state change (FR-3, NFR-2).
- Render queue filters by status and upload date range (FR-4).
- Render the risk report: overall risk level, summary, ranked findings, severity labels, section references, and HIGH-finding visual differentiation (FR-5 through FR-9).
- Allow the user to set and clear review statuses (Accepted, Overridden, Reviewed) per finding and to add, auto-save, and clear free-text comments (FR-10, FR-11).
- Communicate all user decisions to the backend for server-side persistence (FR-12, A-5).

**Does not own:** Business logic, risk rule evaluation, or persistence. The frontend treats the backend as the single source of truth.

---

### 4.2 API Server

**Owns:** HTTP request handling, processing orchestration, and delegation to persistence and simulation.

**Responsibilities:**
- Accept file upload requests after the frontend's client-side validation has passed.
- Write the uploaded file to the local file store and create a contract record in SQLite with status `Pending` (FR-2, A-4).
- Trigger the Risk Simulation Engine asynchronously for each newly uploaded contract (FR-3).
- Expose an endpoint that returns the current status of one or all contracts, used by the frontend for live queue updates (NFR-2).
- Persist the generated report (risk level, summary, findings) to SQLite on simulation completion (FR-6, FR-7, FR-8, A-7).
- Accept and persist review status changes and comments for individual findings (FR-10, FR-11, FR-12).
- Serve the React SPA as static assets in both local and cloud deployments (NFR-7).

**Does not own:** UI rendering, risk rule definitions, or file content parsing.

---

### 4.3 Risk Simulation Engine

**Owns:** Deterministic, simulated risk report generation.

**Responsibilities:**
- Apply the four fixed mock risk rules defined in A-2 (indemnification clause, unlimited liability, auto-renewal, jurisdiction clause) to produce a set of findings with severity labels and simulated section references.
- Determine the overall report risk level from finding severities using the rule in A-7: any HIGH → High; no HIGH but at least one MEDIUM → Medium; all LOW → Low.
- Introduce a deliberate delay of 2–5 seconds to simulate processing (NFR-1, FR-3).
- Return a structured report object to the API Server; it does not read the file content and does not call any external service (A-1).

**Does not own:** Persistence, HTTP concerns, or UI state.

---

### 4.4 SQLite Database

**Owns:** All server-side persistence.

**Stores:**
- **Contracts** — id, file name, file path, upload timestamp, processing status.
- **Reports** — id, contract id, overall risk level, summary text.
- **Findings** — id, report id, severity, explanation, simulated section reference, display order.
- **Review decisions** — id, finding id, review status (Accepted / Overridden / Reviewed / none), comment text.

**Boundary:** The database is accessed only by the API Server. No component writes directly to SQLite except the server. Data survives application restarts (A-5, NFR-5).

---

### 4.5 Local File Store

**Owns:** Raw file persistence for uploaded contracts.

**Responsibilities:**
- Hold uploaded `.pdf` and `.docx` files in a dedicated folder within the application directory (A-4).
- Serve as the write target on upload and the read source if a file needs to be retrieved.

**Does not own:** Database records or business logic. The file path written to disk is recorded in SQLite by the API Server.

---

## 5. Data Flow

### 5.1 Upload and Processing

```
User selects file
        │
        ▼
[Frontend] Validate format + size (client-side)
        │ invalid → show error, stop
        │ valid ↓
[Frontend] POST /contracts (multipart form)
        │
        ▼
[API Server] Write file to File Store
[API Server] INSERT contract record (status: Pending) → SQLite
[API Server] Respond 201 with contract id + metadata
        │
        ▼
[Frontend] Queue entry appears with status Pending
        │
        ▼
[API Server] Trigger Risk Simulation Engine (async, in-process)
[API Server] UPDATE contract status → Processing in SQLite
        │
[Frontend polls /contracts or receives push] → status: Processing shown
        │
        ▼  (2–5 second simulated delay in engine)
[Risk Engine] Produce report + findings
[API Server] INSERT report + findings → SQLite
[API Server] UPDATE contract status → Complete in SQLite
        │
[Frontend polls/push] → status: Complete shown
```

---

### 5.2 Report Viewing

```
User clicks contract (status: Complete)
        │
        ▼
[Frontend] GET /contracts/:id/report
        │
        ▼
[API Server] SELECT report + findings + review decisions from SQLite
        │
        ▼
[Frontend] Render risk level, summary, ranked findings,
           severity labels, section refs, review statuses, comments
```

---

### 5.3 Recording a Review Decision

```
User selects review status or types a comment on a finding
        │
        ▼
[Frontend] PATCH /findings/:id/decision
           { status: "Accepted" | "Overridden" | "Reviewed" | null,
             comment: "<text>" }
        │
        ▼
[API Server] UPSERT review decision in SQLite
[API Server] Respond 200
        │
        ▼
[Frontend] UI reflects the saved decision
```

---

## 6. Cross-Cutting Requirements

### 6.1 Live Status Updates (NFR-2)

The frontend must reflect queue status changes within 1 second of a backend state change, without a manual page reload (FR-3). Two approaches satisfy this:

- **Short-interval polling:** The frontend polls a status endpoint (e.g., every 500–1000 ms) while at least one contract is in a non-terminal state. Simple to implement; acceptable latency for an MVP.
- **Server-sent events (SSE):** The backend pushes status change events over a persistent HTTP connection. Lower overhead than polling, still one-directional.

Either approach meets the requirement. The choice is left to implementation but must be consistent with the 1-second threshold.

### 6.2 Comment Auto-Save (A-9)

Comments must persist on each input change event and also on blur. The frontend debounces rapid keystrokes before issuing a PATCH request to avoid flooding the server, while guaranteeing a save on blur regardless of debounce state.

### 6.3 Data Persistence Across Restarts (A-5, NFR-5)

All persistent data lives in SQLite and on the local file system. Browser-side storage (localStorage, IndexedDB) is not used as a persistence layer. This ensures data survives page refreshes, new browser sessions, and application restarts on the same machine.

### 6.4 Deployment Portability (NFR-7)

The backend serves the compiled React SPA as static files from the same Node.js process. This single-process, single-port design requires no environment-specific configuration changes between local and cloud deployments. The SQLite file and file store folder are resolved relative to the application working directory.

### 6.5 Client-Side Validation (NFR-6, NFR-8)

Format and size checks run entirely in the browser before any network request. This prevents unsupported files from reaching the server and gives the user immediate feedback. The server does not need to validate these constraints again for the MVP, but the upload handler may reject clearly malformed requests as a safety measure.

---

## 7. Key Architecture Decisions

| Decision | Rationale | Traces to |
|---|---|---|
| Single Node.js process serves both API and static frontend | Eliminates the need for a separate web server or reverse proxy; satisfies the single-server deployment constraint | NFR-7, A-6 |
| SQLite as the only database | Single file, zero configuration, no separate process; sufficient for a single-user, single-server MVP | A-3, A-5, A-6 |
| Risk simulation is an in-process module (not a separate service) | No inter-process communication or queueing required; simulation is trivial and CPU-negligible | A-1, A-2 |
| All persistence is server-side (SQLite + local FS) | The spec explicitly requires data to survive browser session changes; browser storage cannot satisfy this | A-5, FR-12, NFR-5 |
| Fixed mock risk rules at build time | Removes the need for an admin UI or rule management; four rules are sufficient for MVP demonstration | A-2 |
| Overall risk level derived deterministically from finding severities | Removes ambiguity and makes report output predictable without ML or scoring models | A-7 |
| Client-side file validation before upload | Provides immediate user feedback and avoids sending rejected files over the network | NFR-6, NFR-8 |
| No authentication layer | The spec explicitly excludes authentication and multi-user access | FR scope, A-3 |

---

## 8. Assumptions and Decisions for Human Review

The following items are carried forward from the feature specification or arise directly from architecture decisions. They are recorded here for visibility and sign-off before implementation begins.

| # | Item | Source |
|---|---|---|
| AR-1 | The Risk Simulation Engine ignores file content entirely. The same four mock findings are generated for every uploaded contract regardless of file contents. If a future iteration requires even partial content-based differentiation, the engine boundary must be revisited. | A-1, A-2 |
| AR-2 | Live status updates use either short-interval polling or SSE. The implementation team must choose one approach and confirm it meets the 1-second threshold before development starts. | NFR-2 |
| AR-3 | The application has no upload concurrency control. If multiple uploads are triggered in rapid succession, each triggers an independent simulation. For the single-user MVP this is acceptable; it would need revisiting under concurrent-user load. | A-3 |
| AR-4 | The local file store has no cleanup mechanism. Uploaded files accumulate on disk indefinitely. This is acceptable for demo purposes but must be acknowledged as a known operational gap. | A-4, A-6 |
| AR-5 | The simulated delay (2–5 seconds) is implemented in the Risk Simulation Engine using a timer. The exact mechanism (fixed delay vs. random within range) is left to implementation but must satisfy NFR-1. | NFR-1 |
| AR-6 | SQLite's WAL mode is recommended to prevent read/write contention during simultaneous status polling and report writes, but this is a configuration detail for implementation, not a structural constraint. | A-5 |
