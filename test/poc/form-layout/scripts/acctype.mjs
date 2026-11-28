// 일반 청구서(생명·손해)마다 사고 유형 체크칸(□질병 □재해·상해 □교통)을 찾아 claim.accident_type 체크 항목을 만든다(2026-11-28).
//   node scripts/acctype.mjs <repo 루트> [--write] [보험사…]
// 1) 1·2쪽 글자에서 같은 줄에 "질병"과 "재해"·"상해"가 함께 있는 줄을 찾는다(사망·장해 같은 청구 사유 줄은 뺀다).
// 2) 각 라벨 왼쪽·오른쪽 16pt 안에서 그림으로 그린 네모(체크칸)를 찾는다(4px/pt 렌더, 네 변이 어두운 6~12pt 정사각형).
//    글자 "□"로 찍힌 칸은 그 글자 상자를 쓴다.
// 3) disease → 질병 칸, injury → 재해·상해 칸, traffic → 교통 칸(없으면 재해·상해 칸 — 교통사고는 재해다).
// 이미 claim.accident_type 이 있는 배치는 건드리지 않는다.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { openPdf } from './pdf.mjs';

const [, , root, ...rest] = process.argv;
const write = rest.includes('--write');
const only = rest.filter((x) => x !== '--write');
const by = new Map();
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.pdf')) by.set(crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'), p);
  }
};

// 라벨 앞에 붙은 체크칸 글자: □☐❏ 또는 기호 글꼴(Wingdings 등) 사설 영역 글자
const BOXCH = '[□☐❏\\uE000-\\uF8FF]';
const DIS = new RegExp(`^${BOXCH}?\\s*질\\s*병`);
const INJ = new RegExp(`^${BOXCH}?\\s*(재\\s*해|상\\s*해|일반\\s*(상해|재해))`);
const TRA = new RegExp(`^${BOXCH}?\\s*교통`);
const LEAD_BOX = new RegExp(`^${BOXCH}`);
const SC = 4;

export async function render(page) {
  const k = (page.view[2] - page.view[0]) / 612;
  const sc = SC / k;
  const vp = page.getViewport({ scale: sc });
  const c = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
  return { d: ctx.getImageData(0, 0, c.width, c.height).data, W: c.width, H: c.height, sc, view: page.view, k };
}

/**
 * (x0..x1, yb..yt) PDF 구간에서 체크칸(네모)을 찾는다 → {x, y(아래), w(폭), h(높이)}.
 * 세로 변(어두운 세로 줄, 4~22pt)을 먼저 찾고, 위·아래가 맞는 왼쪽·오른쪽 변 쌍(폭 4~16pt)의 위·아래 변이 이어지고 속이 비면 칸.
 * 연한 회색·둥근 모서리·직사각형 칸까지(점선 칸은 못 찾는다 — 수동 좌표). nearX 에 가장 가까운 칸을 고른다.
 */
export function findBox(img, x0, x1, yb, yt, nearX) {
  return findEdgeBox(img, x0, x1, yb, yt, nearX) ?? findSquare(img, x0, x1, yb, yt);
}

/** 검은 실선 정사각형(5~12pt, 네 변 85%) — 세로 변 방식이 놓치는 칸 */
function findSquare(img, x0, x1, yb, yt) {
  const { d, W, H, sc, view } = img;
  const X = (x) => Math.round((x - view[0]) * sc);
  const Y = (y) => Math.round(H - (y - view[1]) * sc);
  const dark = (px, py) => {
    if (px < 0 || py < 0 || px >= W || py >= H) return false;
    const i = (py * W + px) * 4;
    return d[i] + d[i + 1] + d[i + 2] < 560;
  };
  const px0 = X(x0), px1 = X(x1), pyT = Y(yt), pyB = Y(yb);
  let best = null;
  for (let s = Math.round(5 * sc); s <= Math.round(12 * sc); s++)
    for (let ty = pyT; ty <= pyB - s; ty++)
      for (let lx = px0; lx <= px1 - s; lx++) {
        let n = 0;
        for (let t = 0; t <= s; t++) if (dark(lx, ty + t) || dark(lx + 1, ty + t)) n++;
        if (n < s * 0.85) continue;
        let r = 0, top = 0, bot = 0;
        for (let t = 0; t <= s; t++) {
          if (dark(lx + s, ty + t) || dark(lx + s - 1, ty + t)) r++;
          if (dark(lx + t, ty) || dark(lx + t, ty + 1)) top++;
          if (dark(lx + t, ty + s) || dark(lx + t, ty + s - 1)) bot++;
        }
        if (r < s * 0.85 || top < s * 0.85 || bot < s * 0.85) continue;
        let inner = 0, all = 0;
        for (let a = 3; a < s - 3; a++)
          for (let b = 3; b < s - 3; b++) {
            all++;
            if (dark(lx + a, ty + b)) inner++;
          }
        if (all && inner / all > 0.25) continue;
        const cand = { x: lx / sc + view[0], y: (H - (ty + s)) / sc + view[1], w: s / sc, h: s / sc };
        if (!best || cand.w > best.w) best = cand;
      }
  return best;
}

function findEdgeBox(img, x0, x1, yb, yt, nearX) {
  const { d, W, H, sc, view } = img;
  const X = (x) => Math.round((x - view[0]) * sc);
  const Y = (y) => Math.round(H - (y - view[1]) * sc);
  const dark = (px, py) => {
    if (px < 0 || py < 0 || px >= W || py >= H) return false;
    const i = (py * W + px) * 4;
    return d[i] + d[i + 1] + d[i + 2] < 690;
  };
  const px0 = X(x0), px1 = X(x1), pyT = Y(yt), pyB = Y(yb);
  // 세로 변: 열마다 어두운 세로 줄(1px 틈 허용)
  const edges = [];
  for (let x = px0; x <= px1; x++) {
    let start = -1, gap = 0;
    for (let y = pyT; y <= pyB + 1; y++) {
      if (y <= pyB && dark(x, y)) {
        if (start < 0) start = y;
        gap = 0;
      } else if (start >= 0 && ++gap > 1) {
        const end = y - gap;
        const len = (end - start) / sc;
        if (len >= 4 && len <= 22) edges.push({ x, t: start, b: end });
        start = -1;
        gap = 0;
      }
    }
  }
  let best = null;
  for (const l of edges)
    for (const r of edges) {
      const wpx = r.x - l.x;
      if (wpx < 4 * sc || wpx > 16 * sc || Math.abs(l.t - r.t) > 3 || Math.abs(l.b - r.b) > 3) continue;
      const t = Math.max(l.t, r.t), b = Math.min(l.b, r.b);
      let top = 0, bot = 0, n = 0;
      for (let x = l.x + 2; x <= r.x - 2; x++) {
        n++;
        if (dark(x, t) || dark(x, t + 1) || dark(x, t - 1)) top++;
        if (dark(x, b) || dark(x, b - 1) || dark(x, b + 1)) bot++;
      }
      if (!n || top / n < 0.7 || bot / n < 0.7) continue;
      let inner = 0, all = 0;
      for (let x = l.x + 3; x <= r.x - 3; x++)
        for (let y = t + 3; y <= b - 3; y++) {
          all++;
          if (dark(x, y)) inner++;
        }
      if (all && inner / all > 0.2) continue;
      const cand = { x: l.x / sc + view[0], y: (H - b) / sc + view[1], w: wpx / sc, h: (b - t) / sc };
      cand.dist = Math.abs(cand.x + cand.w / 2 - nearX);
      if (!best || cand.dist < best.dist) best = cand;
    }
  return best;
}

async function main() {
walk(path.join(root, 'data/claim-forms/_base'));
const out = [];
for (const line of ['life', 'non_life']) {
  for (const ins of fs.readdirSync(path.join(root, 'data/claim-forms', line))) {
    if (only.length && !only.includes(ins)) continue;
    const file = path.join(root, 'data/claim-forms', line, ins, 'v1.json');
    const l = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (l.fieldMap.some((f) => f.source === 'claim.accident_type')) {
      out.push(`${line}/${ins}: 이미 있음`);
      continue;
    }
    const doc = await openPdf(by.get(l.basePdf.sha256));
    let found = null;
    for (let n = 1; n <= Math.min(2, doc.numPages) && !found; n++) {
      const page = await doc.getPage(n);
      const [vx, vy] = page.view;
      const items = (await page.getTextContent()).items
        .filter((i) => i.str?.trim())
        .map((i) => ({ s: i.str.trim(), x: i.transform[4] - vx, y: i.transform[5] - vy, w: i.width, h: Math.abs(i.transform[3]) || 8 }));
      // 라벨 조각: 질병(분류코드 제외) / 재해·상해·일반재해·일반상해(재해사망 제외) / 교통사고·교통재해·교통상해
      const dis = items.filter((t) => DIS.test(t.s) && !/분류|코드/.test(t.s));
      const inj = items.filter((t) => INJ.test(t.s) && !/사망|장해/.test(t.s));
      const tra = items.filter((t) => TRA.test(t.s) && !/처리|사고로/.test(t.s));
      // 질병·재해가 가장 가까운 쌍: 같은 줄(|dy|<3, 250pt 안) 또는 같은 열(|dx|<20, 30pt 안)
      let best = null;
      for (const d0 of dis)
        for (const i0 of inj) {
          const dx = Math.abs(i0.x - d0.x), dy = Math.abs(i0.y - d0.y);
          const ok = (dy < 3 && dx < 250) || (dx < 20 && dy < 30);
          if (!ok) continue;
          const dist = dx + dy;
          if (!best || dist < best.dist) best = { d0, i0, dist };
        }
      if (best) {
        // 교통: 질병·재해와 같은 줄(250pt 안)이거나 같은 열(30pt 안)일 때만
        const near = (t) => Math.abs(t.y - best.i0.y) + Math.abs(t.x - best.i0.x);
        const t0 =
          tra
            .filter((t) =>
              [best.d0, best.i0].some(
                (u) => (Math.abs(t.y - u.y) < 3 && Math.abs(t.x - u.x) < 250) || (Math.abs(t.x - u.x) < 20 && Math.abs(t.y - u.y) < 30),
              ),
            )
            .sort((a, b) => near(a) - near(b))[0] ?? null;
        const rowItems = items.filter((t) => [best.d0, best.i0, t0].some((u) => u && Math.abs(t.y - u.y) < 2.5));
        found = { page: n, row: { y: best.d0.y, items: rowItems }, dis: best.d0, inj: best.i0, tra: t0, img: await render(page) };
      }
    }
    if (!found) {
      out.push(`${line}/${ins}: 사고 유형 줄 못 찾음`);
      continue;
    }
    const box = (t) => {
      const yb = t.y - 7, yt = t.y + t.h + 8;
      // 라벨 글자 조각에 "□"가 붙은 경우("질병 □", "□질병"): 글자 한 칸(1em)을 칸으로
      const em = t.h;
      if (/□$/.test(t.s)) return { x: t.x + t.w - em * 0.95, y: t.y - em * 0.1, w: em * 0.9, glyph: true };
      if (LEAD_BOX.test(t.s)) return { x: t.x + em * 0.05, y: t.y - em * 0.1, w: em * 0.9, glyph: true };
      // 글자 "□"
      const g = found.row.items.find((u) => u.s === '□' && ((u.x < t.x && t.x - (u.x + u.w) < 6) || (u.x > t.x + t.w && u.x - (t.x + t.w) < 6)));
      if (g) return { x: g.x, y: t.y - 0.5, w: g.w, glyph: true };
      // 왼쪽(라벨 앞 30pt — "▶□◀상해" 꼴 포함) 먼저, 없으면 오른쪽 16pt
      return findBox(found.img, t.x - 30, t.x - 0.5, yb, yt, t.x - 8) ?? findBox(found.img, t.x + t.w + 0.5, t.x + t.w + 16, yb, yt, t.x + t.w + 8);
    };
    const res = {};
    for (const [key, t] of [['disease', found.dis], ['injury', found.inj], ['traffic', found.tra]]) if (t) res[key] = { t, b: box(t) };
    if (!res.traffic) res.traffic = res.injury;
    const miss = Object.entries(res).filter(([, v]) => !v.b).map(([k]) => k);
    const desc = Object.entries(res)
      .map(([k, v]) => `${k}«${v.t.s}»${v.b ? `@${v.b.x.toFixed(1)},${v.b.y.toFixed(1)} w${v.b.w.toFixed(1)}${v.b.glyph ? '□' : ''}` : ' 칸 없음'}`)
      .join(' ');
    out.push(`${line}/${ins}: p${found.page} ${desc}${miss.length ? ' ← 확인 필요' : ''}`);
    if (write && !miss.length) {
      const add = Object.entries(res).map(([value, v]) => {
        const h = v.b.h ?? v.b.w;
        const s = Math.round(Math.min(10, Math.min(v.b.w, h) * 0.85) * 10) / 10;
        return {
          source: 'claim.accident_type',
          kind: 'check',
          page: found.page,
          x: Math.round((v.b.x + (v.b.w - s) / 2) * 10) / 10,
          // 체크 표시는 y+0.1s~y+0.95s → 칸 세로 가운데에
          y: Math.round((v.b.y + h / 2 - 0.525 * s) * 10) / 10,
          value,
          size: s,
        };
      });
      let s = fs.readFileSync(file, 'utf8');
      const fmt = (it) => '    ' + JSON.stringify(it).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/^\{/, '{ ').replace(/\}$/, ' }');
      const i = s.lastIndexOf('\n  ]');
      s = s.slice(0, i) + ',\n' + add.map(fmt).join(',\n') + s.slice(i);
      JSON.parse(s);
      fs.writeFileSync(file, s);
    }
  }
}
console.log(out.join('\n'));
}
if (process.argv[1]?.endsWith('acctype.mjs')) await main();
