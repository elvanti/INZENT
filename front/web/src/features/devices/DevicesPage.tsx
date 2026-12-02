import { PageHeader } from '@bozone/ui';
import { DevicesPanel } from './components/DevicesPanel';

export function DevicesPage() {
  return (
    <>
      <PageHeader title="내 기기" />
      <DevicesPanel />
    </>
  );
}
