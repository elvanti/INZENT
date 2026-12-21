import type { ReactNode } from 'react';
import { PageHeader } from '@inzent/ui';
import { SecurityPanel } from './components/SecurityPanel';

/** extra: 다른 feature 가 보탤 구역(소셜 로그인 연동 등, 조합은 app/routes 에서) */
export function SecurityPage({ extra }: { extra?: ReactNode }) {
  return (
    <>
      <PageHeader title="보안 설정" />
      <SecurityPanel extra={extra} />
    </>
  );
}
