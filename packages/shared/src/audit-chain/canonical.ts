// audit.append(plan/schema.md §3)이 해시하는 문자열을 바이트 단위로 재현한다.
// 근거 골든: test/fixtures/audit-chain-golden.json (PGlite = PostgreSQL 16 wasm로 같은 SQL 식을 실행).
// 정확히 재현할 수 없는 값은 근사하지 않고 오류를 던진다(검증 잡이 거짓 경보를 내거나 변조를 놓치지 않게).

export type AuditJson = null | boolean | number | string | AuditJson[] | { [key: string]: AuditJson };

export class AuditCanonicalError extends Error {
  constructor(
    readonly code:
      'unsupported_meta' | 'bad_ip' | 'bad_time' | 'bad_uuid' | 'bad_hex' | 'bad_seq' | 'bad_actor' | 'bad_version',
    detail: string,
  ) {
    super(`${code}: ${detail}`);
    this.name = 'AuditCanonicalError';
  }
}

const Encoder = (globalThis as unknown as { TextEncoder: new () => { encode(s: string): Uint8Array } }).TextEncoder;
const utf8 = (s: string) => new Encoder().encode(s);
function compareBytes(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length) return a.length - b.length;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

function pgJsonString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\b') out += '\\b';
    else if (ch === '\f') out += '\\f';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (c < 0x20) out += `\\u${c.toString(16).padStart(4, '0')}`;
    else out += ch;
  }
  return `${out}"`;
}

/** PostgreSQL `jsonb::text`. 키는 UTF-8 바이트 길이 → 바이트 순, 구분자 ", " · ": ". 숫자는 안전 정수만. */
export function pgJsonbText(v: AuditJson): string {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new AuditCanonicalError('unsupported_meta', `정수가 아닌 숫자 ${v}`);
    return String(v === 0 ? 0 : v);
  }
  if (typeof v === 'string') return pgJsonString(v);
  if (Array.isArray(v)) return `[${v.map(pgJsonbText).join(', ')}]`;
  if (typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    const keys = Object.keys(v).sort((a, b) => compareBytes(utf8(a), utf8(b)));
    return `{${keys.map((k) => `${pgJsonString(k)}: ${pgJsonbText(v[k] as AuditJson)}`).join(', ')}}`;
  }
  throw new AuditCanonicalError('unsupported_meta', `JSON으로 표현할 수 없는 값 ${String(v)}`);
}

function ipv4Bytes(s: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const parts = m.slice(1).map((p) => (p.length > 1 && p.startsWith('0') ? NaN : Number(p)));
  return parts.every((n) => n <= 255) ? parts : null;
}

/** PostgreSQL `host(inet)`. IPv4는 그대로, IPv6은 소문자·가장 긴(2칸 이상) 0 구간 압축(동률이면 앞), IPv4 매핑 유지. */
export function pgInetHost(input: string): string {
  const s = input.trim().replace(/\/\d{1,3}$/, '');
  const v4 = ipv4Bytes(s);
  if (v4) return v4.join('.');
  if (!/^[0-9a-fA-F:.]+$/.test(s) || s.split('::').length > 2) throw new AuditCanonicalError('bad_ip', input);
  let tail: number[] = [];
  let body = s;
  const lastColon = s.lastIndexOf(':');
  if (s.slice(lastColon + 1).includes('.')) {
    const b = ipv4Bytes(s.slice(lastColon + 1));
    if (!b) throw new AuditCanonicalError('bad_ip', input);
    tail = [(b[0]! << 8) | b[1]!, (b[2]! << 8) | b[3]!];
    // 끝의 IPv4 두 칸을 떼어 낸 앞부분('::'로 끝나면 그 '::'는 남긴다)
    body = s.slice(0, lastColon + 1).endsWith('::') ? s.slice(0, lastColon + 1) : s.slice(0, lastColon);
  }
  const parse = (part: string) =>
    part === '' ? [] : part.split(':').map((g) => (/^[0-9a-fA-F]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  const want = 8 - tail.length;
  let words: number[];
  if (body.includes('::')) {
    const [l, r] = body.split('::') as [string, string];
    const left = parse(l);
    const right = parse(r);
    const fill = want - left.length - right.length;
    if (fill < 1) throw new AuditCanonicalError('bad_ip', input);
    words = [...left, ...Array<number>(fill).fill(0), ...right];
  } else {
    words = parse(body);
  }
  words = [...words, ...tail];
  if (words.length !== 8 || words.some((w) => Number.isNaN(w))) throw new AuditCanonicalError('bad_ip', input);

  // 가장 긴 0 구간(2칸 이상, 동률이면 앞)
  let best = { base: -1, len: 0 };
  for (let i = 0; i < 8;) {
    if (words[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && words[j] === 0) j++;
    if (j - i > best.len) best = { base: i, len: j - i };
    i = j;
  }
  if (best.len < 2) best = { base: -1, len: 0 };
  // IPv4 내장 표기(BSD inet_ntop6): 앞 6칸이 0이거나, 앞 5칸이 0이고 6번째가 ffff
  const embed = best.base === 0 && (best.len === 6 || (best.len === 5 && words[5] === 0xffff));
  let out = '';
  for (let i = 0; i < 8; i++) {
    if (best.base >= 0 && i >= best.base && i < best.base + best.len) {
      if (i === best.base) out += ':';
      continue;
    }
    if (i > 0) out += ':';
    if (embed && i === 6) {
      out += `${words[6]! >> 8}.${words[6]! & 255}.${words[7]! >> 8}.${words[7]! & 255}`;
      break;
    }
    out += words[i]!.toString(16);
  }
  if (best.base >= 0 && best.base + best.len === 8) out += ':';
  return out;
}

const TS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/;

/** PostgreSQL `to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')`. 오프셋 필수, 마이크로초 반올림. */
export function pgTimestampUs(input: string): string {
  const m = TS_RE.exec(input);
  if (!m) throw new AuditCanonicalError('bad_time', input);
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d ||
    h > 23 ||
    mi > 59 ||
    s > 59
  ) {
    throw new AuditCanonicalError('bad_time', input);
  }
  // 7자리 이상은 PG가 double rint(짝수 반올림 + 부동소수 오차)로 처리해 정확히 재현할 수 없으므로 거부한다.
  if ((m[7] ?? '').length > 6) throw new AuditCanonicalError('bad_time', `소수 초는 6자리까지: ${input}`);
  const micros = BigInt((m[7] ?? '').padEnd(6, '0'));
  let offsetMin = 0;
  if (m[8] !== 'Z') {
    const [oh, om] = m[8]!.slice(1).split(':').map(Number) as [number, number];
    if (oh > 23 || om > 59) throw new AuditCanonicalError('bad_time', input);
    offsetMin = (m[8]!.startsWith('-') ? -1 : 1) * (oh * 60 + om);
  }
  const baseMs = BigInt(Date.UTC(y, mo - 1, d, h, mi, s)) - BigInt(offsetMin) * 60_000n;
  const total = baseMs * 1000n + micros;
  // 1970년 이전(음수)도 맞게: 초는 내림, 마이크로초는 0 이상 나머지
  const secs = total >= 0n ? total / 1_000_000n : -((-total + 999_999n) / 1_000_000n);
  const rest = total - secs * 1_000_000n;
  const iso = new Date(Number(secs) * 1000).toISOString();
  return `${iso.slice(0, 19)}.${rest.toString().padStart(6, '0')}`;
}

export const AUDIT_ACTOR_TYPES = ['user', 'operator', 'system', 'customer_link'] as const;

/** 지원하는 해시 정규화 버전(D-032). v1(concat_ws)은 운영 데이터 없이 폐기됐다. */
export const AUDIT_HASH_VERSIONS = [2] as const;
export type AuditHashVersion = (typeof AUDIT_HASH_VERSIONS)[number];

/** audit.audit_log 한 행의 해시 대상 칸. */
export interface AuditRowFields {
  chainId: string;
  chainSeq: number;
  tenantId: string | null;
  actorType: (typeof AUDIT_ACTOR_TYPES)[number];
  actorId: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  field: string | null;
  purpose: string | null;
  requestId: string | null;
  ip: string | null;
  userAgent: string | null;
  /** credential_id(bytea)의 16진수. 빈 bytea = '' */
  credentialIdHex: string | null;
  /** NULL이면 '{}'(COALESCE) */
  meta: { [key: string]: AuditJson } | null;
  /**
   * DB에서 읽은 `meta::text` 원문. 있으면 meta 대신 그대로 쓴다(권장: 드라이버가 1.0을 1로 바꾸는 등
   * JS 값으로는 PG 표기를 되살릴 수 없는 경우가 있음). 없으면 pgJsonbText(meta).
   */
  metaText?: string | null;
  /** 오프셋 포함 ISO(마이크로초까지) */
  at: string;
  /** audit_log.hash_version. 생략 = 2. 지원하지 않는 버전은 bad_version(근사 금지). */
  hashVersion?: number;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
function uuid(v: string | null, what: string): string | null {
  if (v === null) return null;
  if (!UUID_RE.test(v)) throw new AuditCanonicalError('bad_uuid', `${what}: ${v}`);
  return v.toLowerCase();
}

/**
 * audit.append v2(D-032)가 해시하는 `jsonb_build_array(2, chain, seq, tenant, …, meta, at)::text`.
 * NULL은 `null`로 자리를 지키고 문자열은 JSON 이스케이프되므로, 칸 이동(field↔purpose)·구분자 주입이 해시에 드러난다.
 * 첫 원소 = hash_version(버전도 해시에 묶임).
 */
export function auditCanonicalText(f: AuditRowFields): string {
  const version = f.hashVersion ?? 2;
  if (!(AUDIT_HASH_VERSIONS as readonly number[]).includes(version))
    throw new AuditCanonicalError('bad_version', String(f.hashVersion));
  if (!Number.isSafeInteger(f.chainSeq) || f.chainSeq < 1) throw new AuditCanonicalError('bad_seq', String(f.chainSeq));
  if (!(AUDIT_ACTOR_TYPES as readonly string[]).includes(f.actorType))
    throw new AuditCanonicalError('bad_actor', f.actorType);
  if (f.credentialIdHex !== null && !/^([0-9a-fA-F]{2})*$/.test(f.credentialIdHex))
    throw new AuditCanonicalError('bad_hex', f.credentialIdHex);
  const str = (v: string | null) => (v === null ? 'null' : pgJsonString(v));
  const parts: string[] = [
    String(version),
    str(uuid(f.chainId, 'chainId')),
    String(f.chainSeq),
    str(uuid(f.tenantId, 'tenantId')),
    str(f.actorType),
    str(uuid(f.actorId, 'actorId')),
    str(f.action),
    str(f.entityType),
    str(uuid(f.entityId, 'entityId')),
    str(f.field),
    str(f.purpose),
    str(uuid(f.requestId, 'requestId')),
    str(f.ip === null ? null : pgInetHost(f.ip)),
    str(f.userAgent),
    str(f.credentialIdHex === null ? null : f.credentialIdHex.toLowerCase()),
    typeof f.metaText === 'string' ? f.metaText : pgJsonbText(f.meta ?? {}),
    str(pgTimestampUs(f.at)),
  ];
  return `[${parts.join(', ')}]`;
}
