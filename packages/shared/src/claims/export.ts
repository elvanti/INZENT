// 청구내역 엑셀(A05). 기본은 마스킹(피보험자 이름 가운데 가림, 메모 제외). 화면이 CSV(엑셀에서 열림)로 내려받는다.
import { CLAIM_ACCIDENT_TYPE_LABELS, CLAIM_LINE_LABELS, CLAIM_STATUS_LABELS, type ClaimRecord } from './types.js';

/** 이름 가운데 가림: '홍길동' → '홍*동', '김철' → '김*', 'A' → '*'. */
export function maskClaimName(name: string): string {
  const chars = [...name.trim()];
  if (chars.length <= 1) return '*';
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}${'*'.repeat(chars.length - 2)}${chars.at(-1)}`;
}

export interface ClaimExportOptions {
  /** 기본 true. false 면 이름 그대로·메모 포함(화면에서 추가 확인 후에만). */
  masked?: boolean | undefined;
}

export const CLAIM_EXPORT_HEADERS = [
  '청구번호',
  '상태',
  '업권',
  '피보험자',
  '사고유형',
  '사고일',
  '보험사',
  '작성일',
  '전송일',
  '완료일',
  '지급액',
  '지급일',
  '재청구',
] as const;

/** 표 형태(머리 줄 포함). 금액은 숫자, 날짜는 'YYYY-MM-DD'. 삭제한 건은 뺀다. */
export function claimExportRows(list: readonly ClaimRecord[], options: ClaimExportOptions = {}): (string | number)[][] {
  const masked = options.masked ?? true;
  const headers: string[] = [...CLAIM_EXPORT_HEADERS, ...(masked ? [] : ['메모'])];
  const rows = list
    .filter((c) => c.deletedAt === null)
    .map((c) => {
      const row: (string | number)[] = [
        c.claimNo,
        CLAIM_STATUS_LABELS[c.status],
        CLAIM_LINE_LABELS[c.line],
        masked ? maskClaimName(c.insuredName) : c.insuredName,
        c.accidentType ? CLAIM_ACCIDENT_TYPE_LABELS[c.accidentType] : '',
        c.accidentDate ?? '',
        [...c.targets]
          .sort((a, b) => a.seq - b.seq)
          .map((t) => t.insurerName)
          .join(', '),
        c.createdAt.slice(0, 10),
        c.submittedAt?.slice(0, 10) ?? '',
        c.completedAt?.slice(0, 10) ?? '',
        c.paidAmountKrw ?? '',
        c.paidAt ?? '',
        c.reclaimOfId ? 'Y' : '',
      ];
      if (!masked) row.push(c.memo);
      return row;
    });
  return [headers, ...rows];
}

/** 엑셀이 UTF-8 로 읽게 하는 BOM. */
export const CLAIM_CSV_BOM = String.fromCharCode(0xfeff);

const FORMULA_START = /^[=+\-@\t\r]/;

function csvCell(v: string | number): string {
  if (typeof v === 'number') return String(v);
  // 엑셀 수식 주입 방지: =,+,-,@ 로 시작하는 글자는 앞에 ' 를 붙인다.
  const s = FORMULA_START.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV 문자열. 엑셀이 한글을 깨지 않게 UTF-8 BOM 을 붙이고 줄바꿈은 CRLF. */
export function claimRowsToCsv(rows: readonly (readonly (string | number)[])[]): string {
  return `${CLAIM_CSV_BOM}${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
