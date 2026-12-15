// 프로필 사진 줄이기(브라우저 전용). 공개 사진이라 암호화하지 않고, 서버 한도(300KB) 안으로 긴 변 480px JPEG 로 만든다
const MAX_SIDE = 480;

export async function shrinkPhoto(file: File): Promise<{ mime: 'image/jpeg'; data: string }> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('JPEG·PNG·WebP 사진만 올릴 수 있습니다.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(new Error('사진을 줄이지 못했습니다.'))), 'image/jpeg', 0.85),
  );
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return { mime: 'image/jpeg', data: btoa(bin) };
}

/** 명함 링크 주소(이 출처의 /card/:slug) */
export const cardUrl = (slug: string) => `${location.origin}/card/${slug}`;
