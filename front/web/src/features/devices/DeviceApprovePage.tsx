import { PageHeader } from '@yuzu/ui';
import { EnrollApproveView } from './components/EnrollApproveView';

export function DeviceApprovePage() {
  return (
    <>
      <PageHeader title="새 기기 승인" />
      <EnrollApproveView />
    </>
  );
}
