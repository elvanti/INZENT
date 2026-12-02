// 엑셀 일괄 등록(F04, TASK-045) 검증. 파일을 여는 일은 브라우저가 한다(xlsx 파싱은 호출자).
// 이 파일은 '머리글 한 줄 + 데이터 행'을 문자열 표로 받아 행마다 검증·중복 판정한 리포트를 만든다.
//
// 주민번호 13자리: 엑셀에 '주민등록번호' 열이 있으면 이 엔진은 앞6+뒤1만 떼어 쓰고 나머지는 버린다.
// 전체 값은 호출자가 rrnFullColumn 열을 보고 브라우저에서 바로 공개키로 암호화한다(scope-draft §5-4, D-024).
import { findDuplicatesOf } from './dedup.js';
import { emptyToNull } from './normalize.js';
import type { Customer, CustomerFieldError, CustomerFields, CustomerInput } from './types.js';
import { validateCustomerInput } from './validate.js';

/** 엑셀에서 받는 열. rrnFull 은 저장 필드가 아니라 앞6+뒤1 을 떼어 내는 원천이다. */
export type ImportColumn = keyof CustomerInput | 'rrnFull';

/**
 * 머리글 → 열. 공백·괄호·* 를 뺀 글자로 비교한다. [제안] 양식 머리글은 아직 정하지 않았다.
 * 앞에 있는 이름이 양식에 쓰는 대표 머리글이다(downloadable template 용).
 */
export const IMPORT_COLUMN_ALIASES: Record<ImportColumn, readonly string[]> = {
  name: ['이름', '고객명', '성명'],
  phone: ['연락처', '전화번호', '휴대폰', '휴대전화', '핸드폰'],
  birthDate: ['생년월일'],
  gender: ['성별'],
  rrnFull: ['주민등록번호', '주민번호'],
  rrnFront6: ['주민번호앞자리', '주민번호앞6자리', '주민등록번호앞자리'],
  rrnBack1: ['주민번호뒷자리첫숫자', '주민번호뒤1자리', '주민등록번호뒷자리첫숫자'],
  customerType: ['고객구분', '구분'],
  jobCode: ['직업코드'],
  jobText: ['직업'],
  workplaceName: ['직장명', '직장', '회사명'],
  homeAddress: ['자택주소', '주소'],
  homeAddressDetail: ['자택상세주소', '상세주소'],
  officeAddress: ['직장주소'],
  officeAddressDetail: ['직장상세주소'],
  isDriver: ['운전여부', '운전'],
  drivingType: ['운전구분'],
  memo: ['메모', '비고'],
};

/** 한 번에 받는 행 수 상한 [제안]. 문서에 없다. */
export const IMPORT_MAX_ROWS = 1000;

const headerKey = (h: string) => h.normalize('NFC').replace(/[\s()*·._-]/g, '');

export interface HeaderMapping {
  /** 열 번호 → 열. */
  columns: Map<number, ImportColumn>;
  /** 알아보지 못한 머리글(무시한다). */
  unknownHeaders: string[];
  /** 같은 열로 읽히는 머리글이 둘 이상이면 앞의 것만 쓴다. */
  duplicateHeaders: string[];
  /** 주민등록번호 전체 열의 번호. 호출자가 이 열을 암호화한다. 없으면 null. */
  rrnFullColumn: number | null;
  /** 이름 열이 없으면 false(전체 거부). */
  hasName: boolean;
}

export function mapImportHeaders(header: readonly string[]): HeaderMapping {
  const lookup = new Map<string, ImportColumn>();
  for (const [col, aliases] of Object.entries(IMPORT_COLUMN_ALIASES) as [ImportColumn, readonly string[]][]) {
    for (const a of aliases) lookup.set(headerKey(a), col);
  }
  const columns = new Map<number, ImportColumn>();
  const seen = new Set<ImportColumn>();
  const unknownHeaders: string[] = [];
  const duplicateHeaders: string[] = [];
  header.forEach((raw, i) => {
    const key = headerKey(raw ?? '');
    if (key === '') return;
    const col = lookup.get(key);
    if (!col) unknownHeaders.push(raw);
    else if (seen.has(col)) duplicateHeaders.push(raw);
    else {
      seen.add(col);
      columns.set(i, col);
    }
  });
  let rrnFullColumn: number | null = null;
  for (const [i, c] of columns) if (c === 'rrnFull') rrnFullColumn = i;
  return { columns, unknownHeaders, duplicateHeaders, rrnFullColumn, hasName: seen.has('name') };
}

const YES = new Set(['예', '네', 'y', 'yes', 'o', '1', 'true', '운전', '함']);
const NO = new Set(['아니오', '아니요', 'n', 'no', 'x', '0', 'false', '안함', '미운전']);

/** 셀 글자를 CustomerInput 값으로 바꾼다. 못 알아보면 원문을 남겨 검증이 오류를 내게 한다. */
function cellToInput(col: Exclude<ImportColumn, 'rrnFull'>, cell: string, input: CustomerInput): string | null {
  switch (col) {
    case 'gender': {
      const g = cell.toLowerCase();
      if (['남', '남자', 'm', '1'].includes(g)) input.gender = 'M';
      else if (['여', '여자', 'f', '2'].includes(g)) input.gender = 'F';
      else return '성별은 남·여로 입력해 주세요.';
      return null;
    }
    case 'customerType':
      if (['관리', '관리고객', 'managed'].includes(cell)) input.customerType = 'managed';
      else if (['가망', '가망고객', 'prospect'].includes(cell)) input.customerType = 'prospect';
      else return '고객 구분은 관리·가망으로 입력해 주세요.';
      return null;
    case 'isDriver': {
      const v = cell.toLowerCase();
      if (YES.has(v)) input.isDriver = true;
      else if (NO.has(v)) input.isDriver = false;
      else return '운전 여부는 예·아니오로 입력해 주세요.';
      return null;
    }
    case 'drivingType': {
      const t = ({ 영업용: 'commercial', 자가용: 'private', 비운전: 'none' } as const)[cell as '영업용'];
      if (!t) return '운전 구분은 영업용·자가용·비운전으로 입력해 주세요.';
      input.drivingType = t;
      return null;
    }
    default:
      input[col] = cell;
      return null;
  }
}

/** '900101-1234567' → 앞6·뒤1. 13자리가 아니면 null. 뒤 6자리는 돌려주지 않는다. */
export function splitRrnPrefix(cell: string): { rrnFront6: string; rrnBack1: string } | null {
  const digits = cell.replace(/\D/g, '');
  if (digits.length !== 13) return null;
  return { rrnFront6: digits.slice(0, 6), rrnBack1: digits.slice(6, 7) };
}

export interface ImportRowResult {
  /** 엑셀 행 번호(머리글 = 1행). */
  rowNumber: number;
  ok: boolean;
  value: CustomerFields | null;
  errors: CustomerFieldError[];
  /** 이미 등록된 고객 중 중복(경고, 등록은 막지 않는다). */
  duplicateOfIds: string[];
  /** 같은 파일 안에서 앞서 나온 중복 행 번호(경고). */
  duplicateOfRows: number[];
}

export interface ImportReport {
  /** 머리글 때문에 전체를 받지 못하면 그 이유. 있으면 rows 는 비어 있다. */
  fatal: string | null;
  headers: HeaderMapping;
  rows: ImportRowResult[];
  summary: { total: number; ok: number; failed: number; duplicates: number; skippedBlank: number };
}

const emptySummary = { total: 0, ok: 0, failed: 0, duplicates: 0, skippedBlank: 0 };

/**
 * 엑셀 표를 검증한다. table[0] 은 머리글. 빈 행은 건너뛴다.
 * existing 은 중복 판정에 쓸 이미 등록된 고객(같은 테넌트, 볼 수 있는 범위)이다.
 */
export function buildImportReport(table: readonly (readonly string[])[], existing: readonly Customer[]): ImportReport {
  const headers = mapImportHeaders(table[0] ?? []);
  if (!headers.hasName) {
    return { fatal: "'이름' 열이 없습니다. 양식의 머리글을 확인해 주세요.", headers, rows: [], summary: emptySummary };
  }
  const dataRows = table.slice(1);
  if (dataRows.length > IMPORT_MAX_ROWS) {
    return {
      fatal: `한 번에 ${IMPORT_MAX_ROWS}행까지 등록할 수 있습니다. 파일을 나눠 주세요.`,
      headers,
      rows: [],
      summary: emptySummary,
    };
  }

  const rows: ImportRowResult[] = [];
  let skippedBlank = 0;
  const okSoFar: { rowNumber: number; value: CustomerFields }[] = [];

  dataRows.forEach((cells, idx) => {
    const rowNumber = idx + 2;
    if (cells.every((c) => emptyToNull(c) === null)) {
      skippedBlank += 1;
      return;
    }
    const input: CustomerInput = { name: '' };
    const cellErrors: CustomerFieldError[] = [];
    let fullRrn: string | null = null;
    for (const [i, col] of headers.columns) {
      const cell = emptyToNull(cells[i] ?? '');
      if (cell === null) continue;
      if (col === 'rrnFull') {
        fullRrn = cell;
        continue;
      }
      const err = cellToInput(col, cell, input);
      if (err) cellErrors.push({ field: col, message: err });
    }
    if (fullRrn !== null) {
      const prefix = splitRrnPrefix(fullRrn);
      if (!prefix) cellErrors.push({ field: 'rrnFront6', message: '주민등록번호는 숫자 13자리입니다.' });
      else if (
        // 앞자리 칸도 검증과 같이 공백을 지운 값으로 비교한다('900 101' = '900101')
        (input.rrnFront6?.replace(/\s/g, '') ?? prefix.rrnFront6) !== prefix.rrnFront6 ||
        (input.rrnBack1?.replace(/\s/g, '') ?? prefix.rrnBack1) !== prefix.rrnBack1
      ) {
        cellErrors.push({ field: 'rrnFront6', message: '주민등록번호와 앞자리·뒷자리 첫 숫자 열이 다릅니다.' });
      } else {
        input.rrnFront6 = prefix.rrnFront6;
        input.rrnBack1 = prefix.rrnBack1;
      }
    }

    const v = validateCustomerInput(input);
    const errors = [...cellErrors, ...(v.ok ? [] : v.errors)];
    if (errors.length > 0 || !v.ok) {
      rows.push({ rowNumber, ok: false, value: null, errors, duplicateOfIds: [], duplicateOfRows: [] });
      return;
    }
    const duplicateOfIds = findDuplicatesOf(v.value, existing).map((c) => c.id);
    const duplicateOfRows = okSoFar
      .filter((r) => findDuplicatesOf(v.value, [asCustomer(r.value, r.rowNumber)]).length > 0)
      .map((r) => r.rowNumber);
    okSoFar.push({ rowNumber, value: v.value });
    rows.push({ rowNumber, ok: true, value: v.value, errors: [], duplicateOfIds, duplicateOfRows });
  });

  const ok = rows.filter((r) => r.ok).length;
  return {
    fatal: null,
    headers,
    rows,
    summary: {
      total: rows.length,
      ok,
      failed: rows.length - ok,
      duplicates: rows.filter((r) => r.duplicateOfIds.length > 0 || r.duplicateOfRows.length > 0).length,
      skippedBlank,
    },
  };
}

/** 파일 안 중복 비교용 임시 고객. 중복 판정에 쓰는 칸만 의미가 있다. */
function asCustomer(f: CustomerFields, rowNumber: number): Customer {
  return {
    ...f,
    id: `row-${rowNumber}`,
    tenantId: '',
    ownerUserId: '',
    createdByUserId: '',
    rrnEnc: null,
    medicalNoteEnc: null,
    createdVia: 'excel',
    version: 0,
    createdAt: '',
    updatedAt: '',
    deletedAt: null,
  };
}

/** 양식 파일 첫 줄에 쓸 대표 머리글. rrnFront6·rrnBack1 은 주민등록번호 열과 겹쳐서 뺀다. */
export function importTemplateHeaders(): string[] {
  const skip = new Set<ImportColumn>(['rrnFront6', 'rrnBack1', 'jobCode']);
  return (Object.entries(IMPORT_COLUMN_ALIASES) as [ImportColumn, readonly string[]][])
    .filter(([col]) => !skip.has(col))
    .map(([, aliases]) => aliases[0]!);
}
