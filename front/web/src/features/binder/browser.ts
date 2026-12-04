// 브라우저 전용 도우미(모바일 포팅 때 이 파일만 바꾼다)

/** 인쇄 창을 연다. 화면 CSS(@media print)가 속지만 남긴다 */
export function printBinder(): void {
  window.print();
}

/** 고른 사진을 data URL 로 읽는다(속지 상태가 data URL 로 사진을 담는다) */
export function readImageDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('사진을 읽지 못했습니다.'));
    r.readAsDataURL(file);
  });
}
