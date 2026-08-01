/**
 * Copyright IBM Corp. 2025, 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { useRef, useState } from 'react';
import {
  Button,
  FileUploader,
  Form,
  FormGroup,
  InlineNotification,
  Stack,
} from '@carbon/react';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const ALLOWED_EXTENSIONS = ['pdf', 'docx'];

/**
 * Derives the file extension (lower-cased) from a filename.
 * Uses the name property of the File object — not the MIME type.
 */
const getExtension = (filename) => {
  const parts = filename.split('.');
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : '';
};

/**
 * UploadForm — TASK-FE-02 + TASK-FE-03 + TASK-FE-04
 *
 * Renders a single-file upload form with:
 *  - client-side format validation (V-1)
 *  - client-side size validation (V-2)
 *  - disabled submit when no valid file is selected (V-3)
 *  - multipart POST /contracts on submit
 *  - inline error display for all failure paths
 */
export const UploadForm = ({ onUploadSuccess, onStatusUpdate }) => {
  const [selectedFile, setSelectedFile] = useState(null);
  const [validationError, setValidationError] = useState(null);
  const [submitError, setSubmitError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileUploaderRef = useRef(null);

  // TASK-FE-03: validate on file selection
  const handleFileChange = (evt) => {
    setSubmitError(null);

    const files = evt.target.files;
    if (!files || files.length === 0) {
      setSelectedFile(null);
      setValidationError(null);
      return;
    }

    const file = files[0];

    // V-1: format check first
    const ext = getExtension(file.name);
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setValidationError(
        `Unsupported file type ".${ext || '?'}". Only PDF and DOCX files are accepted.`,
      );
      setSelectedFile(null);
      return;
    }

    // V-2: size check
    if (file.size > MAX_FILE_SIZE) {
      setValidationError(
        'You have reach file limit, only files lower or equal to 10MB supported',
      );
      setSelectedFile(null);
      return;
    }

    // All checks passed
    setValidationError(null);
    setSelectedFile(file);
  };

  // TASK-FE-04: submit the valid file
  const handleSubmit = async (evt) => {
    evt.preventDefault();

    if (!selectedFile || isSubmitting) return;

    setIsSubmitting(true);
    setSubmitError(null);

    const body = new FormData();
    // Field key must be "file" — matches the multer upload.single('file') in TASK-04
    body.append('file', selectedFile);

    try {
      const response = await fetch('/contracts', {
        method: 'POST',
        // Do NOT set Content-Type — browser sets multipart/form-data with boundary automatically
        body,
      });

      if (response.status === 201) {
        const data = await response.json();
        // TASK-FE-04: add queue entry from the 201 body fields by their exact names
        onUploadSuccess({
          id: data.id,
          file_name: data.file_name,
          upload_timestamp: data.upload_timestamp,
          status: data.status,
        });

        // TASK-FE-05: start polling for this contract
        startPolling(data.id, onStatusUpdate);

        // Reset form after successful upload
        setSelectedFile(null);
        setValidationError(null);
        // Clear the FileUploader's internal file list
        if (fileUploaderRef.current) {
          fileUploaderRef.current.clearFiles();
        }
      } else {
        const err = await response.json().catch(() => ({}));
        const msg =
          err?.error?.message ||
          `Upload failed with status ${response.status}. Please try again.`;
        setSubmitError(msg);
      }
    } catch {
      setSubmitError(
        'A network error occurred. Check your connection and try again.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Form
      aria-label="Upload contract"
      onSubmit={handleSubmit}
      className="cs--upload-form"
    >
      <Stack gap={6}>
        <h2 className="cs--upload-form__heading">Upload a contract</h2>

        <FormGroup legendText="Select file">
          <FileUploader
            ref={fileUploaderRef}
            id="contract-file-input"
            labelTitle="Contract file"
            labelDescription="Accepted formats: PDF, DOCX · Maximum size: 10 MB"
            buttonLabel="Select file"
            buttonKind="tertiary"
            size="md"
            filenameStatus="edit"
            accept={['.pdf', '.docx']}
            multiple={false}
            disabled={isSubmitting}
            iconDescription="Remove selected file"
            name="file"
            onChange={handleFileChange}
          />
        </FormGroup>

        {/* V-1 / V-2 inline errors — TASK-FE-03 */}
        {validationError && (
          <InlineNotification
            kind="error"
            title="File rejected"
            subtitle={validationError}
            lowContrast
            hideCloseButton
            role="alert"
          />
        )}

        {/* Server / network error — TASK-FE-04 */}
        {submitError && (
          <InlineNotification
            kind="error"
            title="Upload failed"
            subtitle={submitError}
            lowContrast
            hideCloseButton
            role="alert"
          />
        )}

        <Button
          type="submit"
          kind="primary"
          disabled={!selectedFile || isSubmitting}
        >
          {isSubmitting ? 'Uploading…' : 'Upload contract'}
        </Button>
      </Stack>
    </Form>
  );
};

// TASK-FE-05: 500 ms polling — starts after a successful upload
export function startPolling(contractId, onStatusUpdate) {
  const intervalId = setInterval(async () => {
    try {
      const response = await fetch(`/contracts/${contractId}`);
      if (!response.ok) return;

      const data = await response.json();
      const status = data.status;

      onStatusUpdate(contractId, status);

      // Stop polling once Complete (or unknown terminal state)
      if (status === 'Complete') {
        clearInterval(intervalId);
      }
    } catch {
      // Network errors during polling are silently ignored;
      // the interval will retry on the next tick.
    }
  }, 500);

  return intervalId;
}
