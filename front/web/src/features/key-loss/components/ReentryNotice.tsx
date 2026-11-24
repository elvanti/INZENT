import { Notice } from '@bozone/ui';
import { useListSensitiveReentriesQuery } from '../reentryApi';

const LABELS: Record<string, string> = {
  rrn_enc: '주민등록번호',
  medical_note_enc: '진료 메모',
  values_enc: '청구 민감 항목',
  account_enc: '계좌',
  policy_certificate: '보험 증권 파일',
  consent_evidence: '동의서 증빙 파일',
  claim_attachment: '청구 첨부 파일',
};

/**
 * 잃은 키로 암호화돼 있던 항목의 재입력 안내(FN-057, N31 (b) 지연 재수집). 새 값을 저장하면 서버가 닫는다.
 * 안내일 뿐이라 조회가 실패하면 아무것도 보이지 않는다. 기기 추가 때 건너뛴 키(D-055)면 다른 기기에서는 아직 열릴 수 있어 먼저 열어 보게 한다.
 * 파일(refId 있음)은 같은 자리에 새 파일을 올리면 닫힌다(지우거나 떼기만 하면 남는다).
 */
export function ReentryNotice({ entityType, entityId }: { entityType: 'customer' | 'claim'; entityId: string }) {
  const { currentData } = useListSensitiveReentriesQuery({ entityType, entityId });
  if (!currentData?.items.length) return null;
  const names = [...new Set(currentData.items.map((i) => LABELS[i.field] ?? '민감 항목'))].join(', ');
  return (
    <Notice tone="warning" role="status">
      다시 입력이 필요한 항목이 있습니다: {names}. 값을 열 수 있는 다른 기기가 없으면 새로 입력해 저장해 주세요.
      {currentData.items.some((i) => i.refId) ? ' 파일은 표시된 자리에서 다시 올려 주세요.' : null} 저장하면 이 안내가
      사라집니다.
    </Notice>
  );
}
