'use strict';

// TASK-01 — Express application entry point
//
// Responsibilities:
//   - Resolve SQLite file path and file store directory relative to cwd (NFR-7).
//   - Initialise the SQLite database (TASK-02).
//   - Ensure the file store directory exists (TASK-03).
//   - Serve the compiled React SPA from client/dist (TASK-FE-01 build output).
//   - Mount the /contracts API route (TASK-04).
//   - Register the error handler middleware (TASK-06).
//   - Start listening; log startup info to stdout (design.md §2.6 INFO).

const path = require('path');
const express = require('express');

const { initDb } = require('./src/db/init');
const { initFileStore } = require('./src/fileStore');
const { buildContractsRouter } = require('./src/routes/contracts');
const { errorHandler } = require('./src/middleware/errorHandler');

// --- Configuration (all paths relative to cwd; no environment-specific strings) ---
const PORT = process.env.PORT || 3000;
const DB_PATH = path.resolve(process.cwd(), 'data', 'contracts.db');
const UPLOAD_DIR_REL = 'uploads'; // relative label used in startup log

// --- Bootstrap (F-2: wrap each init call so failures produce an [ERROR] log before exit) ---
try {
  initDb(DB_PATH);
} catch (err) {
  console.error(`[ERROR] Database initialisation failed: ${err.message}\n${err.stack}`);
  process.exit(1);
}

let uploadDirAbs;
try {
  uploadDirAbs = initFileStore(UPLOAD_DIR_REL);
} catch (err) {
  console.error(`[ERROR] File store initialisation failed: ${err.message}\n${err.stack}`);
  process.exit(1);
}

// --- Express app ---
const app = express();

// Serve the React SPA static assets BEFORE API routes so that GET / returns
// client/dist/index.html (architecture.md §4.1, TASK-01 notes).
app.use(express.static(path.join(process.cwd(), 'client', 'dist')));

// --- API routes ---
app.use('/contracts', buildContractsRouter(uploadDirAbs));

// --- SPA fallback: return index.html for any path not matched by an API route (F-8).
// This allows the client-side router to handle deep links correctly.
// Must be registered after all API routes and before the error handler.
app.get('*', (_req, res) => {
  res.sendFile(path.join(process.cwd(), 'client', 'dist', 'index.html'));
});

// --- Error handler (must be last) ---
app.use(errorHandler);

// --- Start server ---
// F-6: log cwd-relative paths to avoid leaking absolute directory structure
// (e.g. username on developer machines) to stdout / CI logs.
const dbPathRel   = path.relative(process.cwd(), DB_PATH);
const uploadRel   = path.relative(process.cwd(), uploadDirAbs);
app.listen(PORT, () => {
  console.log(
    `[INFO] Server started — port=${PORT} db="${dbPathRel}" fileStore="${uploadRel}"`
  );
});
