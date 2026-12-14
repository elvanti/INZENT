// 청구 화면의 브라우저 전용 도우미(모바일 포팅 때 이 파일만 바꾼다)
const REVOKE_DELAY_MS = 10_000;

/** 이 기기에서 만든 글 파일(청구내역 CSV)을 내려받는다 */
export function downloadText(text: string, name: string, mime = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  }
}
