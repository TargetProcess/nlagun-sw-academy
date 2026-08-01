# Build Tasks: Upload Contract → Save Locally → Create SQLite Queue Record → Return Processing Status

> **Status:** Draft
> **Slice:** Upload and Queue Entry (Phase 1)
> **Traces to:** `plan.md`, `design.md`, `architecture.md`, `feature-spec.md`
> **Last updated:** 2026-07-31

---

## Scope

This task file covers exactly one backend slice: the API Server handling a valid `POST /contracts` multipart upload request — writing the file to the local file store, inserting a contract record into SQLite with status `Pending`, and returning a `201` response with the contract metadata.

**Not covered in this file:** report generation, risk simulation, finding review, status polling/SSE, report endpoint, decision endpoint, authentication, frontend UI, or deployment.

---

## Dependency Order

```
TASK-01 → TASK-02 → TASK-03 → TASK-04 → TASK-05 → TASK-06
```

---

## Tasks

---

### TASK-01 — Initialise the Express application entry point

**Source reference:**
- `plan.md §3.2` — API Server owns all HTTP request handling and serves as the single backend process.
- `architecture.md §4.2` — Single Node.js process; no separate web server.
- `plan.md §6` — SQLite file and file store folder are resolved relative to the application working directory (NFR-7).

**Implementation notes:**
- Create the main server entry file (e.g., `server.js` or `src/index.js`).
- Instantiate an Express application.
- Read the listening port from an environment variable; fall back to a hardcoded default (e.g., `3000`) so no configuration is required between local and cloud (NFR-7).
- Resolve the SQLite file path and file store directory path relative to `process.cwd()` — no absolute paths, no environment-specific strings.
- Serve the compiled React SPA as static files: `app.use(express.static(path.join(process.cwd(), 'client', 'dist')))`. The path `client/dist` is the Vite build output (see TASK-FE-01). This must be registered before any API routes so that the root URL (`/`) serves the SPA index page.
- Log application start to stdout: port number, SQLite file path, file store directory path (`design.md §2.6` — INFO level).
- Do not wire any API routes in this task; leave that to TASK-04.

**Expected output:**
A runnable Express application that starts, logs its startup information, and listens on the configured port. No routes respond yet.

**Completion criteria:**
- `node server.js` (or equivalent) starts without errors.
- Startup log line appears on stdout containing port, SQLite path, and file store path.
- `GET /` returns the content of `client/dist/index.html` (once the frontend is built in TASK-FE-01).
- Process does not exit immediately.

**Dependencies:** None.

---

### TASK-02 — Create and initialise the SQLite database schema

**Source reference:**
- `plan.md §5` — Four entities: Contracts, Reports, Findings, Review Decisions.
- `design.md §2.1` — Full field definitions for each entity including types, constraints, and traceability.
- `architecture.md §4.4` — SQLite is the only database; accessed exclusively by the API Server; data must survive restarts (A-5, NFR-5).
- `plan.md §7 RK-4` — SQLite WAL mode is recommended to reduce read/write contention.

**Implementation notes:**
- Create a database initialisation module (e.g., `src/db/init.js`).
- Open or create the SQLite file at the resolved path from TASK-01.
- Run `PRAGMA journal_mode = WAL;` immediately after opening (plan.md RK-4).
- Create the `contracts` table if it does not exist:
  - `id` — `INTEGER PRIMARY KEY AUTOINCREMENT`. Use SQLite auto-increment integer; do not use UUID for the MVP. This avoids a UUID-generation dependency and keeps foreign keys simple.
  - `file_name` — TEXT NOT NULL.
  - `file_path` — TEXT NOT NULL.
  - `upload_timestamp` — TEXT NOT NULL (ISO 8601; set once on INSERT, never updated — `design.md §2.1`).
  - `status` — TEXT NOT NULL; values constrained to `Pending`, `Processing`, `Complete` (`design.md §2.2`).
- Create the `reports`, `findings`, and `review_decisions` tables with the fields from `design.md §2.1`. These tables are not written in this slice but must exist so foreign key constraints do not prevent later inserts.
- Enable foreign key enforcement: `PRAGMA foreign_keys = ON;`.
- `CREATE TABLE IF NOT EXISTS` — idempotent; safe to call on every startup.
- Call this initialisation function from the entry point (TASK-01) before the server begins listening.

**Expected output:**
A SQLite file at the configured path containing all four tables with correct columns and constraints. Re-running initialisation on an existing database is a no-op.

**Completion criteria:**
- SQLite file is created on first run.
- All four tables exist with the columns defined in `design.md §2.1`.
- `journal_mode` is `wal` (verify with `.pragma journal_mode`).
- `foreign_keys` is `1` (verify with `.pragma foreign_keys`).
- A second startup against the existing file produces no errors and no duplicate tables.

**Dependencies:** TASK-01.

---

### TASK-03 — Create the local file store directory

**Source reference:**
- `plan.md §3.5` — Uploaded files are held in a dedicated folder within the application directory (A-4).
- `architecture.md §4.5` — File store is a local application folder; path written to disk is recorded in SQLite.
- `design.md §1.5` — File bytes → disk path on server receipt; path stored as `file_path` in the `contracts` table.

**Implementation notes:**
- Resolve the file store directory path relative to `process.cwd()` (same root as the SQLite file, consistent with NFR-7).
- On startup, ensure the directory exists: use `fs.mkdirSync(path, { recursive: true })` or equivalent. This is idempotent.
- Do not place the upload directory inside the compiled frontend asset directory.
- The directory path must be accessible to the upload handler (TASK-05) — export it from the initialisation module or pass it through a shared config object.
- No cleanup logic is required (plan.md AR-4: accumulation is acknowledged for MVP).

**Expected output:**
The file store directory exists at the resolved path after startup. Subsequent startups do not fail if it already exists.

**Completion criteria:**
- Directory is created on first run.
- Directory is present after a second startup — no error thrown.
- Directory is reachable from the upload handler module (imported path or config reference).

**Dependencies:** TASK-01.

---

### TASK-04 — Register the `POST /contracts` route

**Source reference:**
- `plan.md §3.2` — Upload endpoint: receive multipart form data, write file to file store, insert contract record with status `Pending`, respond 201 (FR-2, A-4, A-5).
- `architecture.md §4.2` — API Server accepts file upload requests.
- `design.md §1.3 Phase 1` — Route is `POST /contracts`; multipart form.
- `plan.md §4` — Interaction table: `POST /contracts (multipart)`.

**Implementation notes:**
- Mount a multipart parser middleware on the `POST /contracts` route. `multer` is the conventional choice for Express multipart handling; configure it to use the file store directory (from TASK-03) as the destination.
- Set the multer storage `filename` option to preserve the original file name or use a collision-safe name (e.g., timestamp prefix + original name). The stored name does not need to match the original exactly, but the original browser-supplied name must be preserved separately for the `file_name` field (`design.md §2.1`).
- Configure multer with two options:
  - **`fileFilter`**: before multer writes anything to disk, extract the extension from `file.originalname` (case-insensitive, last segment after the final `.`). If the extension is not `pdf` or `docx`, call `cb(new Error('INVALID_EXTENSION'))` — multer aborts and no file is written to disk. This enforces V-4 (`design.md §2.3 V-4`: "reject; do not write to disk") at the earliest possible point, before disk I/O occurs. The error propagates to the Express error handler added in TASK-06, which returns HTTP 400.
  - **`limits.fileSize`**: set to `10 * 1024 * 1024` bytes (10 MB). When the payload exceeds this limit multer emits a `MulterError` with `code: 'LIMIT_FILE_SIZE'`; the Express error handler in TASK-06 maps this to HTTP 413 with a structured body. This enforces V-5 (`design.md §2.3 V-5`).
- Register the route handler function (to be implemented in TASK-05) on `router.post('/contracts', upload.single('file'), handler)`.
- Wire the router into the Express app in the entry point (TASK-01).

**Expected output:**
`POST /contracts` is a registered route on the running Express server. Sending a valid multipart request reaches the handler. Files with an unsupported extension are rejected before any disk write occurs. Files exceeding 10 MB are rejected before the handler body runs.

**Completion criteria:**
- A `POST /contracts` request with a valid `.pdf` or `.docx` file reaches the route handler (verified by a temporary log or breakpoint).
- A request with an unsupported extension (e.g., `.txt`) returns HTTP 400; no file is written to the file store directory.
- A payload exceeding 10 MB returns HTTP 413 before reaching the handler body; no file is written to the file store directory.
- Other HTTP verbs to `/contracts` return 404 (no other routes registered yet).

**Dependencies:** TASK-01, TASK-02, TASK-03.

---

### TASK-05 — Implement the upload handler: write file and insert contract record

**Source reference:**
- `plan.md §3.2` — Write file to file store; INSERT contract record (status: `Pending`); respond 201 with contract id and metadata (FR-2, A-4, A-5).
- `design.md §1.3 Phase 1` — `[API Server] Writes file to Local File Store (disk)` then `INSERTs contract record into SQLite (status: Pending)` then `Responds 201 with contract id, file name, timestamp`.
- `design.md §2.1 Contracts` — Fields: id, file_name, file_path, upload_timestamp, status.
- `design.md §2.2 Status Model` — Status is set to `Pending` immediately after INSERT.
- `design.md §2.3 V-4` — Server-side extension re-check: reject with HTTP 400 if extension is not `.pdf` or `.docx`.
- `design.md §2.4` — Partial-file cleanup: if INSERT fails after the file has been written, delete the file before responding with 500. No orphaned files.
- `design.md §2.6` — Log INFO on receipt: contract id, file name, file size (bytes), timestamp.

**Implementation notes:**
- By the time the handler runs, multer has already written the file to disk (the `fileFilter` in TASK-04 has already rejected any unsupported extension before a write could occur). `req.file` will be set for every request that reaches this handler. If `req.file` is unexpectedly absent, return HTTP 400 as a safety guard.
- **No extension re-check is needed here.** V-4 is fully enforced by the multer `fileFilter` configured in TASK-04, which prevents the file from reaching disk at all. Do not duplicate the check in the handler body.
- Build the `file_path` value as a path relative to the application working directory (not an absolute path), consistent with NFR-7 portability.
- Set `upload_timestamp` to the current UTC time in ISO 8601 format. This value is set once and never updated (`design.md §2.1`).
- Execute the `INSERT INTO contracts` statement with `file_name`, `file_path`, `upload_timestamp`, and `status = 'Pending'`.
- Wrap the INSERT in a try/catch. On INSERT failure, delete the already-written file (`fs.unlink` or `fs.unlinkSync`) before responding with HTTP 500. This is the partial-file cleanup rule (`design.md §2.4`) — the only case where a file on disk must be removed reactively.
- On success, respond HTTP 201 with a JSON body containing exactly: `id`, `file_name`, `upload_timestamp`, `status` (`"Pending"`). Do not include `file_path` in the response — it is internal (`design.md §2.1`). Use these exact field names; TASK-FE-04 reads them by name.
- Log the successful upload at INFO level: contract id, file name, file size in bytes, timestamp (`design.md §2.6`).

**Expected output:**
A `POST /contracts` request with a valid `.pdf` or `.docx` file ≤ 10 MB results in: the file written to the file store directory, a row in the `contracts` table with `status = 'Pending'`, and a `201` JSON response with the contract's id, file name, timestamp, and status.

**Completion criteria:**
- Valid upload → HTTP 201; file present on disk; `contracts` row inserted; `status` = `'Pending'`; response body is `{ id, file_name, upload_timestamp, status }` with no additional fields.
- Upload with unsupported extension → HTTP 400 (rejected by multer `fileFilter` before disk write; handler body is never reached).
- Upload exceeding 10 MB → HTTP 413 (rejected by multer `limits.fileSize` before handler body runs).
- Upload where INSERT fails (simulate by temporarily breaking the DB path) → HTTP 500; file that was already written to disk is removed before the response is sent.
- INFO log line appears in stdout for every successful upload.
- `file_path` is absent from the `201` response body.

**Dependencies:** TASK-02, TASK-03, TASK-04.

---

### TASK-06 — Add structured error responses for all upload failure paths

**Source reference:**
- `plan.md §3.2` — Structured error responses for all 4xx/5xx scenarios (design.md §2.4).
- `design.md §2.4 API Server — Error Responses` — Error table: 400, 413, 404, 409, 500.
- `design.md §2.6` — Log WARN on server-side validation failure (format or size); log ERROR with stack trace on unhandled server error.

**Implementation notes:**
- The error response body **must** use the shape `{ "error": { "code": "<string>", "message": "<string>" } }`. The allowed `code` values for the upload endpoint are:
  - `"INVALID_FILE_TYPE"` — HTTP 400; file extension not `.pdf` or `.docx`.
  - `"FILE_TOO_LARGE"` — HTTP 413; payload exceeds 10 MB.
  - `"UPLOAD_FAILED"` — HTTP 500; unexpected server-side error.
  Apply this shape to all error cases in TASK-05 and to the multer errors handled here.
- Handle the multer `LIMIT_FILE_SIZE` error in an Express error-handling middleware so the 413 response uses the same structured body rather than multer's default HTML error.
- Add a catch-all Express error handler (`app.use((err, req, res, next) => {...})`) for any unhandled 5xx. Log at ERROR level with the error message and stack trace (design.md §2.6).
- Add WARN logging for the server-side validation failures (V-4 extension mismatch, V-5 size exceeded): log reason (format or size) and file name (design.md §2.6). Do not log file content.
- No new HTTP statuses are introduced here — this task only ensures the error paths from TASK-05 and TASK-04 produce correctly shaped, logged responses.

**Expected output:**
All error responses from the upload endpoint share the same JSON structure. Validation failures are logged at WARN. Unhandled errors are logged at ERROR with stack traces. Multer's size-limit error returns a structured 413 body rather than an HTML page.

**Completion criteria:**
- HTTP 400 (bad extension) response body matches the defined error shape.
- HTTP 413 (file too large, caught by multer) response body matches the defined error shape.
- HTTP 500 (unexpected DB error) response body matches the defined error shape.
- WARN log line appears for extension and size validation failures; includes reason and file name; no file content.
- ERROR log line appears for unhandled errors; includes message and stack trace.
- No HTML error pages returned for any failure path on `POST /contracts`.

**Dependencies:** TASK-04, TASK-05.


---

## Frontend Tasks — Contract Upload Page Slice

> **Slice:** Contract upload page → file selection and validation feedback → submit to POST /contracts → show job ID and processing status in the queue.
> **Traces to:** `plan.md §3.1`, `design.md §1.2`, `design.md §1.3 Phase 1`, `design.md §2.2`, `design.md §2.3`, `design.md §2.4`, `feature-spec.md §4 FR-1–FR-3`, `feature-spec.md §5 NFR-2, NFR-3, NFR-6, NFR-8`

### Dependency Order

```
TASK-FE-01 → TASK-FE-02 → TASK-FE-03 → TASK-FE-04 → TASK-FE-05
                                         ↑
                                   TASK-FE-03
```

---

### TASK-FE-01 — Scaffold the React application and routing shell

**Source reference:**
- `plan.md §3.1` — Frontend SPA is a React application served as static assets by the API server.
- `plan.md §2` — React SPA; Node.js/Express backend; no external services.
- `architecture.md §4.1` — SPA is built and served from the same process; no separate web server.

**Implementation notes:**
- Use **Vite** as the build tool (`npm create vite@latest client -- --template react` or equivalent). Place the React project under `client/` in the repository root. Vite's default build output is `client/dist/` — this is the path TASK-01 registers with `express.static`. Do not change Vite's default `outDir`; do not use Create React App (its output lands in `client/build/`, which would create a path mismatch with TASK-01).
- Add a minimal client-side router (e.g., React Router `<BrowserRouter>`) with at least one route: the contract upload / queue page (the only page in this slice).
- Do not implement any page content or components in this task; leave that to TASK-FE-02 and later.
- The application must compile and render a root element without errors in the browser.

**Expected output:**
A compilable React + Vite project located at `client/`. Running `npm run build` from `client/` produces a bundle at `client/dist/`. The API server (TASK-01) serves this bundle; opening the root URL in a browser renders the React root.

**Completion criteria:**
- `npm run build` from `client/` produces a static asset bundle at `client/dist/` with no errors.
- Starting the API server and opening `http://localhost:<port>/` in a browser returns the React root without a console error (requires TASK-01 to be running).
- Client-side routing shell is in place; a placeholder root route renders without crashing.

**Dependencies:** TASK-01 (the static asset serve path is `client/dist/` as set in TASK-01; build output must land there).

---

### TASK-FE-02 — Build the upload form component with file selection

**Source reference:**
- `feature-spec.md §4 FR-1` — The user can upload a single file in PDF or DOCX format.
- `design.md §1.3 Phase 1` — `[User] selects file in browser`; `[Frontend SPA] sends POST /contracts (multipart) for valid files`.
- `design.md §2.3 V-3` — Block upload if no file is selected; no request sent.
- `plan.md §6 Key Decisions` — Client-side file validation runs before any upload request; immediate user feedback; prevents rejected files from traveling over the network.

**Implementation notes:**
- Create an upload form component (e.g., `UploadForm`) containing:
  - A file `<input>` element restricted to `.pdf` and `.docx` via the `accept` attribute (`accept=".pdf,.docx"`). The `accept` attribute is a UX hint only; validation is enforced programmatically (see TASK-FE-03).
  - A submit button labeled clearly (e.g., "Upload Contract").
- Store the selected `File` object in local component state on `onChange`.
- The submit button must be inert (disabled or no-op) when no file is in state — this enforces V-3 (`design.md §2.3`). No error message is required for V-3; simply prevent the action.
- Do not wire the submit handler to any network call in this task; that is TASK-FE-04.
- Do not add validation logic in this task; that is TASK-FE-03.

**Expected output:**
A rendered upload form with a file input and a submit button. Selecting a file stores it in state. The submit button does nothing when no file is selected.

**Completion criteria:**
- File input accepts file selection and stores the `File` object in component state.
- Submit button is disabled (or otherwise inert) when `state.file` is `null`.
- Submit button becomes interactive when a file is selected.
- No network request is issued on submit at this stage.

**Dependencies:** TASK-FE-01.

---

### TASK-FE-03 — Implement client-side file validation with inline error feedback

**Source reference:**
- `feature-spec.md §4 FR-1` — Files with unsupported extension or over 10 MB must be rejected before upload begins.
- `feature-spec.md §5 NFR-6` — Files with extensions other than `.pdf` and `.docx` are rejected before upload begins; no unsupported file reaches the server.
- `feature-spec.md §5 NFR-8` — Files larger than 10 MB are rejected before upload begins; the user sees the message: "You have reach file limit, only files lower or equal to 10MB supported".
- `design.md §2.3 V-1` — Block upload; display format error inline; no request sent.
- `design.md §2.3 V-2` — Block upload; display the exact mandated message; no request sent.
- `design.md §2.3` — Extension checking is performed on the `name` property of the browser `File` object; MIME type is not the primary check.
- `design.md §2.4 Frontend — Upload Errors` — Inline error near the upload control; upload button remains available after a validation rejection.
- `feature-spec.md §6 AC FR-1` — Upload is blocked; error message is shown before any data is sent to the server.

**Implementation notes:**
- On file selection (`onChange`) or on submit, derive the file extension from `file.name` (last segment after the final `.`, lowercased). Do not rely on `file.type`.
- Apply V-1 (format check): if the extension is not `pdf` or `docx`, set an inline error message and clear the selected file from state. Do not issue a network request.
- Apply V-2 (size check): if `file.size > 10 * 1024 * 1024`, set the exact inline error: `"You have reach file limit, only files lower or equal to 10MB supported"`. Do not issue a network request.
- Error messages are displayed inline near the upload control (not as a modal or toast).
- After displaying a validation error, the upload button must remain available so the user can select a different file — do not disable or remove the control (`design.md §2.4`).
- Errors are cleared when the user selects a new file.
- Validation order: check format first (V-1), then size (V-2). Only one error is shown at a time.

**Expected output:**
Selecting a file with an unsupported extension displays a format error inline and prevents submission. Selecting a valid file that exceeds 10 MB displays the exact mandated size error inline and prevents submission. Selecting a valid file within the size limit clears any prior error and allows submission.

**Completion criteria:**
- Selecting a `.txt`, `.png`, or other unsupported file shows a format error inline; no network request is issued.
- Selecting a `.pdf` or `.docx` file over 10 MB shows exactly `"You have reach file limit, only files lower or equal to 10MB supported"` inline; no network request is issued.
- Selecting a `.pdf` or `.docx` file ≤ 10 MB produces no error.
- After any validation error the upload button remains present and interactive.
- Error clears when the user selects a replacement file.
- No `fetch` or `XMLHttpRequest` is made for any rejected file.

**Dependencies:** TASK-FE-02.

---

### TASK-FE-04 — Submit valid upload to POST /contracts and add queue entry from response

**Source reference:**
- `design.md §1.3 Phase 1` — `[Frontend SPA] sends POST /contracts (multipart)`; on 201 response: `[Frontend SPA] adds queue entry — file name, upload timestamp, Pending`.
- `feature-spec.md §4 FR-2` — An uploaded file appears immediately in the contract queue with its file name, upload timestamp, and Pending status — without a page reload.
- `feature-spec.md §5 NFR-3` — The file appears in the queue within 2 seconds of the user selecting it.
- `design.md §1.5 Contract Record` — Queue status update holds: `id, name, timestamp, status` received via the 201 response.
- `design.md §2.4 Frontend — Upload Errors` — Server returns 4xx: inline error; queue entry is not added. Server returns 5xx: inline error; queue entry is not added; user can retry. Network timeout: inline error; no partial queue entry.
- `plan.md §4` — Interaction table: `POST /contracts (multipart)`.

**Implementation notes:**
- On form submit (after passing all validations from TASK-FE-03), build a `FormData` object with the file appended under the field key `"file"`, then issue `POST /contracts` using `fetch` or `axios`.
- The request must be sent as `multipart/form-data` — this is the default when appending a `File` to `FormData`; do not set `Content-Type` manually.
- While the request is in flight, disable the submit button or show a loading indicator to prevent double submission. Re-enable after the response is received.
- On a `201` response, parse the JSON body. The response fields are `id`, `file_name`, `upload_timestamp`, `status` (these exact names, as set in TASK-05). Use these values to append a new entry to the queue list in component or application state — do not perform a secondary fetch to retrieve the entry; use the data returned in the 201 body directly.
- The new queue entry must appear without a page reload (`FR-2`, `NFR-3`).
- On any non-201 response (4xx or 5xx), display an inline error near the upload control and do not add a queue entry.
- On a network error or timeout, display an inline error and do not add a partial queue entry.
- After a successful upload, clear the file input and reset the form to its initial state.

**Expected output:**
Submitting a valid file sends `POST /contracts`, and on a `201` response a new queue row appears immediately containing the file name, upload timestamp, and status `Pending` — all without a page reload.

**Completion criteria:**
- Submitting a valid file issues exactly one `POST /contracts` request with a multipart body containing the file under the `"file"` field.
- A `201` response causes a new queue row to appear immediately showing `file_name`, `upload_timestamp`, and status `Pending` sourced from the response body fields by those exact names.
- No page reload occurs.
- Submit button is disabled (or loading indicator shown) while the request is in flight.
- After a successful upload the form resets; the file input is cleared.
- A 4xx or 5xx response shows an inline error; no queue entry is added.
- A network error (timeout, no response) shows an inline error; no queue entry is added.

**Dependencies:** TASK-FE-03, TASK-04 (backend upload route must be running to exercise the full path in manual testing).

---

### TASK-FE-05 — Poll for contract status and update queue entry to reflect processing state

**Source reference:**
- `feature-spec.md §4 FR-3` — The queue transitions the contract status from Pending to Processing then to Complete without requiring a page reload; the Processing state is visible for 2–5 seconds.
- `feature-spec.md §5 NFR-2` — Queue status updates are reflected in the UI within 1 second of the state change, without a manual page reload.
- `design.md §1.3 Phase 2` — `[Frontend SPA] (via polling or SSE): receives status: Processing — updates queue entry`; then `receives status: Complete — activates report link in queue`.
- `design.md §2.2 Status Model — UI consequences` — `Pending`: status label shown, report link absent or disabled; `Processing`: animated or labeled indicator, report link absent or disabled; `Complete`: status label shown, report link active.
- `plan.md §4 AR-2` — Live status update mechanism: polling or SSE; mechanism choice deferred to implementation; must meet 1-second threshold (NFR-2). Must be consistent throughout the frontend and backend.
- `plan.md §7 RK-1` — Live status update mechanism is unresolved at plan time; must be selected before implementation begins.

**AR-2 decision (resolved):** Use **short-interval polling at 500 ms**. SSE is deferred. The backend Phase 2 task file must expose a `GET /contracts/:id` endpoint that returns `{ id, status }`. This decision is binding for both this task and the corresponding backend task.

**Implementation notes:**
- After a successful upload (TASK-FE-04), start a `setInterval` at **500 ms** for the newly created contract using its `id` from the 201 response body.
- Each poll issues `GET /contracts/:id`. The endpoint is defined in the Phase 2 task file; for Phase 1 testing, mock the response (e.g., with `msw` or a local stub) to return `{ id, status: "Pending" }` and then `{ id, status: "Complete" }`.
- On each poll response, update only the matching queue entry's `status` field in state by `id`. Do not replace the entire queue list.
- Apply the correct UI treatment per status (`design.md §2.2`):
  - `Pending`: status label shown; report link absent or disabled.
  - `Processing`: animated or labeled indicator; report link absent or disabled.
  - `Complete`: status label shown; report link present and active (href target is the contract's report page — navigation to it is out of scope for this slice, but the `<a>` or `<button>` element must be enabled).
- When a poll response returns `status: "Complete"`, clear the interval immediately (`clearInterval`) — no further requests are issued for that contract.
- Do not navigate to the report on status change; that is a separate slice.

**Expected output:**
After a successful upload, the queue entry's status label reflects whatever status the server returns — updated within 500 ms of each poll. The polling interval runs at 500 ms and stops automatically once `Complete` is received. The report link becomes active when the entry reaches `Complete`.

**Completion criteria (Phase 1 — verifiable in this slice):**
- After upload, the queue entry shows `Pending` immediately (from TASK-FE-04 201 response — no poll required).
- A polling interval of 500 ms is started for the contract after upload; network requests to `GET /contracts/:id` are issued at that cadence.
- When a mocked poll response returns `status: "Complete"`, the queue entry label updates to `Complete` and the report link becomes active — without a page reload.
- Polling stops after a `Complete` response; no further `GET /contracts/:id` requests are issued for that contract.
- No page reload is required at any point.

**Completion criteria (Phase 2 — requires backend simulation; deferred to Phase 2 task file):**
- Within ≤ 1 second of the server writing `status = 'Processing'` to SQLite, the queue entry label changes to `Processing`.
- Within ≤ 1 second of the server writing `status = 'Complete'` to SQLite, the queue entry label changes to `Complete` and the report link becomes active.
- The `Processing` state is visible for 2–5 seconds before `Complete` appears (driven by the backend simulation delay).

**Dependencies:** TASK-FE-04 (contract `id` from the 201 response is required to construct the poll URL). The backend `GET /contracts/:id` endpoint is defined in the Phase 2 task file; stub it for Phase 1 testing.
