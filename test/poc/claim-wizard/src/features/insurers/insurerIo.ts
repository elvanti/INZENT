// 보험사 목록 가져오기·내보내기(JSON, CSV). 밖에서 온 파일은 형식을 검증한 뒤에만 목록에 넣는다.
import { InsurerSchema, normalizeInsurer, type Insurer } from '../../data/insurers';
import { parseCsv, toCsv } from '../../lib/csv';

export const CSV_COLUMNS = [
  'name',
  'dispatchMode',
  'faxNumber',
  'callCenterPhone',
  'supportedLines',
  'formCode',
  'category',
  'hasDentalInsurance',
] as const;

export type ImportResult = { ok: true; insurers: Insurer[]; skipped: string[] } | { ok: false; error: string };

function validate(rows: readonly unknown[]): { insurers: Insurer[]; skipped: string[] } {
  const insurers: Insurer[] = [];
  const skipped: string[] = [];
  rows.forEach((row, index) => {
    const parsed = InsurerSchema.safeParse(row);
    if (parsed.success) insurers.push(normalizeInsurer(parsed.data));
    else {
      const first = parsed.error.issues[0];
      skipped.push(`${index + 1}번째 항목: ${first ? `${first.path.join('.')} ${first.message}` : '형식 오류'}`);
    }
  });
  return { insurers, skipped };
}

export function parseInsurerJson(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: `JSON 문법 오류: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!Array.isArray(data)) return { ok: false, error: 'JSON 파일은 보험사 배열 형식이어야 합니다.' };
  return { ok: true, ...validate(data) };
}

function dentalFlag(cell: string | undefined): boolean | undefined {
  if (!cell) return undefined;
  return ['true', 'y', '1'].includes(cell.toLowerCase());
}

/** idPrefix 는 새로 만드는 id 가 기존 것과 겹치지 않게 하는 접두어. */
export function parseInsurerCsv(text: string, idPrefix: string): ImportResult {
  const rows = parseCsv(text);
  const body = rows[0]?.[0]?.toLowerCase() === 'name' ? rows.slice(1) : rows;
  if (body.length === 0) return { ok: false, error: 'CSV 에 보험사 행이 없습니다.' };
  const objects = body.map((cols, index) => ({
    id: `${idPrefix}_${index + 1}`,
    name: cols[0] ?? '',
    dispatchMode: cols[1] === 'file_only' ? 'file_only' : 'direct_fax',
    faxNumber: cols[2] || undefined,
    callCenterPhone: cols[3] ?? '',
    supportedLines: cols[4] ? cols[4].split('|').map((l) => l.trim()) : ['non_life'],
    formCode: cols[5] ?? '',
    category: cols[6] || undefined,
    hasDentalInsurance: dentalFlag(cols[7]),
  }));
  return { ok: true, ...validate(objects) };
}

export function insurersToCsv(list: readonly Insurer[]): string {
  const rows = list.map((i) => [
    i.name,
    i.dispatchMode,
    i.faxNumber ?? '',
    i.callCenterPhone,
    i.supportedLines.join('|'),
    i.formCode,
    i.category,
    i.hasDentalInsurance,
  ]);
  // 엑셀이 한글을 깨뜨리지 않게 BOM 을 붙인다.
  return `\uFEFF${toCsv([CSV_COLUMNS, ...rows])}`;
}

const nameKey = (name: string) => name.replace(/\s+/g, '');

/** merge: 이름이 같은 보험사는 가져온 값으로 덮어쓰되 id 는 유지한다. replace: 가져온 목록으로 바꾼다. */
export function mergeInsurers(
  current: readonly Insurer[],
  incoming: readonly Insurer[],
  mode: 'merge' | 'replace',
): Insurer[] {
  if (mode === 'replace') return [...incoming];
  const byName = new Map(current.map((i) => [nameKey(i.name), i]));
  for (const item of incoming) {
    const existing = byName.get(nameKey(item.name));
    byName.set(nameKey(item.name), existing ? normalizeInsurer({ ...existing, ...item, id: existing.id }) : item);
  }
  return [...byName.values()];
}
