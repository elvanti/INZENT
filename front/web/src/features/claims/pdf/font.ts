// 청구서 한글 글꼴(TrueType) 불러오기. 같은 출처 정적 자산(CSP connect-src 'self')이고 front/pdf가 쓰는 글자만 서브셋해 넣는다.
// 제품 글꼴 파일(Noto Sans KR 등, 수 MB)의 배포·캐시 정책은 N28·TASK-071b 범위라 저장소에 넣지 않았다 — 배포 때 이 경로에 둔다.
export const CLAIM_FONT_PATH = '/fonts/claim-ko.ttf';

export async function loadClaimFont(path: string = CLAIM_FONT_PATH): Promise<Uint8Array> {
  let r: Response;
  try {
    r = await fetch(path);
  } catch {
    r = new Response(null, { status: 503 });
  }
  if (!r.ok) throw new Error('청구서 글꼴을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  return new Uint8Array(await r.arrayBuffer());
}
