// node scripts/vlines.mjs <root> <line> [--fix] — 글자 칸 시작점 바로 뒤(0~SPAN pt)를 지나는 세로선(칸 경계)을 원본 PDF 그림에서 찾는다.
// 세로선: 글자 줄 높이(기준선 -2 ~ +8pt) 전체가 어두운 1~2px 기둥. --fix 면 x 를 선 오른쪽 +3pt 로 옮긴다(w 는 그만큼 줄임).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { openPdf } from './pdf.mjs';

const [, , root, line, flag] = process.argv;
const SPAN = 24;
const by = new Map();
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.pdf')) by.set(crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'), p);
  }
};
walk(path.join(root, 'data/claim-forms/_base'));

for (const ins of fs.readdirSync(path.join(root, 'data/claim-forms', line))) {
  const file = path.join(root, 'data/claim-forms', line, ins, 'v1.json');
  const l = JSON.parse(fs.readFileSync(file, 'utf8'));
  const pdf = by.get(l.basePdf?.sha256);
  if (!pdf) continue;
  const doc = await openPdf(pdf);
  const pages = new Map();
  const img = async (n) => {
    if (pages.has(n)) return pages.get(n);
    const page = await doc.getPage(n);
    const vw = page.view[2] - page.view[0];
    const sc = 1224 / vw; // A4 폭 기준 2px/pt
    const vp = page.getViewport({ scale: sc });
    const c = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
    const r = { data: ctx.getImageData(0, 0, c.width, c.height).data, W: c.width, H: c.height, sc, view: page.view };
    pages.set(n, r);
    return r;
  };
  const hits = [];
  for (const it of l.fieldMap) {
    if (it.kind !== 'text' || it.x === undefined || /\.(year|yy|month|day|hour)$/.test(it.source)) continue;
    const p = await img(it.page);
    const k = (p.view[2] - p.view[0]) / 612; // 원본 단위/pt
    const px = (x) => Math.round((x - p.view[0]) * p.sc);
    const py = (y) => Math.round(p.H - (y - p.view[1]) * p.sc);
    const y0 = py(it.y + 8 * k), y1 = py(it.y - 2 * k);
    const dark = (x, y) => {
      const i = (y * p.W + x) * 4;
      return p.data[i] + p.data[i + 1] + p.data[i + 2] < 620;
    };
    // 범위 안 가장 오른쪽 세로선(라벨 칸 진한 바탕이 이어지는 경우도 그 끝)
    for (let x = px(it.x + SPAN * k); x >= px(it.x - 2 * k); x--) {
      let n = 0;
      for (let y = y0; y <= y1; y++) if (dark(x, y)) n++;
      if (n >= (y1 - y0 + 1) * 0.95) {
        const lineX = Math.round((x / p.sc + p.view[0]) * 10) / 10;
        hits.push({ it, lineX, k });
        break;
      }
    }
  }
  if (!hits.length) continue;
  console.log(`${line}/${ins}`);
  let text = fs.readFileSync(file, 'utf8');
  for (const { it, lineX, k } of hits) {
    const nx = Math.round((lineX + 3 * k) * 10) / 10;
    console.log(`  ${it.source} p${it.page} x${it.x}→${nx} (선 ${lineX}) y${it.y}`);
    if (flag !== '--fix') continue;
    // 파일 형식을 건드리지 않게, 그 칸 객체({...}, 중첩 없음)의 x·w 숫자만 글자 그대로 바꾼다
    const num = (key, v) => new RegExp(`"${key}": ${String(v).replace('.', '\\.')}(?=[,\\s}])`);
    text = text.replace(/\{[^{}]*\}/g, (m) => {
      if (!m.includes(`"source": "${it.source}"`) || !num('page', it.page).test(m) || !num('x', it.x).test(m) || !num('y', it.y).test(m))
        return m;
      let r = m.replace(num('x', it.x), `"x": ${nx}`);
      if (it.w) r = r.replace(num('w', it.w), `"w": ${Math.round((it.w - (nx - it.x)) * 10) / 10}`);
      return r;
    });
  }
  if (flag === '--fix') {
    JSON.parse(text);
    fs.writeFileSync(file, text);
  }
}
