import { PageHeader } from '@bozone/ui';
import { SecurityPanel } from './components/SecurityPanel';

export function SecurityPage() {
  return (
    <>
      <PageHeader title="보안 설정" />
      <SecurityPanel />
    </>
  );
}
