const IMAGE_DATA_URL = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** 이미지 data URL 인지 확인한다. 밖에서 들어온 값(가져온 JSON 등)을 img src 에 넣기 전에 거른다. */
export function isImageDataUrl(s: unknown): s is string {
  return typeof s === 'string' && IMAGE_DATA_URL.test(s);
}
