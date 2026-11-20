/**
 * 보험사별 치과치료확인서 양식을 모아 둔 폴더 주소.
 * 기본값은 원본 프로토타입에 들어 있던 구글 드라이브 폴더다. 다른 위치를 쓰려면 .env.local 에
 * VITE_DENTAL_FORMS_URL 을 적는다(.env.* 는 저장소 .gitignore 대상).
 */
export const DENTAL_FORMS_FOLDER_URL: string =
  import.meta.env.VITE_DENTAL_FORMS_URL || 'https://drive.google.com/drive/folders/1MbpXJr5aL-pNFTy4W8NhhVdUj0nk-Mpz';
