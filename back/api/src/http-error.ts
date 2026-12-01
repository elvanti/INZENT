// 경로가 던지는 HTTP 오류(상태·code·메시지). 응답 변환은 errors.ts의 errorHandler가 한다.
// plugins/auth.ts에 있던 것을 옮겼다(REFACTOR_PLAN §R30 "HttpError 위치"). keys.ts → errors.ts 순환을 피하려고 별도 파일로 둔다.
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
