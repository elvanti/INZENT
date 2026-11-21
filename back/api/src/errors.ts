// 오류 응답 규약: { error: { code, message, requestId, issues? } }.
// - 입력 검증 실패는 400 validation_failed, issues = [{ path, code }] — 입력 값 자체는 응답·로그에 넣지 않는다.
// - 5xx는 내부 메시지를 숨기고 internal_error. 4xx는 그 오류의 code·메시지(주민번호 모양은 가림).
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors, isResponseSerializationError } from 'fastify-type-provider-zod';
import { z } from 'zod';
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
  const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
  if (status >= 500) {
    // 원인 구분용: 응답은 internal_error로 가리되 로그에는 의도된 code·status를 평면 필드로 남긴다(메시지는 err 직렬화기가 마스킹).
    req.log.error({ err, status, ...(err.code && { errCode: err.code }) }, 'unhandled error');
    void reply.status(status).send(body(req, 'internal_error', '서버 오류가 발생했습니다.'));
    return;
  }
  void reply.status(status).send(body(req, err.code ?? 'bad_request', maskSensitiveText(err.message)));
}

export function notFoundHandler(req: FastifyRequest, reply: FastifyReply): void {
  void reply.status(404).send(body(req, 'not_found', '없는 경로입니다.'));
}
