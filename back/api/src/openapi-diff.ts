// OpenAPI 파괴 변경 검사(E6). 커밋된 스냅숏(openapi.json)과 새로 생성한 문서를 비교해 기존 클라이언트를 깨는 변경을 찾는다.
// 파괴로 보는 것: 작업(경로·메서드) 삭제, 응답 상태 삭제, 응답 필드 삭제(선택 필드 포함)·필수 해제·타입 변경,
// 요청에 새 필수 매개변수(또는 기존 매개변수가 필수로)·필수 본문 필드 추가, 요청 필드·배열 항목·매개변수 타입 변경,
// 조합 스키마(anyOf·oneOf)의 대안 변경(요청은 대안이 빠지면, 응답은 대안이 늘면)과 짝지은 대안 안쪽의 변경.
// allOf 는 구성원을 합친 한 스키마로 본다(새 필수 필드·삭제된 응답 필드를 같은 규칙으로). 그 외(추가)는 비파괴.

type Json = Record<string, unknown>;
const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'options', 'head'] as const;
const COMPOSED = ['anyOf', 'oneOf'] as const;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});

function typeOf(s: Json): string {
  if (s.type !== undefined) return JSON.stringify(s.type);
  if (s.const !== undefined) return `const:${JSON.stringify(s.const)}`;
  if (s.enum !== undefined) return `enum:${JSON.stringify(s.enum)}`;
  for (const k of COMPOSED) if (s[k]) return k;
  return 'any';
}

/** allOf 를 구성원(속성·필수 목록)을 합친 한 스키마로 편다 */
function flat(s: Json): Json {
  if (!Array.isArray(s.allOf)) return s;
  const parts = [s, ...(s.allOf as unknown[]).map((x) => flat(obj(x)))];
  const merged: Json = Object.assign({}, ...parts);
  delete merged.allOf;
  // 여러 구성원에 같은 속성이 있으면 덮어쓰지 않고 둘 다 걸리게 allOf 로 묶는다(안쪽 필수 필드를 놓치지 않게)
  const props: Json = {};
  for (const x of parts)
    for (const [k, v] of Object.entries(obj(x.properties))) props[k] = k in props ? { allOf: [props[k], v] } : v;
  merged.properties = props;
  merged.required = [...new Set(parts.flatMap((x) => (x.required as string[] | undefined) ?? []))];
  return merged;
}

/** 옛·새 대안을 타입이 같은 것끼리 짝짓는다(순서와 무관). 짝지은 대안은 안쪽까지 비교한다 */
function pairs(oldS: Json, newS: Json): [Json, Json, string][] {
  const out: [Json, Json, string][] = [];
  for (const k of COMPOSED) {
    if (!Array.isArray(oldS[k]) || !Array.isArray(newS[k])) continue;
    const news = (newS[k] as unknown[]).map((x) => flat(obj(x)));
    const olds = (oldS[k] as unknown[]).map((x) => flat(obj(x)));
    const used = new Set<number>();
    const left: Json[] = [];
    // 먼저 모양이 똑같은 대안끼리(순서만 바뀐 것), 남은 것은 타입이 같은 것끼리 짝짓는다
    for (const o of olds) {
      const i = news.findIndex((n, j) => !used.has(j) && JSON.stringify(n) === JSON.stringify(o));
      if (i < 0) left.push(o);
      else used.add(i);
    }
    for (const o of left) {
      const i = news.findIndex((n, j) => !used.has(j) && typeOf(n) === typeOf(o));
      if (i < 0) continue;
      used.add(i);
      out.push([o, news[i]!, k]);
    }
  }
  return out;
}

/** 조합 스키마의 대안 타입 목록(조합이 아니면 null) */
function alternatives(s: Json): string[] | null {
  for (const k of COMPOSED) if (Array.isArray(s[k])) return (s[k] as unknown[]).map((x) => typeOf(flat(obj(x))));
  return null;
}
const missingFrom = (xs: string[], ys: string[]) => xs.filter((x) => !ys.includes(x));

/** 응답 쪽: 옛 필드가 사라지거나·필수가 풀리거나·타입이 바뀌면 파괴. */
function responseSchema(oldRaw: Json, newRaw: Json, at: string, out: string[]): void {
  const [oldS, newS] = [flat(oldRaw), flat(newRaw)];
  if (typeOf(oldS) !== typeOf(newS)) {
    out.push(`${at}: 응답 타입 변경 ${typeOf(oldS)} → ${typeOf(newS)}`);
    return;
  }
  // 응답 대안이 늘면 기존 클라이언트가 모르는 모양이 온다
  const [oa, na] = [alternatives(oldS), alternatives(newS)];
  if (oa && na && missingFrom(na, oa).length) out.push(`${at}: 응답 대안 추가 ${missingFrom(na, oa).join(',')}`);
  for (const [o, n, k] of pairs(oldS, newS)) responseSchema(o, n, `${at}<${k}:${typeOf(o)}>`, out);
  const op = obj(oldS.properties);
  const np = obj(newS.properties);
  const oldReq = new Set((oldS.required as string[] | undefined) ?? []);
  const newReq = new Set((newS.required as string[] | undefined) ?? []);
  for (const k of Object.keys(op)) {
    if (!(k in np)) out.push(`${at}.${k}: 응답 필드 삭제`);
    else if (oldReq.has(k) && !newReq.has(k)) out.push(`${at}.${k}: 응답 필드가 선택으로 바뀜`);
  }
  for (const [k, v] of Object.entries(op)) if (k in np) responseSchema(obj(v), obj(np[k]), `${at}.${k}`, out);
  if (oldS.items && newS.items) responseSchema(obj(oldS.items), obj(newS.items), `${at}[]`, out);
}

/** 요청 쪽: 새 필수 필드가 생기거나 기존 필드 타입이 바뀌면 파괴. */
function requestSchema(oldRaw: Json, newRaw: Json, at: string, out: string[]): void {
  const [oldS, newS] = [flat(oldRaw), flat(newRaw)];
  if (typeOf(oldS) !== typeOf(newS)) {
    out.push(`${at}: 요청 타입 변경 ${typeOf(oldS)} → ${typeOf(newS)}`);
    return;
  }
  // 요청 대안이 빠지면 그 모양으로 보내던 클라이언트가 거부된다
  const [oa, na] = [alternatives(oldS), alternatives(newS)];
  if (oa && na && missingFrom(oa, na).length) out.push(`${at}: 요청 대안 삭제 ${missingFrom(oa, na).join(',')}`);
  for (const [o, n, k] of pairs(oldS, newS)) requestSchema(o, n, `${at}<${k}:${typeOf(o)}>`, out);
  const oldReq = new Set((oldS.required as string[] | undefined) ?? []);
  for (const k of (newS.required as string[] | undefined) ?? [])
    if (!oldReq.has(k)) out.push(`${at}.${k}: 새 필수 요청 필드`);
  const op = obj(oldS.properties);
  const np = obj(newS.properties);
  for (const [k, v] of Object.entries(op)) if (k in np) requestSchema(obj(v), obj(np[k]), `${at}.${k}`, out);
  if (oldS.items && newS.items) requestSchema(obj(oldS.items), obj(newS.items), `${at}[]`, out);
}

const jsonBody = (x: unknown): Json => obj(obj(obj(obj(x).content)['application/json']).schema);
const paramsOf = (op: unknown) =>
  new Map(((obj(op).parameters as Json[] | undefined) ?? []).map((p) => [`${String(p.in)}:${String(p.name)}`, p]));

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
      const oldParams = paramsOf(oldOp);
      for (const [id, p] of paramsOf(newOp)) {
        const o = oldParams.get(id);
        const name = `${String(p.in)}.${String(p.name)}`;
        if (p.required && !o) out.push(`${at}: 새 필수 매개변수 ${name}`);
        else if (p.required && !o?.required) out.push(`${at}: 매개변수가 필수로 바뀜 ${name}`);
        if (o) requestSchema(obj(o.schema), obj(p.schema), `${at} param ${name}`, out);
      }
      const oBody = obj(obj(oldOp).requestBody);
      const nBody = obj(obj(newOp).requestBody);
      if (nBody.required && !oBody.required) out.push(`${at}: 요청 본문이 필수로 바뀜`);
      // 본문이 없던 작업에 선택 본문이 생긴 것은 비파괴(본문 없이 보내던 요청이 그대로 통한다)
      if (Object.keys(nBody).length && Object.keys(oBody).length)
        requestSchema(jsonBody(oBody), jsonBody(nBody), `${at} body`, out);
    }
  }
  return out;
}
