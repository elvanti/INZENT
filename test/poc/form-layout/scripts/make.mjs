// 간단한 줄 형식 명세 → data/claim-forms/<line>/<code>/v1.json (sha256 은 원본 PDF 에서 계산).
//   node scripts/make.mjs <명세 파일>
// 명세 첫 줄: <line> <보험사 code> <원본 파일 이름(_base/general 아래, dental 은 _base/dental 아래)> <templateVersion>
// 다음 줄들: <쪽> <x> <y> <source> [t|c|s] [w=..] [size=..] [value=..]   (t 텍스트 기본, c 체크, s 서명) · # 주석
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const lines = fs
  .readFileSync(process.argv[2], 'utf8')
  .split(/\r?\n/)
  .map((l) => l.replace(/#.*/, '').trim())
  .filter(Boolean);
const [line, code, file, tv] = lines.shift().split(/\s+/);
// 치아(dental)는 치과치료확인서 원본(_base/dental, 키 <code>/dental.pdf), 나머지는 일반 청구서
const kind = line === 'dental' ? 'dental' : 'general';
const pdf = fs.readFileSync(path.join(root, 'data/claim-forms/_base', kind, file));
const KIND = { t: 'text', c: 'check', s: 'signature' };
const fieldMap = lines.map((l) => {
  const [page, x, y, source, ...rest] = l.split(/\s+/);
  const it = { source, kind: 'text', page: Number(page), x: Number(x), y: Number(y) };
  for (const r of rest) {
    if (KIND[r]) it.kind = KIND[r];
    else {
      const [k, v] = r.split('=');
      it[k] = k === 'value' ? v : Number(v);
    }
  }
  return it;
});
const out = {
  schemaVersion: 1,
  templateLine: line,
  templateVersion: Number(tv),
  insurer: code,
  version: 1,
  status: 'draft',
  basePdf: { key: `${code}/${kind}.pdf`, sha256: crypto.createHash('sha256').update(pdf).digest('hex') },
  fieldMap,
};
const dest = path.join(root, 'data/claim-forms', line, code, 'v1.json');
fs.mkdirSync(path.dirname(dest), { recursive: true });
// 한 칸 한 줄(기존 파일과 같은 모양)
const body = JSON.stringify(out, null, 2).replace(/\{\s+("source"[\s\S]*?)\s+\}/g, (_, inner) => `{ ${inner.replace(/\s*\n\s*/g, ' ')} }`);
fs.writeFileSync(dest, body + '\n');
console.log(`${path.relative(root, dest)} (${fieldMap.length}칸)`);
