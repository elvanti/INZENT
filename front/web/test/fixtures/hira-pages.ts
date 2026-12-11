// 심평원 진료정보 PDF 의 글자 배치를 흉내 낸 합성 페이지. 실제 고객 자료가 아니다(이름·기관·금액 모두 지어냄). packages/shared/test/fixtures/hira-pages.ts 에서 옮김(패키지 경계 때문에 복사).
import type { PdfPageText, PdfTextItem } from '@inzent/shared';

export interface ColumnSpec {
  /** 머리글 줄들(위 → 아래) */
  header: string[];
  x: number;
  width: number;
}

const LINE = 10; // 칸 안 줄 간격
const PAD = 8; // 칸 위아래 여백

/** 글자 하나 폭 어림(한글 9, 그 밖 5). 테스트용 배치 계산에만 쓴다. */
function textWidth(s: string): number {
  return [...s].reduce((w, ch) => w + (/[가-힣]/.test(ch) ? 9 : 5), 0);
}

function centered(str: string, col: ColumnSpec, y: number): PdfTextItem {
  const w = textWidth(str);
  return { str, x: col.x + (col.width - w) / 2, y, width: w };
}

/**
 * 표 한 페이지. rows 의 각 칸은 줄 배열(여러 줄로 접힌 칸). 칸은 세로 가운데 정렬.
 * merge: [행, 열] 칸의 첫 줄을 오른쪽 칸 첫 줄과 한 조각으로 합친다(pdf.js 가 그러듯이).
 */
export function hiraPage(opts: {
  title: string;
  printed?: string;
  columns: ColumnSpec[];
  rows: string[][][];
  pageNo?: string;
  mergeHeader?: [number, number];
  merge?: [number, number][];
}): PdfPageText {
  const items: PdfTextItem[] = [];
  if (opts.printed) items.push({ str: opts.printed, x: 29, y: 819, width: 92 });
  items.push({ str: opts.title, x: 255, y: 787, width: textWidth(opts.title) });
  const headerY = 726;
  opts.columns.forEach((c, ci) => {
    const n = c.header.length;
    c.header.forEach((h, i) => {
      if (opts.mergeHeader && opts.mergeHeader[1] === ci) return;
      const y = headerY + ((n - 1) / 2 - i) * 13;
      if (opts.mergeHeader && opts.mergeHeader[0] === ci && n === 1) {
        const next = opts.columns[ci + 1]!;
        const str = `${h} ${next.header[0]}`;
        items.push({ str, x: c.x + 2, y, width: next.x + next.width - c.x - 4 });
        return;
      }
      items.push(centered(h, c, y));
    });
  });
  let top = headerY - 22;
  opts.rows.forEach((row, ri) => {
    const lines = Math.max(...row.map((cell) => cell.length));
    const height = lines * LINE + PAD * 2;
    const center = top - height / 2;
    row.forEach((cell, ci) => {
      const col = opts.columns[ci]!;
      cell.forEach((line, li) => {
        const y = center + ((cell.length - 1) / 2 - li) * LINE;
        const m = opts.merge?.find(([r, c]) => r === ri && c === ci);
        if (m && li === 0) {
          const next = opts.columns[ci + 1]!;
          const nextLine = row[ci + 1]![0]!;
          const a = centered(line, col, y);
          const b = centered(nextLine, next, y);
          items.push({ str: `${line} ${nextLine}`, x: a.x, y, width: b.x + b.width - a.x });
          return;
        }
        if (opts.merge?.some(([r, c]) => r === ri && c === ci - 1) && li === 0) return;
        items.push(centered(line, col, y));
      });
    });
    top -= height;
  });
  items.push({ str: '· 본 자료는 병·의원&약국에서 청구한 요양급여비용 명세서를 기준으로 작성된 자료입니다.', x: 29, y: 69, width: 380 });
  items.push({ str: '· 이에 본 자료를 단순 참고가 아닌 증빙자료로 사용할 수 없으며, 이용에 관한 책임은 이용자에게 있습니다.', x: 29, y: 41, width: 446 });
  items.push({ str: opts.pageNo ?? '1/1', x: 270, y: 19, width: 22 });
  return { items };
}

export const BASIC_COLUMNS: ColumnSpec[] = [
  { header: ['순번'], x: 25, width: 30 },
  { header: ['진료시작일'], x: 55, width: 60 },
  { header: ['병·의원&약국'], x: 115, width: 95 },
  { header: ['진단과'], x: 210, width: 45 },
  { header: ['입원/', '외래'], x: 255, width: 30 },
  { header: ['주상병', '코드'], x: 285, width: 45 },
  { header: ['주상병명'], x: 330, width: 65 },
  { header: ['내원', '일수'], x: 395, width: 30 },
  { header: ['총 진료비', '(건강보험 적용분)'], x: 425, width: 85 },
];

export const DETAIL_COLUMNS: ColumnSpec[] = [
  { header: ['순번'], x: 25, width: 30 },
  { header: ['진료시작일'], x: 55, width: 60 },
  { header: ['병·의원&약국'], x: 115, width: 95 },
  { header: ['진료내역'], x: 210, width: 110 },
  { header: ['코드명'], x: 320, width: 120 },
  { header: ['1회', '투약량'], x: 440, width: 35 },
  { header: ['1일', '투여횟수'], x: 475, width: 45 },
  { header: ['총', '투약일수'], x: 520, width: 45 },
];

export const RX_COLUMNS: ColumnSpec[] = [
  { header: ['순번'], x: 25, width: 30 },
  { header: ['진료시작일'], x: 55, width: 60 },
  { header: ['병·의원&약국'], x: 115, width: 95 },
  { header: ['처방/', '조제'], x: 210, width: 50 },
  { header: ['약품명'], x: 260, width: 120 },
  { header: ['성분명'], x: 380, width: 80 },
  { header: ['1회', '투약량'], x: 460, width: 30 },
  { header: ['1일', '투여횟수'], x: 490, width: 40 },
  { header: ['총', '투약일수'], x: 530, width: 40 },
];

export const SUMMARY_COLUMNS: ColumnSpec[] = [
  { header: ['순번'], x: 25, width: 40 },
  { header: ['병·의원&약국'], x: 65, width: 200 },
  { header: ['입원(외래)일수'], x: 265, width: 80 },
  { header: ['총 진료비', '(건강보험 적용분)'], x: 345, width: 110 },
];
