# Unit Test Scenarios: File Upload Validation

> **Status:** Draft
> **Slice:** Upload and Queue Entry (Phase 1)
> **Traces to:** `feature-spec.md §4 FR-1`, `feature-spec.md §5 NFR-6`, `feature-spec.md §5 NFR-8`
> **Build tasks:** TASK-04 (multer `fileFilter` and `limits.fileSize`), TASK-05 (missing-file guard), TASK-06 (error response shape)
> **Last updated:** 2026-07-31

---

## Scope

These scenarios cover **server-side file upload validation only**: extension checking, size enforcement, and the missing-file guard. They do not cover queue persistence, SQLite, report generation, finding review, authentication, or UI behaviour.

---

## Source Acceptance Criteria

| AC ref | Text (from `feature-spec.md §6 FR-1`) |
|---|---|
| AC-1 | Given the user selects a `.pdf` or `.docx` file and confirms the upload, the file is accepted and saved to local/application storage |
| AC-2 | Given the user selects a file with any extension other than `.pdf` or `.docx`, the upload is blocked and an error message is shown before any data is sent to the server |
| AC-3 | Given the user selects a `.pdf` or `.docx` file larger than 10 MB, the upload is blocked and the message "You have reach file limit, only files lower or equal to 10MB supported" is shown before any data is sent to the server |

Supporting NFRs:

| NFR ref | Text (from `feature-spec.md §5`) |
|---|---|
| NFR-6 | Files with extensions other than `.pdf` and `.docx` are rejected before upload begins; no unsupported file reaches the server |
| NFR-8 | Files larger than 10 MB are rejected before upload begins |

---

## Scenarios

---

### UTS-01 — Valid PDF file is accepted

| Field | Value |
|---|---|
| **Scenario ID** | UTS-01 |
| **Source AC** | AC-1, NFR-6 |
| **Type** | Positive |
| **Unit under test** | multer `fileFilter` |
| **Input** | `file.originalname = "contract.pdf"` |
| **Expected result** | `cb` is called with `null, true`; no error is raised |

---

### UTS-02 — Valid DOCX file is accepted

| Field | Value |
|---|---|
| **Scenario ID** | UTS-02 |
| **Source AC** | AC-1, NFR-6 |
| **Type** | Positive |
| **Unit under test** | multer `fileFilter` |
| **Input** | `file.originalname = "contract.docx"` |
| **Expected result** | `cb` is called with `null, true`; no error is raised |

---

### UTS-03 — Extension check is case-insensitive (uppercase .PDF)

| Field | Value |
|---|---|
| **Scenario ID** | UTS-03 |
| **Source AC** | AC-1 |
| **Type** | Boundary |
| **Unit under test** | multer `fileFilter` |
| **Input** | `file.originalname = "CONTRACT.PDF"` |
| **Expected result** | `cb` is called with `null, true`; file is accepted |

---

### UTS-04 — Extension check is case-insensitive (mixed-case .Docx)

| Field | Value |
|---|---|
| **Scenario ID** | UTS-04 |
| **Source AC** | AC-1 |
| **Type** | Boundary |
| **Unit under test** | multer `fileFilter` |
| **Input** | `file.originalname = "Agreement.Docx"` |
| **Expected result** | `cb` is called with `null, true`; file is accepted |

---

### UTS-05 — Unsupported extension `.txt` is rejected

| Field | Value |
|---|---|
| **Scenario ID** | UTS-05 |
| **Source AC** | AC-2, NFR-6 |
| **Type** | Negative |
| **Unit under test** | multer `fileFilter` |
| **Input** | `file.originalname = "contract.txt"` |
| **Expected result** | `cb` is called with `new Error('INVALID_EXTENSION')`; no file is written to disk |

---

### UTS-06 — Unsupported extension `.png` is rejected

| Field | Value |
|---|---|
| **Scenario ID** | UTS-06 |
| **Source AC** | AC-2, NFR-6 |
| **Type** | Negative |
| **Unit under test** | multer `fileFilter` |
| **Input** | `file.originalname = "scan.png"` |
| **Expected result** | `cb` is called with `new Error('INVALID_EXTENSION')`; no file is written to disk |

---

### UTS-07 — Unsupported extension `.xlsx` is rejected

| Field | Value |
|---|---|
| **Scenario ID** | UTS-07 |
| **Source AC** | AC-2, NFR-6 |
| **Type** | Negative |
| **Unit under test** | multer `fileFilter` |
| **Input** | `file.originalname = "data.xlsx"` |
| **Expected result** | `cb` is called with `new Error('INVALID_EXTENSION')`; no file is written to disk |

---

### UTS-08 — File with no extension is rejected

| Field | Value |
|---|---|
| **Scenario ID** | UTS-08 |
| **Source AC** | AC-2, NFR-6 |
| **Type** | Boundary |
| **Unit under test** | multer `fileFilter` |
| **Input** | `file.originalname = "contract"` (no `.` in name) |
| **Expected result** | `cb` is called with `new Error('INVALID_EXTENSION')`; no file is written to disk |

---

### UTS-09 — File at exactly 10 MB is accepted

| Field | Value |
|---|---|
| **Scenario ID** | UTS-09 |
| **Source AC** | AC-3, NFR-8 |
| **Type** | Boundary |
| **Unit under test** | multer `limits.fileSize` configuration |
| **Input** | Valid `.pdf` file; `file.size = 10 * 1024 * 1024` bytes (10 485 760 bytes) |
| **Expected result** | multer does not emit `LIMIT_FILE_SIZE`; request reaches the handler |

---

### UTS-10 — File exceeding 10 MB is rejected with HTTP 413

| Field | Value |
|---|---|
| **Scenario ID** | UTS-10 |
| **Source AC** | AC-3, NFR-8 |
| **Type** | Negative |
| **Unit under test** | multer `limits.fileSize` + TASK-06 error handler |
| **Input** | Valid `.pdf` file; `file.size = 10 * 1024 * 1024 + 1` bytes (one byte over 10 MB) |
| **Expected result** | Response is HTTP 413; body is `{ "error": { "code": "FILE_TOO_LARGE", "message": "You have reach file limit, only files lower or equal to 10MB supported" } }`; no file is written to disk; handler body is not reached |

---

### UTS-11 — HTTP 400 response shape for invalid extension

| Field | Value |
|---|---|
| **Scenario ID** | UTS-11 |
| **Source AC** | AC-2 |
| **Type** | Negative |
| **Unit under test** | TASK-06 error handler mapping `INVALID_EXTENSION` → HTTP 400 |
| **Input** | `file.originalname = "contract.txt"` |
| **Expected result** | Response is HTTP 400; body is `{ "error": { "code": "INVALID_FILE_TYPE", "message": "<non-empty string>" } }`; no file is written to disk |

---

### UTS-12 — Handler returns HTTP 400 when `req.file` is absent

| Field | Value |
|---|---|
| **Scenario ID** | UTS-12 |
| **Source AC** | AC-1 (safety guard described in TASK-05 implementation notes) |
| **Type** | Negative |
| **Unit under test** | Upload handler guard (`req.file` absent check) |
| **Input** | `req.file = undefined` (multer did not populate it) |
| **Expected result** | Handler responds HTTP 400; no database operation is attempted |

---

## Out of Scope (not tested here)

- SQLite insert or file-store write behaviour after validation passes
- Queue entry creation or status returned in the 201 body
- Full `POST /contracts` integration (multipart transport, disk I/O)
- Report generation, finding review, comments, or persistence
- UI rendering, inline error messages, or client-side validation
- Authentication or RBAC
