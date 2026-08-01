'use strict';

const multer = require('multer');

/**
 * Global Express error-handling middleware.
 *
 * Handles:
 *   - MulterError LIMIT_FILE_SIZE  → HTTP 413, FILE_TOO_LARGE
 *   - Custom INVALID_EXTENSION     → HTTP 400, INVALID_FILE_TYPE
 *   - Everything else              → HTTP 500, INTERNAL_SERVER_ERROR  (F-4)
 *
 * F-4: the catch-all previously used UPLOAD_FAILED, which would be misleading
 * for errors originating from report or decision endpoints added in Phase 2.
 * The code is now the route-neutral INTERNAL_SERVER_ERROR.  Endpoint-specific
 * error codes (UPLOAD_FAILED, etc.) are set by the individual route handlers.
 *
 * All responses use the shape: { "error": { "code": "...", "message": "..." } }
 *
 * Logging (design.md §2.6):
 *   - WARN for V-4/V-5 validation failures (format / size).
 *   - ERROR with stack trace for unhandled server errors.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Extract the original filename from multer's field object when available.
  // multer attaches it to req.file after a successful parse; for rejected
  // requests the raw filename is available on err.field — fall back to 'unknown'.
  const fileName = (req.file && req.file.originalname) || (err.file && err.file.originalname) || 'unknown';

  // --- Multer: file too large (V-5) ---
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    console.warn(`[WARN] Upload rejected — size limit exceeded: file="${fileName}"`);
    return res.status(413).json({
      error: {
        code: 'FILE_TOO_LARGE',
        message: 'File exceeds the 10 MB size limit.',
      },
    });
  }

  // --- Invalid file extension (V-4) ---
  if (err && err.code === 'INVALID_EXTENSION') {
    console.warn(`[WARN] Upload rejected — unsupported file type: file="${fileName}"`);
    return res.status(400).json({
      error: {
        code: 'INVALID_FILE_TYPE',
        message: 'Only .pdf and .docx files are supported.',
      },
    });
  }

  // --- Catch-all: unexpected server error (F-4: route-neutral code) ---
  console.error(`[ERROR] Unhandled server error: ${err && err.message}\n${err && err.stack}`);
  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected server error occurred.',
    },
  });
}

module.exports = { errorHandler };
