import { PageHeader } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="페이지를 찾을 수 없습니다" />
      <p className={page.muted}>주소를 확인해 주세요.</p>
    </>
  );
}
