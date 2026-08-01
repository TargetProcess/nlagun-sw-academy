/**
 * Copyright IBM Corp. 2025, 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { useState } from 'react';
import { Grid, Column } from '@carbon/react';
import { PageLayout } from '../../layouts/page-layout';
import { Footer } from '../../components/footer/Footer';
import { UploadForm } from './UploadForm';
import { ContractQueue } from './ContractQueue';

const ContractUpload = () => {
  const [queue, setQueue] = useState([]);

  const handleUploadSuccess = (entry) => {
    setQueue((prev) => [entry, ...prev]);
  };

  const handleStatusUpdate = (id, status) => {
    setQueue((prev) =>
      prev.map((entry) => (entry.id === id ? { ...entry, status } : entry)),
    );
  };

  return (
    <PageLayout className="cs--contract-upload">
      <Grid className="cs--contract-upload__grid">
        <Column sm={4} md={8} lg={8}>
          <UploadForm
            onUploadSuccess={handleUploadSuccess}
            onStatusUpdate={handleStatusUpdate}
          />
        </Column>
      </Grid>
      <ContractQueue queue={queue} />
      <Footer />
    </PageLayout>
  );
};

export default ContractUpload;
