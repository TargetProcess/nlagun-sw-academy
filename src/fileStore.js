'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Resolve the file store directory path relative to process.cwd() and ensure
 * the directory exists.  Idempotent — safe to call on every startup.
 *
 * @param {string} relDir  Path relative to process.cwd() (e.g. 'uploads').
 * @returns {string}       The absolute path to the file store directory.
 */
function initFileStore(relDir) {
  const absPath = path.resolve(process.cwd(), relDir);
  fs.mkdirSync(absPath, { recursive: true });
  return absPath;
}

module.exports = { initFileStore };
