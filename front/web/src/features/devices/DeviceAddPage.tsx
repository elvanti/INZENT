import { PageHeader } from '@inzent/ui';
import { EnrollRequestView } from './components/EnrollRequestView';

export function DeviceAddPage() {
  return (
    <>
      <PageHeader title="기기 추가 요청" />
      <EnrollRequestView />
    </>
  );
}
