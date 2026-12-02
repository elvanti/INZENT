// 청구서 한글 글꼴(TrueType) 불러오기. 같은 출처 정적 자산(CSP connect-src 'self')이고 front/pdf가 쓰는 글자만 서브셋해 넣는다.
// 글꼴 파일: front/web/public/fonts/claim-ko.ttf = 나눔고딕 Regular(OFL, 라이선스 claim-ko.OFL.txt). PWA 사전 캐시 대상이 아니라 처음 쓸 때 받는다.
const CLAIM_FONT_PATH = '/fonts/claim-ko.ttf';

const FAILED = '청구서 글꼴을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.';

/** TrueType(glyf) 첫 4바이트: 00 01 00 00 또는 'true'. CFF(OTTO)는 front/pdf 가 못 쓴다 */
const isTrueType = (b: Uint8Array) =>
  b.length > 12 &&
  ((b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0) ||
    (b[0] === 0x74 && b[1] === 0x72 && b[2] === 0x75 && b[3] === 0x65));

export async function loadClaimFont(path: string = CLAIM_FONT_PATH): Promise<Uint8Array> {
  let r: Response;
  try {
    r = await fetch(path);
  } catch {
    r = new Response(null, { status: 503 });
  }
  if (!r.ok) throw new Error(FAILED);
  // 머리를 받은 뒤 본문 읽기가 끊겨도 같은 안내(다시 시도)
  let buf: ArrayBuffer;
  try {
    buf = await r.arrayBuffer();
  } catch {
    throw new Error(FAILED);
  }
  const bytes = new Uint8Array(buf);
  // 파일이 없을 때 SPA 대체 응답(index.html, 200)이 오는 서버가 있다 — 글꼴이 아니면 같은 안내
  if (!isTrueType(bytes)) throw new Error(FAILED);
  return bytes;
}
