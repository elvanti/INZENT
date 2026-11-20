// 샘플 양식 좌표표 (pdf-lib 좌표계: 원점 좌하단, 단위 pt, A4 = 595.28 x 841.89).
// 실제 보험사 양식에서는 이 표를 양식별로 수작업 측정해 템플릿 정의로 둔다.
export const PAGE = { width: 595.28, height: 841.89 };

export const TEXT_FIELDS = [
  { key: 'name',    label: '성명',         x: 150, y: 730, w: 180, h: 28 },
  { key: 'rrn',     label: '주민등록번호', x: 150, y: 694, w: 180, h: 28 },
  { key: 'phone',   label: '연락처',       x: 150, y: 658, w: 180, h: 28 },
  { key: 'address', label: '주소',         x: 150, y: 622, w: 395, h: 28 },
  { key: 'accident', label: '사고내용',    x: 150, y: 520, w: 395, h: 90, multiline: true },
  { key: 'account', label: '수령계좌',     x: 150, y: 484, w: 395, h: 28 },
];

export const CHECKBOXES = [
  { key: 'consentPersonal',  label: '개인정보 수집·이용 동의', x: 150, y: 440, size: 16 },
  { key: 'consentSensitive', label: '민감정보 수집·이용 동의', x: 150, y: 410, size: 16 },
  { key: 'consentThirdParty', label: '제3자 제공 동의 (미체크 대조용)', x: 150, y: 380, size: 16 },
];

export const SIGNATURE = { label: '서명', x: 150, y: 270, w: 200, h: 80 };

export const DUMMY = {
  name: '김가나다',
  rrn: '900101-1234567',
  phone: '010-0000-0000',
  address: '서울특별시 가나구 다라로 123, 마바사아파트 101동 1203호',
  accident: '2026년 1월 1일 가상의 사고로 인한 통원 치료. 진단명 및 치료 내용은 모두 더미 값이며 실제 개인정보가 아닙니다. 똠방각하 뷁 쒦 (희귀 음절 테스트)',
  account: '가나은행 000-00-000000 예금주 김가나다',
};
