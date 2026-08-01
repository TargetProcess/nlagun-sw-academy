'use strict';

/**
 * Unit tests: File Upload Validation
 *
 * Covers UTS-01 through UTS-12 from
 * delivery/specs/contract-risk-assessment/unit-test-scenarios.md
 *
 * Test framework: Node.js built-in `node:test` + `node:assert`
 * (no external test runner required; Node >= 18 satisfies the engines field).
 *
 * Split into three groups:
 *   A. fileFilter unit tests        — UTS-01 to UTS-08
 *      Call the extracted fileFilter function directly with fake file objects.
 *      No multer, no Express, no disk I/O.
 *
 *   B. Size-limit integration tests — UTS-09 and UTS-10
 *      Mount multer + errorHandler on a minimal Express app; send real
 *      multipart payloads via Node's built-in http module to verify
 *      limits.fileSize enforcement and the 413 error response shape.
 *      The route handler is stubbed — no DB, no fileStore.
 *
 *   C. Error handler + guard tests  — UTS-11 and UTS-12
 *      UTS-11: run the same minimal Express app with a .txt payload to verify
 *              the 400 response shape produced by errorHandler.
 *      UTS-12: call uploadHandler directly with a stubbed req/res to verify
 *              the missing-file guard.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Readable } = require('node:stream');

const express = require('express');
const multer = require('multer');

const { fileFilter } = require('../src/validation/fileFilter');
const { errorHandler } = require('../src/middleware/errorHandler');
const { uploadHandler } = require('../src/handlers/uploadHandler');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build a fake multer file descriptor.
 * Only `originalname` is needed for fileFilter.
 */
function fakeFile(originalname) {
  return { originalname };
}

/**
 * Capture the arguments passed to the multer callback.
 * Returns { err, accept } after the callback fires.
 */
function callFileFilter(originalname) {
  return new Promise((resolve) => {
    fileFilter(null, fakeFile(originalname), (err, accept) => {
      resolve({ err: err || null, accept: accept === undefined ? null : accept });
    });
  });
}

// ---------------------------------------------------------------------------
// Minimal Express test server (used for UTS-09, UTS-10, UTS-11)
//
// Multer is configured with memoryStorage (no disk writes) so the tests
// never touch the filesystem.  The upload route handler is stubbed to
// return 200 — the tests only care about whether multer/errorHandler
// intercept the request before the stub is reached.
// ---------------------------------------------------------------------------

let testServer;
let testServerPort;

function buildTestApp() {
  const app = express();

  // Suppress console.warn / console.error noise from errorHandler during tests.
  // Store originals so we can restore after the suite.
  const upload = multer({
    storage: multer.memoryStorage(),
    fileFilter,
    // Must match the production limit in src/routes/contracts.js:
    // fileSize is exclusive, so +1 makes exactly 10 MB acceptable.
    limits: { fileSize: 10 * 1024 * 1024 + 1 },
  });

  // Stubbed handler — only reached when multer accepts the request.
  function stubbedHandler(req, res) {
    res.status(200).json({ reached: true });
  }

  app.post('/contracts', upload.single('file'), stubbedHandler);

  // Error handler must be last (TASK-06 pattern).
  app.use(errorHandler);

  return app;
}

/**
 * Send a multipart/form-data POST request to the test server.
 *
 * @param {object} opts
 * @param {string} opts.filename      - File name reported in Content-Disposition.
 * @param {Buffer} opts.fileContent   - Raw bytes to send as the file.
 * @returns {Promise<{status: number, body: object}>}
 */
function sendMultipartRequest({ filename, fileContent }) {
  return new Promise((resolve, reject) => {
    const boundary = '----TestBoundary' + Date.now();
    const CRLF = '\r\n';

    // Build the multipart body manually — no external form-data library needed.
    const header =
      `--${boundary}${CRLF}` +
      `Content-Disposition: form-data; name="file"; filename="${filename}"${CRLF}` +
      `Content-Type: application/octet-stream${CRLF}` +
      CRLF;
    const footer = `${CRLF}--${boundary}--${CRLF}`;

    const headerBuf = Buffer.from(header, 'latin1');
    const footerBuf = Buffer.from(footer, 'latin1');
    const body = Buffer.concat([headerBuf, fileContent, footerBuf]);

    const options = {
      hostname: '127.0.0.1',
      port: testServerPort,
      path: '/contracts',
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': body.length,
      },
    };

    const req = http.request(options, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        let parsedBody;
        try {
          parsedBody = JSON.parse(raw);
        } catch {
          parsedBody = raw;
        }
        resolve({ status: res.statusCode, body: parsedBody });
      });
    });

    req.on('error', reject);
    req.end(body);
  });
}

// ---------------------------------------------------------------------------
// A. fileFilter unit tests — UTS-01 to UTS-08
// ---------------------------------------------------------------------------

describe('A. fileFilter — extension validation', () => {

  it('UTS-01 — Valid PDF file is accepted', async () => {
    const { err, accept } = await callFileFilter('contract.pdf');
    assert.strictEqual(err, null, 'expected no error for .pdf');
    assert.strictEqual(accept, true, 'expected accept=true for .pdf');
  });

  it('UTS-02 — Valid DOCX file is accepted', async () => {
    const { err, accept } = await callFileFilter('contract.docx');
    assert.strictEqual(err, null, 'expected no error for .docx');
    assert.strictEqual(accept, true, 'expected accept=true for .docx');
  });

  it('UTS-03 — Extension check is case-insensitive (uppercase .PDF)', async () => {
    const { err, accept } = await callFileFilter('CONTRACT.PDF');
    assert.strictEqual(err, null, 'expected no error for .PDF (uppercase)');
    assert.strictEqual(accept, true, 'expected accept=true for .PDF (uppercase)');
  });

  it('UTS-04 — Extension check is case-insensitive (mixed-case .Docx)', async () => {
    const { err, accept } = await callFileFilter('Agreement.Docx');
    assert.strictEqual(err, null, 'expected no error for .Docx (mixed-case)');
    assert.strictEqual(accept, true, 'expected accept=true for .Docx (mixed-case)');
  });

  it('UTS-05 — Unsupported extension .txt is rejected', async () => {
    const { err } = await callFileFilter('contract.txt');
    assert.ok(err instanceof Error, 'expected an Error for .txt');
    assert.strictEqual(err.code, 'INVALID_EXTENSION', 'expected code INVALID_EXTENSION for .txt');
  });

  it('UTS-06 — Unsupported extension .png is rejected', async () => {
    const { err } = await callFileFilter('scan.png');
    assert.ok(err instanceof Error, 'expected an Error for .png');
    assert.strictEqual(err.code, 'INVALID_EXTENSION', 'expected code INVALID_EXTENSION for .png');
  });

  it('UTS-07 — Unsupported extension .xlsx is rejected', async () => {
    const { err } = await callFileFilter('data.xlsx');
    assert.ok(err instanceof Error, 'expected an Error for .xlsx');
    assert.strictEqual(err.code, 'INVALID_EXTENSION', 'expected code INVALID_EXTENSION for .xlsx');
  });

  it('UTS-08 — File with no extension is rejected', async () => {
    const { err } = await callFileFilter('contract');
    assert.ok(err instanceof Error, 'expected an Error for a name with no extension');
    assert.strictEqual(err.code, 'INVALID_EXTENSION', 'expected code INVALID_EXTENSION for no extension');
  });

});

// ---------------------------------------------------------------------------
// B & C. Integration tests using the minimal Express app — UTS-09 to UTS-11
// ---------------------------------------------------------------------------

describe('B & C. multer limits + error handler — UTS-09, UTS-10, UTS-11', () => {

  before(async () => {
    const app = buildTestApp();

    // Suppress errorHandler's console.warn / console.error output so test
    // output stays clean.  We restore in after().
    /* eslint-disable no-console */
    console.warn = () => {};
    console.error = () => {};
    /* eslint-enable no-console */

    await new Promise((resolve) => {
      testServer = http.createServer(app);
      testServer.listen(0, '127.0.0.1', () => {
        testServerPort = testServer.address().port;
        resolve();
      });
    });
  });

  after(async () => {
    // Restore console methods.
    /* eslint-disable no-console */
    console.warn = process.stderr.write.bind(process.stderr);
    console.error = process.stderr.write.bind(process.stderr);
    /* eslint-enable no-console */

    await new Promise((resolve, reject) => {
      testServer.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('UTS-09 — File at exactly 10 MB is accepted (reaches handler)', async () => {
    const TEN_MB = 10 * 1024 * 1024;
    const fileContent = Buffer.alloc(TEN_MB, 0x41); // 10 485 760 bytes of 'A'

    const { status, body } = await sendMultipartRequest({
      filename: 'contract.pdf',
      fileContent,
    });

    // multer must NOT have emitted LIMIT_FILE_SIZE; the stubbed handler returns 200.
    assert.strictEqual(status, 200, `expected 200 for exactly 10 MB file; got ${status}`);
    assert.strictEqual(body.reached, true, 'expected stubbed handler to be reached');
  });

  it('UTS-10 — File exceeding 10 MB is rejected with HTTP 413', async () => {
    const OVER_TEN_MB = 10 * 1024 * 1024 + 1; // one byte over the limit
    const fileContent = Buffer.alloc(OVER_TEN_MB, 0x41);

    const { status, body } = await sendMultipartRequest({
      filename: 'contract.pdf',
      fileContent,
    });

    assert.strictEqual(status, 413, `expected 413 for file over 10 MB; got ${status}`);

    // Verify the structured error body (TASK-06 shape).
    assert.ok(body.error, 'expected body.error to be present');
    assert.strictEqual(body.error.code, 'FILE_TOO_LARGE',
      `expected code FILE_TOO_LARGE; got "${body.error.code}"`);
    assert.ok(
      typeof body.error.message === 'string' && body.error.message.length > 0,
      'expected a non-empty error message string',
    );
  });

  it('UTS-11 — HTTP 400 response shape for invalid extension (.txt)', async () => {
    const fileContent = Buffer.from('hello world', 'utf8');

    const { status, body } = await sendMultipartRequest({
      filename: 'contract.txt',
      fileContent,
    });

    assert.strictEqual(status, 400, `expected 400 for .txt file; got ${status}`);

    // Verify the structured error body (TASK-06 shape).
    assert.ok(body.error, 'expected body.error to be present');
    assert.strictEqual(body.error.code, 'INVALID_FILE_TYPE',
      `expected code INVALID_FILE_TYPE; got "${body.error.code}"`);
    assert.ok(
      typeof body.error.message === 'string' && body.error.message.length > 0,
      'expected a non-empty error message string',
    );
  });

});

// ---------------------------------------------------------------------------
// D. uploadHandler guard — UTS-12
// ---------------------------------------------------------------------------

describe('D. uploadHandler — missing-file guard', () => {

  it('UTS-12 — Handler returns HTTP 400 when req.file is absent', () => {
    let responseStatus = null;
    let responseBody = null;
    let nextCalled = false;

    // Stub req: req.file is deliberately absent (undefined).
    const req = { file: undefined };

    // Stub res: captures the status and json payload.
    const res = {
      status(code) {
        responseStatus = code;
        return this; // allow chaining: res.status(400).json(...)
      },
      json(body) {
        responseBody = body;
      },
    };

    // Stub next: should NOT be called when the guard fires.
    const next = () => { nextCalled = true; };

    uploadHandler(req, res, next);

    assert.strictEqual(responseStatus, 400, `expected status 400; got ${responseStatus}`);
    assert.ok(responseBody, 'expected a JSON response body');
    assert.ok(responseBody.error, 'expected body.error to be present');
    assert.strictEqual(nextCalled, false, 'expected next() NOT to be called by the guard');
  });

});
