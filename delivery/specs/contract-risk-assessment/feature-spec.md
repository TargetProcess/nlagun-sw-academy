# Feature Specification: Contract Risk Assessment Tool

> **Status:** Refined
> **Source epic:** `delivery/epics/contract-risk-assessment-epic.md`
> **Last updated:** 2026-07-31

---

## 1. Goal and Expected Outcome

Sales and legal desk users receive a structured, first-pass risk assessment for any customer contract they upload — without waiting for manual legal review. The tool accepts a PDF or DOCX file, simulates analysis against a predefined set of risk rules, and surfaces ranked findings with explanations. Users can record their review decisions (accept, override, reviewed) and add comments directly on each finding.

**Success looks like:** A user uploads a contract, sees it move through a visible processing state, opens a report, acts on at least one finding, and can return later to see both the report and their recorded decisions intact.

---

## 2. Target Users and Scenarios

**Persona:** Sales / Legal Desk User — a non-technical individual preparing a contract for deal progression.

| Scenario | Description |
|---|---|
| First upload | User uploads a new contract and waits for the risk report to appear |
| Report review | User opens the report, reads the summary, and works through ranked findings |
| Triage high risk | User filters or scans for HIGH severity findings to route for immediate attention |
| Record decisions | User marks findings as accepted, overridden, or reviewed and adds a comment for context |
| Return visit | User returns to the app in a later session and resumes reviewing a previously uploaded contract |
| Queue management | User filters the contract queue to locate a specific contract by status |

---

## 3. Scope

### In Scope

- Upload of PDF and DOCX files via a browser UI
- A contract queue listing all uploaded contracts with name, upload time, and processing status
- Filtering the queue by processing status (All, Pending, Processing, Complete) and by upload date range
- Simulated processing with a deliberate 2–5 second delay and a visible "Processing…" state
- A risk report containing: overall risk level, short summary, and a ranked list of findings
- Each finding includes severity, a short explanation, and a simulated contract section reference
- Visual differentiation of HIGH severity findings in the report
- Per-finding review actions: **Accepted**, **Overridden**, **Reviewed**
- Per-finding free-text comments
- Persistence of uploaded files, reports, review actions, and comments across page refreshes and browser sessions
- Local deployment and simple cloud deployment for demo purposes

### Out of Scope

- Real PDF/DOCX content parsing or extraction
- AI, ML, or external API calls for risk analysis
- Authentication, authorization, or multi-user access control
- Role-based permissions (RBAC)
- PII handling, data encryption, or regulatory compliance
- Editing or deleting uploaded contracts
- Exporting or sharing reports
- Audit trail or version history of review actions
- Email or notification workflows
- Sorting the contract queue

---

## 4. Functional Requirements

Each requirement is labeled **FR-N** and traced to an acceptance criterion in Section 6.

| ID | Requirement |
|---|---|
| FR-1 | The user can upload a single file in PDF or DOCX format |
| FR-2 | An uploaded file appears immediately in the contract queue with its file name, upload timestamp, and a **Pending** status |
| FR-3 | The queue transitions the contract's status from **Pending** to **Processing** and then to **Complete** without requiring a page reload; the Processing state is visible for 2–5 seconds |
| FR-4 | The contract queue can be filtered by processing status (All, Pending, Processing, Complete) and by upload date range |
| FR-5 | The user can open a risk report from any **Complete** contract in the queue |
| FR-6 | The risk report displays an overall risk level (e.g., Low / Medium / High) and a short plain-language summary |
| FR-7 | The report displays a ranked list of findings ordered from highest to lowest severity |
| FR-8 | Each finding displays its severity label, a short explanation, and a simulated contract section reference |
| FR-9 | HIGH severity findings are visually differentiated from lower-severity findings within the report |
| FR-10 | The user can mark each finding with one of three review statuses: **Accepted**, **Overridden**, or **Reviewed** |
| FR-11 | The user can add a free-text comment to any individual finding |
| FR-12 | Review actions and comments persist across page refreshes and browser sessions |

---

## 5. Non-Functional Requirements

| ID | Requirement | Measurable Threshold |
|---|---|---|
| NFR-1 | Processing simulation delay | Status shows **Processing** for a minimum of 2 seconds and no more than 5 seconds before transitioning to **Complete** |
| NFR-2 | Status polling / push | Queue status updates are reflected in the UI within 1 second of the state change, without a manual page reload |
| NFR-3 | Upload feedback | The file appears in the queue within 2 seconds of the user selecting it |
| NFR-4 | Report load time | The risk report opens within 2 seconds of the user clicking it from the queue |
| NFR-5 | Data persistence | Uploaded files, reports, review actions, and comments survive a full browser refresh and a new browser session on the same device |
| NFR-6 | File format enforcement | Files with extensions other than `.pdf` and `.docx` are rejected before upload begins; no unsupported file reaches the server |
| NFR-7 | Deployment | The application runs correctly in a local environment and in at least one simple cloud environment (e.g., a single-server PaaS or VM) without configuration changes between the two |
| NFR-8 | Upload file size | Files larger than 10 MB are rejected before upload begins; the user sees the message: "You have reach file limit, only files lower or equal to 10MB supported" |

---

## 6. Acceptance Criteria

### FR-1 — File Upload

**Given** the user is on the upload page  
**When** they select a `.pdf` or `.docx` file and confirm the upload  
**Then** the file is accepted and saved to local/application storage

---

**Given** the user selects a file with any extension other than `.pdf` or `.docx`
**When** they attempt to upload it
**Then** the upload is blocked and an error message is shown before any data is sent to the server

---

**Given** the user selects a `.pdf` or `.docx` file larger than 10 MB
**When** they attempt to upload it
**Then** the upload is blocked and the message "You have reach file limit, only files lower or equal to 10MB supported" is shown before any data is sent to the server

---

### FR-2 — Queue Entry on Upload

**Given** a file has been successfully uploaded  
**When** the upload completes  
**Then** the contract queue shows a new entry containing the exact file name, the upload timestamp (accurate to the minute), and a status of **Pending** — all without a page reload

---

### FR-3 — Simulated Processing and Status Transitions

**Given** a contract with **Pending** status exists in the queue  
**When** processing begins  
**Then** the status changes to **Processing** and remains in that state for between 2 and 5 seconds before transitioning to **Complete**, all without requiring a page reload

---

### FR-4 — Queue Filtering

**Given** the queue contains contracts in more than one status
**When** the user selects a status filter (e.g., "Complete")
**Then** only contracts matching that status are displayed; contracts in other statuses are hidden

---

**Given** the user selects the "All" filter option
**When** the filter is applied
**Then** all contracts are shown regardless of status

---

**Given** the queue contains contracts uploaded on different dates
**When** the user applies an upload date range filter
**Then** only contracts uploaded within the selected date range are displayed; contracts outside that range are hidden

---


### FR-5 — Opening a Report

**Given** a contract has **Complete** status in the queue  
**When** the user clicks to open its report  
**Then** the risk report for that contract is displayed within 2 seconds

---

**Given** a contract has **Pending** or **Processing** status  
**When** the user attempts to open a report  
**Then** the report is not accessible (the action is either absent or disabled)

---

### FR-6 — Report Summary

**Given** the user has opened a risk report  
**When** the report is displayed  
**Then** it shows a clearly labeled overall risk level (one of: Low, Medium, or High) and a short plain-language summary paragraph

---

### FR-7 — Ranked Findings List

**Given** the user is viewing a risk report  
**When** the findings list is rendered  
**Then** findings are ordered from highest severity to lowest; no lower-severity finding appears above a higher-severity one

---

### FR-8 — Finding Detail

**Given** the user is viewing the findings list  
**When** they inspect any individual finding  
**Then** that finding shows: a severity label, a short explanation of the risk, and a reference to a simulated contract section (e.g., "Section 4.2 — Indemnification")

---

### FR-9 — High-Risk Visual Differentiation

**Given** the findings list contains at least one HIGH severity finding  
**When** the user views the report  
**Then** HIGH severity findings are visually distinct from Medium and Low findings through at least one visual indicator (color, badge, or icon) that is consistent across all HIGH findings

---

### FR-10 — Review Actions

**Given** the user is viewing a finding
**When** they select **Accepted**, **Overridden**, or **Reviewed**
**Then** the finding displays the selected review status, and only one status is active at a time per finding

---

**Given** the user has set a review status on a finding
**When** they select the same status again (toggle off) or explicitly clear it
**Then** the finding returns to an unreviewed state with no status label shown

---

### FR-11 — Finding Comments

**Given** the user is viewing a finding
**When** they type text into the comment field (auto-saved on change) or blur the field (on-demand save)
**Then** the comment is immediately persisted and displayed on that finding

---

**Given** the user has saved a comment on a finding
**When** they clear the comment field and trigger a save
**Then** the comment is removed from that finding

---

### FR-12 — Persistence of Actions and Comments

**Given** the user has set a review action or added a comment on one or more findings  
**When** they refresh the page or close and reopen the browser and navigate back to the same report  
**Then** all previously recorded review actions and comments are still present and unchanged

---

**Given** a risk report was generated for a contract
**When** the user refreshes the page or reopens the browser and navigates to that contract's report
**Then** the risk level, summary, and all findings are present and unchanged

---

**Given** an uploaded contract was present in the queue before a page refresh
**When** the user returns to the app
**Then** the contract is still visible in the queue with its last known status

---

## 7. Assumptions and Open Questions

### Assumptions

| # | Assumption |
|---|---|
| A-1 | Document intelligence is fully simulated — the backend does not parse PDF or DOCX content; risk findings are generated from predefined mock rules |
| A-2 | The mock risk rules for the MVP are: **indemnification clause**, **unlimited liability**, **auto-renewal**, **jurisdiction clause**. The set is fixed at build time; no admin UI is required to manage them |
| A-3 | The application is single-user; no login, session isolation, or data separation between users is required |
| A-4 | File storage is local to the application server (no object storage or CDN) |
| A-5 | Persistence is server-side; uploaded files, reports, and user decisions survive an application restart without data loss. Browser-side storage (localStorage, IndexedDB) is not the persistence layer |
| A-6 | "Simple cloud environment" means a single-server deployment (e.g., a PaaS dyno or a small VM); no container orchestration or managed database is required |
| A-7 | The overall risk level in a report is derived deterministically from finding severities: any HIGH finding → report risk level is **High**; no HIGH findings but at least one MEDIUM → **Medium**; all LOW → **Low** |
| A-8 | Finding review status is clearable: the user can remove an Accepted / Overridden / Reviewed label and return the finding to an unreviewed state |
| A-9 | Comment save mechanic: comments auto-save on input change; the field also triggers an on-demand save on blur |

### Open Questions

No open questions remain. All decisions have been captured in Assumptions A-2 through A-9 and NFR-8.
