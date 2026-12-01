// 요청 로그 규칙(stack-proposal §로깅: pino + redact + 허용 목록 직렬화, 본문 로깅 금지).
// - 요청·응답은 허용 목록 필드만(id·method·경로·상태). 헤더·쿼리 문자열·본문은 아예 남기지 않는다.
// - redact는 이중 안전장치(나중에 누가 헤더를 로그에 넣어도 authorization·cookie는 가린다).
// - 경로·오류 메시지의 주민등록번호 모양 숫자는 가린다.
import type { FastifyBaseLogger, FastifyServerOptions } from 'fastify';

/** 주민등록번호 모양(앞 6 + 뒤 7, 하이픈·공백 선택). 뒤 첫 자리는 1~8. */
const RRN_LIKE = /(?<!\d)\d{6}[-\s]?[1-8]\d{6}(?!\d)/g;

export function maskSensitiveText(s: string): string {
  return s.replace(RRN_LIKE, '******-*******');
}

/** 쿼리 문자열은 이름·전화번호가 들어올 수 있어 버린다. 경로의 주민번호 모양은 가린다. */
export function loggablePath(url: string): string {
  const q = url.indexOf('?');
  return maskSensitiveText(q === -1 ? url : `${url.slice(0, q)}?[omitted]`);
}

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
];

type LoggerOptions = Exclude<FastifyServerOptions['logger'], boolean | undefined | FastifyBaseLogger>;

export function loggerOptions(opts: { level?: string; stream?: NodeJS.WritableStream } = {}): LoggerOptions {
  return {
    level: opts.level ?? 'info',
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    serializers: {
      req: (req: { id?: string; method?: string; url?: string }) => ({
        id: req.id,
        method: req.method,
        path: loggablePath(req.url ?? ''),
      }),
      res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
      err: (err: Error & { code?: string; statusCode?: number }) => ({
        type: err.name,
        code: err.code,
        statusCode: err.statusCode,
        message: maskSensitiveText(err.message ?? ''),
      }),
    },
    ...(opts.stream && { stream: opts.stream }),
  } as unknown as LoggerOptions;
}
