'use strict';

const path = require('path');
const express = require('express');
const multer = require('multer');
const { uploadHandler } = require('../handlers/uploadHandler');
const { fileFilter } = require('../validation/fileFilter');

/**
 * Build and return an Express router for the /contracts endpoint.
 *
 * @param {string} uploadDir  Absolute path to the file store directory (from TASK-03).
 * @returns {express.Router}
 */
function buildContractsRouter(uploadDir) {
  const router = express.Router();

  // --- Multer configuration ---
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    // F-1: sanitise the on-disk filename to prevent path-traversal attacks.
    // path.basename() strips any directory components; the replace() removes
    // characters that have special meaning on common filesystems.
    // The original browser-supplied name is preserved separately in
    // file.originalname and stored in the DB file_name column unchanged.
    filename: (_req, file, cb) => {
      const safeName = path.basename(file.originalname).replace(/[^a-zA-Z0-9.\-_]/g, '_');
      cb(null, `${Date.now()}-${safeName}`);
    },
  });

  const upload = multer({
    storage,
    fileFilter,
    // V-5: 10 MB cap (AC-3, NFR-8).
    // multer's fileSize limit is exclusive (rejects when bytes >= limit), so
    // we set the value to 10 MB + 1 so that exactly 10 MB is accepted and
    // anything strictly larger than 10 MB is rejected.
    limits: { fileSize: 10 * 1024 * 1024 + 1 },
  });

  // POST /contracts — multipart upload
  router.post('/', upload.single('file'), uploadHandler);

  return router;
}

module.exports = { buildContractsRouter };
