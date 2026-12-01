// 약관 본문 표시 규칙(순수 함수). 서버 본문은 문단을 줄바꿈으로 이은 평문이고 "## "로 시작하는 줄은 제목이다.
export type BodyBlock = { kind: 'heading' | 'paragraph'; text: string };

export function bodyBlocks(body: string): BodyBlock[] {
  return body
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (l.startsWith('## ') ? { kind: 'heading', text: l.slice(3) } : { kind: 'paragraph', text: l }));
}

/** 대외 표기 필수 안내(SPECS 대외 표기·D-024 키 분실 원칙). 약관 본문과 별개로 화면에 늘 보인다 */
export const SECURITY_LIMITS = [
  {
    title: '키 분실 시 민감정보 복구 불가',
    text: '주민등록번호·진단 내용·서명 같은 민감정보는 내 기기에서 암호화되어 운영사도 열 수 없습니다. 등록한 모든 기기의 키와 복구 수단을 잃으면 운영사도 복구할 수 없어 다시 입력해야 합니다.',
  },
  {
    title: '웹 코드 공급망 한계',
    text: '암호화는 브라우저가 내려받는 웹 코드가 수행합니다. 배포되는 웹 코드나 그 코드가 쓰는 외부 구성요소가 변조되면 암호화 전의 정보가 노출될 수 있고, 이 위험은 암호화만으로 없앨 수 없습니다.',
  },
] as const;

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' });
