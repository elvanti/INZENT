// 청구서에 함께 찍히는 필수 동의 항목.
// 문구와 법적 근거는 원본 프로토타입의 초안이다. 실제 사용 전에 보험사 양식·준법 검토로 확정해야 한다.
export interface ConsentClause {
  id: string;
  title: string;
  summary: string;
  legalBasis: string;
}

export const MANDATORY_CONSENTS: ConsentClause[] = [
  {
    id: 'consent_collect_use',
    title: '소비자 권익보호 및 개인(신용)정보 수집·이용 동의',
    summary: '보험금 지급심사·보험사고 조사·민원처리 목적의 성명, 연락처, 계좌번호 등 수집·이용',
    legalBasis: '신용정보법 제15조, 개인정보보호법 제15조',
  },
  {
    id: 'consent_sensitive',
    title: '민감정보(질병·상해·치과 진료기록) 및 고유식별정보(주민등록번호) 처리 동의',
    summary: '진단명, 치과치료확인서 내역, 사고경위 및 법령상 보험금 지급 처리를 위한 고유식별정보 처리',
    legalBasis: '개인정보보호법 제23조·제24조, 보험업법 시행령 제102조',
  },
  {
    id: 'consent_inquiry',
    title: '개인(신용)정보 조회 동의',
    summary: '신용정보집중기관(한국신용정보원)을 통한 보험계약 및 보험금 청구이력 조회',
    legalBasis: '신용정보법 제32조 제2항',
  },
  {
    id: 'consent_provide',
    title: '개인(신용)정보 제3자 제공 동의',
    summary: '의료기관(치과의원 포함), 손해사정법인, 재보험사, 한국신용정보원 등 심사에 필요한 최소 범위 제공',
    legalBasis: '개인정보보호법 제17조, 신용정보법 제32조 제1항',
  },
];
