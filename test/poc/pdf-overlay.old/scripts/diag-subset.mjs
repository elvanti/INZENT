// 서브셋 버그 원인 탐색. 출력: out/diag-<font>-<mode>.pdf  (mode: plain | padfix)
// 가설: @pdf-lib/fontkit TTFSubset이 glyf 버퍼를 원본 길이 그대로 이어 붙이고 loca를 short 형식(오프셋/2)으로 쓸 때
//       글리프 길이가 홀수이면 오프셋이 어긋나 일부 글리프가 깨지거나 사라진다. padfix = 글리프 버퍼를 4바이트 배수로 패딩.
import fs from 'node:fs'; import * as L from 'pdf-lib'; import fontkit from '@pdf-lib/fontkit';
const fonts = { static: 'fonts/NotoSansKR-Regular-static.ttf', ks: 'fonts/NotoSansKR-Regular-ksx1001.ttf', vf: 'fonts/NotoSansKR-VF.ttf' };
const padded = { ...fontkit, create(...a) {
  const f = fontkit.create(...a); const cs = f.createSubset.bind(f);
  f.createSubset = () => { const s = cs(); const add = s._addGlyph.bind(s);
    s._addGlyph = (gid) => { const r = add(gid); const i = s.glyf.length - 1; const b = s.glyf[i];
      const pad = (4 - (b.length % 4)) % 4; if (pad) { const B = b.constructor; s.glyf[i] = B.concat([b, B.alloc(pad)]); s.offset += pad; } return r; };
    return s; };
  return f; } };
export async function make(fontPath, mode, out) {
  const doc = await L.PDFDocument.create(); doc.registerFontkit(mode === 'padfix' ? padded : fontkit);
  const font = await doc.embedFont(fs.readFileSync(fontPath), { subset: true });
  const page = doc.addPage([400, 100]); page.drawText('가나다라마바사 0123456789 ABC', { x: 10, y: 50, size: 16, font });
  fs.writeFileSync(out, await doc.save());
}
if (process.argv[1].endsWith('diag-subset.mjs'))
  for (const [n, p] of Object.entries(fonts)) for (const m of ['plain', 'padfix']) await make(p, m, `out/diag-${n}-${m}.pdf`);
