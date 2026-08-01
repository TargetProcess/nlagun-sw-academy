'use strict';

const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

let db;

/**
 * Open (or create) the SQLite database, configure WAL mode and foreign keys,
 * and create all four tables if they do not already exist.
 *
 * Safe to call on every startup — all CREATE statements use IF NOT EXISTS.
 * Throws if called a second time to prevent silent handle leaks (F-7).
 *
 * @param {string} dbPath  Absolute path to the .db file.
 * @returns {DatabaseSync}  The open database handle.
 */
function initDb(dbPath) {
  // F-7: guard against accidental re-initialisation, which would silently leak
  // the previous DatabaseSync handle (WAL mode may hold a write lock on it).
  if (db) {
    throw new Error('initDb() has already been called. Re-initialisation is not allowed.');
  }

  // Ensure the parent directory exists before opening the file.
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  db = new DatabaseSync(dbPath);

  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS contracts (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      file_name        TEXT    NOT NULL,
      file_path        TEXT    NOT NULL,
      upload_timestamp TEXT    NOT NULL,
      status           TEXT    NOT NULL
        CHECK(status IN ('Pending', 'Processing', 'Complete'))
    );

    CREATE TABLE IF NOT EXISTS reports (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL REFERENCES contracts(id),
      risk_level  TEXT    NOT NULL
        CHECK(risk_level IN ('Low', 'Medium', 'High')),
      summary     TEXT    NOT NULL
    );

    CREATE TABLE IF NOT EXISTS findings (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id         INTEGER NOT NULL REFERENCES reports(id),
      severity          TEXT    NOT NULL
        CHECK(severity IN ('HIGH', 'MEDIUM', 'LOW')),
      explanation       TEXT    NOT NULL,
      section_reference TEXT    NOT NULL,
      display_order     INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS review_decisions (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      finding_id    INTEGER NOT NULL UNIQUE REFERENCES findings(id),
      review_status TEXT
        CHECK(review_status IN ('Accepted', 'Overridden', 'Reviewed') OR review_status IS NULL),
      comment       TEXT,
      last_updated  TEXT    NOT NULL
    );
  `);

  return db;
}

/**
 * Return the shared database handle.
 * Throws if initDb() has not been called yet.
 */
function getDb() {
  if (!db) {
    throw new Error('Database has not been initialised. Call initDb() first.');
  }
  return db;
}

module.exports = { initDb, getDb };
