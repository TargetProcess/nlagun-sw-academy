'use strict';

const fs = require('fs');
const path = require('path');
const { getDb } = require('../db/init');

/**
 * POST /contracts upload handler.
 *
 * By the time this runs, multer has:
 *   - rejected unsupported extensions (fileFilter → TASK-04)
 *   - rejected payloads over 10 MB (limits.fileSize → TASK-04)
 *   - written the file to disk (req.file is always set here)
 *
 * Responsibilities:
 *   1. Safety-guard: return 400 if req.file is missing.
 *   2. INSERT the contract record into SQLite with status 'Pending'.
 *   3. On INSERT failure, remove the already-written file (partial-file cleanup).
 *   4. Respond 201 with { id, file_name, upload_timestamp, status }.
 *   5. Log the successful upload to stdout.
 */
function uploadHandler(req, res, next) {
  if (!req.file) {
    return res.status(400).json({
      error: { code: 'INVALID_FILE_TYPE', message: 'No file received.' },
    });
  }

  // Store a cwd-relative path (NFR-7 portability).
  const filePath = path.relative(process.cwd(), req.file.path);
  const fileName = req.file.originalname;
  const uploadTimestamp = new Date().toISOString();

  const db = getDb();
  const stmt = db.prepare(
    'INSERT INTO contracts (file_name, file_path, upload_timestamp, status) VALUES (?, ?, ?, ?)'
  );

  let info;
  try {
    info = stmt.run(fileName, filePath, uploadTimestamp, 'Pending');
  } catch (err) {
    // Partial-file cleanup: remove the already-written file (design.md §2.4).
    try {
      fs.unlinkSync(req.file.path);
    } catch (_) {
      // Ignore cleanup errors — the primary error takes precedence.
    }
    return next(err); // passes to the catch-all error handler (TASK-06)
  }

  const id = info.lastInsertRowid;

  // INFO log: contract id, file name, file size (bytes), timestamp (design.md §2.6).
  console.log(
    `[INFO] Upload received: id=${id} file="${fileName}" size=${req.file.size}B timestamp=${uploadTimestamp}`
  );

  // Respond 201 — omit file_path (internal, design.md §2.1).
  return res.status(201).json({
    id,
    file_name: fileName,
    upload_timestamp: uploadTimestamp,
    status: 'Pending',
  });
}

module.exports = { uploadHandler };
