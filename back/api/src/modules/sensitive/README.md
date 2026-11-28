# modules/sensitive

민감 경로(D-060 ③, 경계 R9). 평문을 만드는 코드는 이 모듈 하나다(`service.ts`). bz_crypto 풀도 이 모듈 안에서만 쓴다.
`envelope.ts`(봉투 형식)·`key-store.ts`(테넌트 키 행)·`keyring.ts`(키 캐시)는 내부이며, 밖에서는 `index.ts`만 import 한다.
crypto-core `decryptField` import 는 lint(`bozone/r9-decrypt-field`)가 이 모듈과 옛 브라우저 경로 허용 목록으로 한정한다.
