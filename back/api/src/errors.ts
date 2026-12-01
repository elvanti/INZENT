// 오류 응답 규약: { error: { code, message, requestId, issues? } }.
// - 입력 검증 실패는 400 validation_failed, issues = [{ path, code }] — 입력 값 자체는 응답·로그에 넣지 않는다.
// - 5xx는 내부 메시지를 숨기고 internal_error. 4xx는 그 오류의 code·메시지(주민번호 모양은 가림).
// - DB 교착(40P01)·직렬화 실패(40001)는 503 retry(트랜잭션은 롤백됨, 재시도는 클라이언트).
// - 5xx 로그에는 쿼리 바인드 값을 남기지 않는다(drizzle DrizzleQueryError 메시지의 'params:' 이후를 버림).
// - 키 분실 선언 유예·파기 중 DB 거부(0017 P0001 'under loss declaration')는 경로가 매핑하지 않았어도 423 keys_loss_pending.
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors, isResponseSerializationError } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { keysLossPending } from './keys.js';
import { maskSensitiveText } from './logging.js';

export const ErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    issues: z.array(z.object({ path: z.string(), code: z.string() })).optional(),
  }),
});
export type ErrorBody = z.infer<typeof ErrorBodySchema>;

const body = (
  req: FastifyRequest,
  code: string,
  message: string,
  issues?: ErrorBody['error']['issues'],
): ErrorBody => ({
  error: { code, message, requestId: req.id, ...(issues && { issues }) },
});

const RETRYABLE_PG = new Set(['40P01', '40001']);
const pgCode = (err: unknown) => {
  const e = err as { code?: unknown; cause?: { code?: unknown } };
  return [e.cause?.code, e.code].find((c): c is string => typeof c === 'string' && RETRYABLE_PG.has(c));
};

/** 로그용 오류 사본: 이름·code·status·메시지만, 메시지의 쿼리 파라미터(바인드 값) 부분은 버린다(전 경로 공통) */
const loggableErr = (err: FastifyError) => ({
  name: err.name,
  code: err.code,
  statusCode: err.statusCode,
  message: String(err.message ?? '').replace(/\nparams: [\s\S]*$/, '\nparams: [omitted]'),
});

export function errorHandler(err: FastifyError, req: FastifyRequest, reply: FastifyReply): void {
  if (hasZodFastifySchemaValidationErrors(err)) {
    const issues = err.validation.map((v) => ({
      path: [
        err.validationContext,
        ...String(v.instancePath ?? '')
          .split('/')
          .filter(Boolean),
      ]
        .filter(Boolean)
        .join('.'),
      code: String(
        v.params?.issue && typeof v.params.issue === 'object' && 'code' in v.params.issue
          ? v.params.issue.code
          : v.keyword,
      ),
    }));
    req.log.info(
      { err: { name: 'ValidationError', message: 'request validation failed' }, issues },
      'validation failed',
    );
    void reply.status(400).send(body(req, 'validation_failed', '요청 형식이 올바르지 않습니다.', issues));
    return;
  }
  if (isResponseSerializationError(err)) {
    req.log.error(
      { err: { name: 'ResponseSerializationError', message: `${err.method} ${err.url}` } },
      'response schema mismatch',
    );
    void reply.status(500).send(body(req, 'internal_error', '서버 오류가 발생했습니다.'));
    return;
  }
  const c = (err as { cause?: { code?: unknown; message?: unknown } }).cause;
  if (c?.code === 'P0001' && typeof c.message === 'string' && c.message.includes('under loss declaration')) {
    const e = keysLossPending();
    void reply.status(e.statusCode).send(body(req, e.code, e.message));
    return;
  }
  const retryCode = pgCode(err);
  if (retryCode) {
    req.log.warn({ err: loggableErr(err), status: 503, pgCode: retryCode }, 'db retryable conflict');
    void reply.header('retry-after', '1');
    void reply.status(503).send(body(req, 'retry', '요청이 다른 작업과 겹쳤습니다. 잠시 후 다시 시도해 주세요.'));
    return;
  }
  const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
  if (status >= 500) {
    // 원인 구분용: 응답은 internal_error로 가리되 로그에는 의도된 code·status를 평면 필드로 남긴다(메시지는 err 직렬화기가 마스킹).
    req.log.error({ err: loggableErr(err), status, ...(err.code && { errCode: err.code }) }, 'unhandled error');
    void reply.status(status).send(body(req, 'internal_error', '서버 오류가 발생했습니다.'));
    return;
  }
  void reply.status(status).send(body(req, err.code ?? 'bad_request', maskSensitiveText(err.message)));
}

export function notFoundHandler(req: FastifyRequest, reply: FastifyReply): void {
  void reply.status(404).send(body(req, 'not_found', '없는 경로입니다.'));
}
