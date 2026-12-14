// 브라우저 전용(DOM): 복호화한 파일을 내려받는다. 화면에 직접 띄우지 않는다(같은 출처에서 열린 파일이 스크립트를 실행하지 못하게).
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
const REVOKE_DELAY_MS = 10_000;

/** 허용한 형식이 아니면 확장자 없는 일반 파일로 저장한다. 파일 이름에 고객 정보를 넣지 않는다 */
export function downloadFile(bytes: Uint8Array, mime: string, name: string): void {
  const ext = EXT[mime];
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: ext ? mime : 'application/octet-stream' }));
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = ext ? `${name}.${ext}` : name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  }
}

/** 글자를 클립보드에 복사한다. 클립보드를 못 쓰는 브라우저면 false */
export async function copyText(text: string): Promise<boolean> {
  if (!navigator.clipboard) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** 이 기기에서 만든 글 파일(엑셀 양식 CSV 등)을 내려받는다 */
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
