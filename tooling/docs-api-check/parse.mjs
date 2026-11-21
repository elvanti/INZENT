// docs/api/*.md(README 제외)에서 operation 항목을 추출한다: `### \`operationId\`` 헤딩 + 다음 줄의 `` `METHOD /path` `` 표기.
// 각 파일 상단 표(| `operationId` | `METHOD /path` |)도 추출해 헤딩과 교차 검사한다.
const HEADING = /^### `([A-Za-z0-9_]+)`\s*$/;
const SIG = /^`([A-Z]+) (\/\S*)`/;
const ROW = /^\| `([A-Za-z0-9_]+)` \| `([A-Z]+) (\/\S*)` \|/;

/** @param {string} md @returns {{ headings: Map<string,string>, rows: Map<string,string>, dup: string[] }} */
export function parseDoc(md) {
  const headings = new Map();
  const rows = new Map();
  const dup = [];
  const lines = md.split('\n');
  lines.forEach((line, i) => {
    const h = HEADING.exec(line);
    if (h) {
      const next = lines.slice(i + 1).find((l) => l.trim() !== '') ?? '';
      const s = SIG.exec(next);
      if (headings.has(h[1])) dup.push(h[1]);
      headings.set(h[1], s ? `${s[1]} ${s[2]}` : '(method+path 표기 없음)');
    }
    const r = ROW.exec(line);
    if (r) rows.set(r[1], `${r[2]} ${r[3]}`);
  });
  return { headings, rows, dup };
}

/** @param {{paths: Record<string, Record<string, {operationId?: string}>>}} spec @returns {Map<string,string>} */
export function openapiOperations(spec) {
  const methods = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
  const out = new Map();
  for (const [path, item] of Object.entries(spec.paths))
    for (const m of methods) {
      const id = item[m]?.operationId;
      if (id) out.set(id, `${m.toUpperCase()} ${path}`);
    }
  return out;
}

/** 소스에서 `new HttpError(status, 'code', ...)`(여러 줄 포함)를 추출한다. @returns {{status:number, code:string}[]} */
export function extractHttpErrors(ts) {
  return [...ts.matchAll(/new HttpError\(\s*(\d{3})\s*,\s*'([a-z0-9_]+)'/g)].map((m) => ({
    status: Number(m[1]),
    code: m[2],
  }));
}

/** README 오류 코드 표 행(| 400 | `code` | ...). @returns {{status:number, code:string}[]} */
export function docErrorCodes(md) {
  return [...md.matchAll(/^\| (\d{3}) \| `([a-z0-9_]+)` \|/gm)].map((m) => ({ status: Number(m[1]), code: m[2] }));
}

/** config.ts 의 zod 스키마 키(`    BZ_X: z...` / `    PORT: ...`). @returns {Map<string,string>} */
export function extractConfigEnvKeys(ts) {
  const out = new Map();
  for (const m of ts.matchAll(/^ {4}([A-Z][A-Z0-9_]*):/gm)) out.set(m[1], 'env');
  return out;
}

/** environment.md 표의 첫 열 `NAME` 행(§1~6 표). @returns {Map<string,string>} */
export function docEnvKeys(md) {
  const out = new Map();
  for (const m of md.matchAll(/^\| `([A-Z][A-Z0-9_]*)` \| /gm)) {
    // §7 운영 제약 표의 "위반 예"(`BZ_DEV_PGLITE=1` 등)는 `=`가 있어 매치되지 않지만, 첫 열이 변수명뿐인 행만 센다.
    out.set(m[1], 'env');
  }
  return out;
}
