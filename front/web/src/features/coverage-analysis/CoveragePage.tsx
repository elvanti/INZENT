import { PageHeader } from '@inzent/ui';
import { CoveragePanel } from './components/CoveragePanel';

export function CoveragePage() {
  return (
    <>
      <PageHeader title="보장분석" />
      <CoveragePanel />
    </>
  );
}
