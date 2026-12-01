// OpenAPI 파괴 변경 검사(E6). 커밋된 스냅숏(openapi.json)과 새로 생성한 문서를 비교해 기존 클라이언트를 깨는 변경을 찾는다.
// 파괴로 보는 것: 작업(경로·메서드) 삭제, 응답 상태 삭제, 응답 필드 삭제·필수 해제·타입 변경,
// 요청에 새 필수 매개변수·필수 본문 필드 추가, 요청 필드 타입 변경. 그 외(추가)는 비파괴.

type Json = Record<string, unknown>;
const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'options', 'head'] as const;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});

function typeOf(s: Json): string {
  if (s.type !== undefined) return JSON.stringify(s.type);
  if (s.const !== undefined) return `const:${JSON.stringify(s.const)}`;
  if (s.enum !== undefined) return `enum:${JSON.stringify(s.enum)}`;
  for (const k of ['anyOf', 'oneOf', 'allOf']) if (s[k]) return k;
  return 'any';
}

/** 응답 쪽: 옛 필드가 사라지거나·필수가 풀리거나·타입이 바뀌면 파괴. */
function responseSchema(oldS: Json, newS: Json, at: string, out: string[]): void {
  if (typeOf(oldS) !== typeOf(newS)) {
    out.push(`${at}: 응답 타입 변경 ${typeOf(oldS)} → ${typeOf(newS)}`);
    return;
  }
  const op = obj(oldS.properties);
  const np = obj(newS.properties);
  const newReq = new Set((newS.required as string[] | undefined) ?? []);
  for (const k of (oldS.required as string[] | undefined) ?? []) {
    if (!(k in np)) out.push(`${at}.${k}: 응답 필드 삭제`);
    else if (!newReq.has(k)) out.push(`${at}.${k}: 응답 필드가 선택으로 바뀜`);
  }
  for (const [k, v] of Object.entries(op)) if (k in np) responseSchema(obj(v), obj(np[k]), `${at}.${k}`, out);
  if (oldS.items && newS.items) responseSchema(obj(oldS.items), obj(newS.items), `${at}[]`, out);
}

/** 요청 쪽: 새 필수 필드가 생기거나 기존 필드 타입이 바뀌면 파괴. */
function requestSchema(oldS: Json, newS: Json, at: string, out: string[]): void {
  if (typeOf(oldS) !== typeOf(newS)) {
    out.push(`${at}: 요청 타입 변경 ${typeOf(oldS)} → ${typeOf(newS)}`);
    return;
  }
  const oldReq = new Set((oldS.required as string[] | undefined) ?? []);
  for (const k of (newS.required as string[] | undefined) ?? [])
    if (!oldReq.has(k)) out.push(`${at}.${k}: 새 필수 요청 필드`);
  const op = obj(oldS.properties);
  const np = obj(newS.properties);
  for (const [k, v] of Object.entries(op)) if (k in np) requestSchema(obj(v), obj(np[k]), `${at}.${k}`, out);
}

const jsonBody = (x: unknown): Json => obj(obj(obj(obj(x).content)['application/json']).schema);

export function breakingChanges(oldSpec: unknown, newSpec: unknown): string[] {
  const out: string[] = [];
  const oldPaths = obj(obj(oldSpec).paths);
  const newPaths = obj(obj(newSpec).paths);
  for (const [path, oldItem] of Object.entries(oldPaths)) {
    for (const m of METHODS) {
      const oldOp = obj(oldItem)[m];
      if (!oldOp) continue;
      const at = `${m.toUpperCase()} ${path}`;
      const newOp = obj(newPaths[path])[m];
      if (!newOp) {
        out.push(`${at}: 작업 삭제`);
        continue;
      }
      const oRes = obj(obj(oldOp).responses);
      const nRes = obj(obj(newOp).responses);
      for (const [status, r] of Object.entries(oRes)) {
        if (!(status in nRes)) out.push(`${at} ${status}: 응답 상태 삭제`);
        else responseSchema(jsonBody(r), jsonBody(nRes[status]), `${at} ${status}`, out);
      }
      const oldParams = new Set(
        ((obj(oldOp).parameters as Json[] | undefined) ?? []).map((p) => `${String(p.in)}:${String(p.name)}`),
      );
      for (const p of (obj(newOp).parameters as Json[] | undefined) ?? [])
        if (p.required && !oldParams.has(`${String(p.in)}:${String(p.name)}`))
          out.push(`${at}: 새 필수 매개변수 ${String(p.in)}.${String(p.name)}`);
      const oBody = obj(obj(oldOp).requestBody);
      const nBody = obj(obj(newOp).requestBody);
      if (nBody.required && !oBody.required) out.push(`${at}: 요청 본문이 필수로 바뀜`);
      if (Object.keys(nBody).length) requestSchema(jsonBody(oBody), jsonBody(nBody), `${at} body`, out);
    }
  }
  return out;
}
