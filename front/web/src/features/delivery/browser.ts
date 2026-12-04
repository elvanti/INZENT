// 브라우저 전용 저장·공유 도우미(DOM 사용, 이후 RN 포팅 때 이 파일만 바꾼다).
// PDF 평문은 메모리 Blob URL로만 쓰고 사용 후 revoke한다. localStorage·IndexedDB·서버 전송은 없다.

const REVOKE_DELAY_MS = 10_000;

/** 파일로 내려받는다(a[download]). 브라우저가 내려받기를 시작할 시간을 주고 Blob URL을 해제한다 */
export function downloadPdf(bytes: Uint8Array, fileName: string): void {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: 'application/pdf' }));
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  }
}

/** Web Share API가 있는 환경인지(이 PDF를 실제로 공유할 수 있는지는 sharePdf가 canShare로 판단) */
export function canSharePdf(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function'
  );
}

export type ShareResult = 'shared' | 'cancelled' | 'unsupported';

/** text 는 받는 앱에 같이 넘긴다(팩스 앱은 이것을 받는 번호 칸에 채우기도 한다) */
export async function sharePdf(
  bytes: Uint8Array,
  fileName: string,
  title: string,
  text?: string,
): Promise<ShareResult> {
  const file = new File([bytes.slice().buffer], fileName, { type: 'application/pdf' });
  if (!canSharePdf() || !navigator.canShare({ files: [file] })) return 'unsupported';
  try {
    await navigator.share(text ? { files: [file], title, text } : { files: [file], title });
    return 'shared';
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    return 'unsupported';
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
