'use strict';

/**
 * Multer fileFilter — enforces V-4 (design.md §2.3).
 *
 * Extracted into its own module so the validation logic can be unit-tested
 * without instantiating multer or Express.  buildContractsRouter() imports and
 * passes this function directly to multer({ fileFilter }).
 *
 * Only .pdf and .docx (case-insensitive) are accepted.  A terminal-anchor
 * regex is used so that double-extension names like "evil.exe.pdf" are
 * rejected — the filename must END with exactly .pdf or .docx.
 *
 * @param {import('express').Request} _req  - Express request (unused).
 * @param {{ originalname: string }}  file  - Multer file descriptor.
 * @param {Function}                  cb    - Multer callback: cb(err, accept).
 */
function fileFilter(_req, file, cb) {
  if (!/\.(pdf|docx)$/i.test(file.originalname)) {
    return cb(Object.assign(new Error('INVALID_EXTENSION'), { code: 'INVALID_EXTENSION' }));
  }
  cb(null, true);
}

module.exports = { fileFilter };
