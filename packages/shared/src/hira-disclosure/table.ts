// PDF 글자 조각(좌표) → 표. 심평원 "내 진료정보 열람" 출력물의 공통 배치를 이용한다.
//
// 배치(4종 공통):
//   - 페이지 맨 위에 출력 시각('2026-1-16 5:06 PM'), 그 아래 제목('기본진료정보' 등)
//   - 머리글 줄: 첫 칸이 '순번'. 머리글은 두 줄로 접히기도 한다('입원/' + '외래').
//   - 본문: 행마다 '순번' 칸에 숫자 하나. 다른 칸은 글자가 길면 여러 줄로 접히고, 칸 안에서 세로 가운데 정렬된다.
//   - 페이지 아래에 '· 본 자료는 ...' 안내문 3줄과 쪽 번호('1/15')
//
// 행 나누기: 순번 숫자의 y 가 행의 세로 가운데다. 각 칸의 줄들을 위에서부터 순서대로 행에 나눠 담되,
// 담긴 줄 묶음의 가운데가 그 행의 순번 y 에 가장 가깝게 되도록 동적계획법으로 고른다.
// (줄 수가 행마다 달라서 '가장 가까운 순번'만으로는 긴 칸의 끝줄이 옆 행으로 넘어간다.)
import type { ExtractedTable, PdfPageText, PdfTextItem } from './types.js';

interface Column {
  left: number;
  right: number;
  label: string;
}

interface Line {
  y: number;
  text: string;
}

const PRINTED_AT = /^(\d{4})-(\d{1,2})-(\d{1,2})\s+\d{1,2}:\d{2}/;
const PAGE_NO = /^\d+\s*\/\s*\d+$/;

/** 여러 줄로 접힌 칸을 이어 붙인다. 영문·숫자 사이만 띄우고 한글은 붙인다(한글은 낱말 중간에서도 접힌다). */
export function joinWrapped(parts: readonly string[]): string {
  let out = '';
  for (const raw of parts) {
    const p = raw.trim();
    if (!p) continue;
    if (!out) out = p;
    else if (/[A-Za-z0-9)\]]$/.test(out) && /^[A-Za-z(]/.test(p)) out += ' ' + p;
    else out += p;
  }
  return out;
}

function center(it: PdfTextItem): number {
  return it.x + it.width / 2;
}

function overlaps(a: PdfTextItem, b: PdfTextItem): boolean {
  return a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5;
}

/**
 * 머리글 조각을 x 가 겹치는 것끼리 묶어 열을 만든다.
 * 두 열 이름이 한 조각으로 붙어 나온 경우('병·의원&약국 진단과')가 있어, 다른 줄 조각과 겹치지 않는
 * 한 줄짜리 조각에 띄어쓰기가 있으면 낱말마다 열로 나눈다. ('총 진료비'처럼 두 줄 머리글의 윗줄은 겹치므로 그대로 둔다.)
 */
function buildColumns(rawHeaderItems: PdfTextItem[]): Column[] {
  const headerItems = rawHeaderItems.flatMap((it) =>
    /\s/.test(it.str.trim()) && !rawHeaderItems.some((o) => o !== it && overlaps(o, it)) ? splitWords(it) : [it],
  );
  const sorted = [...headerItems].sort((a, b) => a.x - b.x);
  const groups: { left: number; right: number; items: PdfTextItem[] }[] = [];
  for (const it of sorted) {
    const last = groups[groups.length - 1];
    // 실제로 겹칠 때만 같은 열(두 줄 머리글 '입원/' + '외래'). 맞닿기만 한 이웃 열은 따로 둔다.
    if (last && it.x < last.right - 0.5) {
      last.right = Math.max(last.right, it.x + it.width);
      last.items.push(it);
    } else {
      groups.push({ left: it.x, right: it.x + it.width, items: [it] });
    }
  }
  return groups.map((g) => ({
    left: g.left,
    right: g.right,
    label: g.items
      .sort((a, b) => b.y - a.y || a.x - b.x)
      .map((i) => i.str)
      .join('')
      .replace(/\s+/g, ''),
  }));
}

/** 글자 폭 가중치(한글·한자는 넓고 영문·숫자·기호는 좁다). 조각을 낱말로 나눌 때 위치를 어림한다. */
function charWeight(ch: string): number {
  return /[ㄱ-힝一-鿿]/.test(ch) ? 1 : 0.55;
}

/** 띄어쓰기로 낱말을 나누고 글자 폭 가중치로 각 낱말의 x 를 어림한다. */
function splitWords(it: PdfTextItem): PdfTextItem[] {
  const chars = [...it.str];
  const total = chars.reduce((s, ch) => s + charWeight(ch), 0) || 1;
  const unit = it.width / total;
  const out: PdfTextItem[] = [];
  let pos = it.x;
  let word = '';
  let wordX = pos;
  for (const ch of chars) {
    const w = charWeight(ch) * unit;
    if (/\s/.test(ch)) {
      if (word) out.push({ str: word, x: wordX, y: it.y, width: pos - wordX });
      word = '';
      pos += w;
      wordX = pos;
      continue;
    }
    word += ch;
    pos += w;
  }
  if (word) out.push({ str: word, x: wordX, y: it.y, width: pos - wordX });
  return out;
}

/**
 * pdf.js 는 이웃한 두 칸의 글자를 한 조각으로 합칠 때가 있다('외래 AM5456', '인제대학교 상계백병원 특수장비/CT진단(양방)').
 * 띄어쓰기가 있는 조각을 낱말로 나눠 보고, 낱말들이 서로 다른 열에 들어가면서 각 낱말이 제 열의 머리글 범위 근처에
 * 놓일 때만 나눈다. 칸 안에서 길게 접힌 글자('…-CT 혈관조')는 나누지 않는다.
 */
export function splitAcrossColumns(it: PdfTextItem, cols: readonly Column[]): PdfTextItem[] {
  if (!/\s/.test(it.str.trim()) || cols.length < 2) return [it];
  const words = splitWords(it);
  const colIdx = words.map((w) => columnOf(w, cols));
  if (new Set(colIdx).size < 2) return [it];
  const SLACK = 10;
  const fits = words.every((w, i) => {
    const c = cols[colIdx[i]!]!;
    const mid = center(w);
    return mid >= c.left - SLACK && mid <= c.right + SLACK;
  });
  return fits ? words : [it];
}

function columnOf(it: PdfTextItem, cols: readonly Column[]): number {
  const c = center(it);
  let best = 0;
  let bestD = Infinity;
  cols.forEach((col, i) => {
    const d = c < col.left ? col.left - c : c > col.right ? c - col.right : 0;
    const tie = Math.abs(c - (col.left + col.right) / 2) / 1000; // 둘 다 안에 들면 가운데가 가까운 쪽
    if (d + tie < bestD) {
      bestD = d + tie;
      best = i;
    }
  });
  return best;
}

/** 같은 열에서 y 가 거의 같은 조각을 한 줄로 합친다. 위 → 아래 순. */
function toLines(items: PdfTextItem[]): Line[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: { y: number; parts: PdfTextItem[] }[] = [];
  for (const it of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - it.y) < 2) last.parts.push(it);
    else lines.push({ y: it.y, parts: [it] });
  }
  return lines.map((l) => {
    const parts = l.parts.sort((a, b) => a.x - b.x);
    let text = '';
    let prevRight = -Infinity;
    for (const p of parts) {
      text += (text && p.x - prevRight > 1.5 ? ' ' : '') + p.str;
      prevRight = p.x + p.width;
    }
    return { y: l.y, text: text.trim() };
  });
}

/**
 * 위에서부터 순서대로 줄 묶음을 행에 나눠 담는다. 각 묶음의 가운데와 행 y 의 차이 합이 가장 작게.
 * 칸은 세로 가운데 정렬이라 바르게 나누면 비용이 0 에 가깝다.
 * 한 행의 줄은 이웃 행의 순번 높이를 넘을 수 없다(넘으면 그 행 안에 있을 수 없다).
 * 빈 칸(묶음 없음)도 허용한다. 반환: 행마다 담긴 줄들. 어떤 행에도 담을 수 없는 줄이 있으면 null(빈칸으로 읽지 않게).
 */
export function assignLinesToRows(lines: readonly Line[], rowYs: readonly number[]): Line[][] | null {
  const n = lines.length;
  const m = rowYs.length;
  const result: Line[][] = rowYs.map(() => []);
  if (m === 0 || n === 0) return result;
  const INF = Number.POSITIVE_INFINITY;
  // dp[j][i]: 앞 j 개 행에 앞 i 개 줄을 담았을 때 최소 비용
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(INF));
  const from: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(-1));
  dp[0]![0] = 0;
  for (let j = 0; j < m; j++) {
    const ry = rowYs[j]!;
    const upper = j > 0 ? rowYs[j - 1]! : INF;
    const lower = j < m - 1 ? rowYs[j + 1]! : -INF;
    for (let i = 0; i <= n; i++) {
      const base = dp[j]![i]!;
      if (base === INF) continue;
      const firstFits = i < n && lines[i]!.y < upper; // 첫 줄이 윗 행보다 위면 이 행에 못 담는다
      for (let k = i; k <= n; k++) {
        if (k > i && (!firstFits || lines[k - 1]!.y <= lower)) break; // 아랫 행보다 아래로 내려가면 그만
        const cost = k === i ? 0 : Math.abs((lines[i]!.y + lines[k - 1]!.y) / 2 - ry);
        if (base + cost < dp[j + 1]![k]!) {
          dp[j + 1]![k] = base + cost;
          from[j + 1]![k] = i;
        }
      }
    }
  }
  if (dp[m]![n] === INF) return null; // 끝 상태에 닿지 못했다 — 되짚으면 빈 칸을 돌려줄 뿐이다
  let k = n;
  for (let j = m; j > 0; j--) {
    const i = from[j]![k]!;
    result[j - 1] = lines.slice(i, k);
    k = i;
  }
  return result;
}

/** 출력 시각 → 날짜. 달력에 없는 날(2025-02-29)은 기준일이 되지 않게 버리고 알린다 */
function printedOnOf(items: PdfTextItem[], warnings: string[]): string | null {
  for (const it of items) {
    const m = PRINTED_AT.exec(it.str.trim());
    if (!m) continue;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) {
      warnings.push(`출력 시각 '${it.str.trim()}'을 날짜로 읽지 못함`);
      continue;
    }
    return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  }
  return null;
}

/** 심평원 진료정보 PDF 의 페이지들 → 표 하나. */
export function extractHiraTable(pages: readonly PdfPageText[]): ExtractedTable {
  const warnings: string[] = [];
  let title = '';
  let printedOn: string | null = null;
  let headers: string[] = [];
  const rows: string[][] = [];

  pages.forEach((page, pageIndex) => {
    const items = page.items.filter((i) => i.str.trim() !== '');
    const seqHeader = items.find((i) => i.str.trim() === '순번');
    if (!seqHeader) {
      if (items.length > 0) warnings.push(`${pageIndex + 1}쪽: '순번' 머리글이 없어 건너뜀`);
      return;
    }
    const headerItems = items.filter((i) => Math.abs(i.y - seqHeader.y) <= 14);
    const headerBottom = Math.min(...headerItems.map((i) => i.y));
    const above = items.filter((i) => i.y > seqHeader.y + 14);

    if (!printedOn) printedOn = printedOnOf(above, warnings);
    if (!title) {
      const t = above.filter((i) => !PRINTED_AT.test(i.str.trim())).sort((a, b) => b.y - a.y)[0];
      title = t ? t.str.replace(/\s+/g, '') : '';
    }

    const cols = buildColumns(headerItems);
    const labels = cols.map((c) => c.label);
    // 머리글이 첫 쪽과 다르면 칸을 이름으로 첫 쪽 머리글에 맞춘다(위치대로 붙이면 빠진 칸 뒤가 한 칸씩 밀린다).
    // 첫 쪽에 없는 이름이 있거나 이름이 겹쳐 맞출 수 없으면 그 쪽은 읽지 않고 알린다
    let toHeader: number[] | null = null;
    if (headers.length === 0) headers = labels;
    else if (labels.join('|') !== headers.join('|')) {
      const mapped = labels.map((l) => headers.indexOf(l));
      if (mapped.some((x) => x < 0) || new Set(mapped).size !== mapped.length) {
        warnings.push(
          `${pageIndex + 1}쪽: 머리글이 첫 쪽과 달라 칸을 맞출 수 없어 이 쪽을 읽지 않음(${labels.join(', ')})`,
        );
        return;
      }
      warnings.push(`${pageIndex + 1}쪽: 머리글이 첫 쪽과 다름(${labels.join(', ')}) — 칸 이름으로 맞춤`);
      toHeader = mapped;
    }

    const notes = items.filter((i) => i.str.trim().startsWith('·'));
    const footerTop = notes.length ? Math.max(...notes.map((i) => i.y)) : -Infinity;
    const body = items.filter(
      (i) => i.y < headerBottom - 4 && i.y > footerTop + 4 && !(PAGE_NO.test(i.str.trim()) && i.y < 40),
    );

    const byCol: PdfTextItem[][] = cols.map(() => []);
    for (const it of body.flatMap((i) => splitAcrossColumns(i, cols))) byCol[columnOf(it, cols)]!.push(it);

    const anchors = (byCol[0] ?? []).filter((i) => /^\d+$/.test(i.str.trim())).sort((a, b) => b.y - a.y);
    if (anchors.length === 0) return;
    const others = (byCol[0] ?? []).filter((i) => !anchors.includes(i));
    if (others.length)
      warnings.push(`${pageIndex + 1}쪽: 순번 칸에 숫자가 아닌 글자(${others.map((o) => o.str).join(', ')})`);
    const rowYs = anchors.map((a) => a.y);

    const pageRows: string[][] = anchors.map((a) => [a.str.trim()]);
    for (let c = 1; c < cols.length; c++) {
      const assigned = assignLinesToRows(toLines(byCol[c]!), rowYs);
      if (!assigned) warnings.push(`${pageIndex + 1}쪽 '${labels[c]}' 칸: 글자를 행에 나눌 수 없어 빈칸으로 둠`);
      (assigned ?? rowYs.map(() => [])).forEach((ls, r) => {
        pageRows[r]!.push(joinWrapped(ls.map((l) => l.text)));
      });
    }
    for (const r of pageRows) {
      if (toHeader) {
        const aligned = headers.map(() => '');
        toHeader.forEach((h, c) => (aligned[h] = r[c] ?? ''));
        rows.push(aligned);
        continue;
      }
      // 열 수가 첫 쪽과 다르면 길이를 맞춘다(빈칸 채움).
      while (r.length < headers.length) r.push('');
      rows.push(r.slice(0, Math.max(headers.length, r.length)));
    }
  });

  if (headers.length === 0) warnings.push('표 머리글(순번)을 찾지 못함 — 심평원 진료정보 PDF 가 아닐 수 있음');
  return { title, printedOn, headers, rows, warnings };
}
