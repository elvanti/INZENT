// 청구 PDF 조립용 엔드포인트(D-053 T2-4). 파일 암호문 받기만 주입한다(생성 downloadFileContent는 JSON 응답 처리라 바이너리를 못 받는다).
// 암호문을 base64url 문자열로 돌려준다: store 액션에 직렬화 불가 값(ArrayBuffer)을 넣지 않기 위해서다. 호출은 track:false(mutations에 남기지 않음).
// 평문은 이 파일을 지나가지 않는다(복호화는 flow가 keystore로 한다).
import { claimsApi } from '../api';

function b64url(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const claimPdfApi = claimsApi.injectEndpoints({
  endpoints: (build) => ({
    /** 파일 암호문(GET /v1/files/:id/content) → base64url. 오류 응답은 JSON 그대로(errorOf가 읽는다) */
    /** 보험사 원본 양식 PDF(GET /v1/claim-form-layouts/:id/pdf, 공개 서식) → base64url */
    fetchFormPdf: build.mutation<string, { id: string }>({
      query: ({ id }) => ({
        url: `/v1/claim-form-layouts/${id}/pdf`,
        method: 'GET',
        responseHandler: async (r) => (r.ok ? b64url(new Uint8Array(await r.arrayBuffer())) : r.json()),
      }),
    }),
    fetchFileCipher: build.mutation<string, { id: string }>({
      query: ({ id }) => ({
        url: `/v1/files/${id}/content`,
        method: 'GET',
        responseHandler: async (r) => (r.ok ? b64url(new Uint8Array(await r.arrayBuffer())) : r.json()),
      }),
    }),
  }),
});
