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
