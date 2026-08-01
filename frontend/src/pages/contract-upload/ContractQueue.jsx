/**
 * Copyright IBM Corp. 2025, 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

import {
  DataTable,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  InlineLoading,
  Tag,
} from '@carbon/react';

const TABLE_HEADERS = [
  { key: 'file_name', header: 'File name' },
  { key: 'upload_timestamp', header: 'Uploaded' },
  { key: 'status', header: 'Status' },
  { key: 'report', header: 'Report' },
];

/**
 * Formats an ISO 8601 timestamp to a human-readable string.
 * Falls back to the raw string if parsing fails.
 */
const formatTimestamp = (ts) => {
  try {
    return new Date(ts).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return ts;
  }
};

/**
 * Maps a contract status to a Carbon Tag type.
 * design.md §2.2 — UI consequences per status.
 */
const STATUS_TAG_TYPE = {
  Pending: 'gray',
  Processing: 'blue',
  Complete: 'green',
};

/**
 * ContractQueue — displays the list of uploaded contracts (TASK-FE-04 + TASK-FE-05).
 *
 * Each entry comes from the 201 POST /contracts response and is updated in place
 * when polling returns a new status.
 */
export const ContractQueue = ({ queue }) => {
  if (queue.length === 0) {
    return (
      <p className="cs--contract-queue__empty">
        No contracts uploaded yet. Use the form above to upload your first
        contract.
      </p>
    );
  }

  // DataTable expects rows with an `id` string field and cells keyed by header keys
  const rows = queue.map((entry) => ({
    id: String(entry.id),
    file_name: entry.file_name,
    upload_timestamp: formatTimestamp(entry.upload_timestamp),
    status: entry.status,
  }));

  return (
    <DataTable rows={rows} headers={TABLE_HEADERS}>
      {({ rows: tableRows, headers, getTableProps, getHeaderProps, getRowProps }) => (
        <TableContainer
          title="Contract queue"
          description="Contracts you have uploaded in this session"
          className="cs--contract-queue"
        >
          <Table {...getTableProps()} aria-label="Contract queue">
            <TableHead>
              <TableRow>
                {headers.map((header) => (
                  <TableHeader key={header.key} {...getHeaderProps({ header })}>
                    {header.header}
                  </TableHeader>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {tableRows.map((row) => {
                const originalEntry = queue.find(
                  (e) => String(e.id) === row.id,
                );
                const status = originalEntry?.status ?? 'Pending';
                const isComplete = status === 'Complete';
                const isProcessing = status === 'Processing';

                return (
                  <TableRow key={row.id} {...getRowProps({ row })}>
                    {row.cells.map((cell) => {
                      if (cell.info.header === 'status') {
                        return (
                          <TableCell key={cell.id}>
                            {isProcessing ? (
                              <InlineLoading
                                description="Processing…"
                                status="active"
                                aria-live="polite"
                              />
                            ) : (
                              <Tag type={STATUS_TAG_TYPE[status] ?? 'gray'}>
                                {status}
                              </Tag>
                            )}
                          </TableCell>
                        );
                      }

                      if (cell.info.header === 'report') {
                        return (
                          <TableCell key={cell.id}>
                            {isComplete ? (
                              /* Report link active only when Complete — design.md §2.2 */
                              <a
                                href={`/reports/${row.id}`}
                                className="cs--contract-queue__report-link"
                              >
                                View report
                              </a>
                            ) : (
                              <span className="cs--contract-queue__report-disabled">
                                —
                              </span>
                            )}
                          </TableCell>
                        );
                      }

                      return <TableCell key={cell.id}>{cell.value}</TableCell>;
                    })}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </DataTable>
  );
};
