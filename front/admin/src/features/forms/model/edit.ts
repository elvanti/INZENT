// 배치 편집기의 순수 로직: 칸 옮기기·폭 바꾸기·새 칸, 화면 px ↔ pt 변환, 값 출처 고르기 목록.
// 좌표는 pt·왼쪽 아래 원점(배치 JSON 그대로). 화면 이동은 위가 -y 라서 pdf.js 변환 행렬의 역으로 바꾼다.
import type { FieldMapItem, TemplateSchema } from './types';
import { PARTY_ATTR } from './labels';

/** 0.5pt 단위로 맞춘다(양식 칸 맞추기에 충분하고 JSON 이 지저분해지지 않는다) */
export const snap = (v: number) => Math.round(v * 2) / 2;

/** 화면 이동량(px) → pt 이동량. t = viewport.transform [a, b, c, d, e, f] */
export function deltaToPt(t: readonly number[], dx: number, dy: number): [number, number] {
  const [a, b, c, d] = t as [number, number, number, number];
  const det = a * d - b * c;
  return [(d * dx - c * dy) / det, (-b * dx + a * dy) / det];
}
/** 화면 점(px, 쪽 왼쪽 위 기준) → pt 좌표 */
export function pointToPt(t: readonly number[], px: number, py: number): [number, number] {
  return deltaToPt(t, px - t[4]!, py - t[5]!);
}

const nonNeg = (v: number) => Math.max(0, snap(v));

export function moveItem(item: FieldMapItem, dx: number, dy: number): FieldMapItem {
  if (item.kind === 'table')
    return {
      ...item,
      rows: (item.rows ?? []).map((y) => nonNeg(y + dy)),
      columns: (item.columns ?? []).map((c) => ({ ...c, x: nonNeg(c.x + dx) })),
    };
  return { ...item, x: nonNeg((item.x ?? 0) + dx), y: nonNeg((item.y ?? 0) + dy) };
}

/** 폭 바꾸기(글자·서명·칸 숫자). 체크·표는 폭이 없다 */
export function resizeItem(item: FieldMapItem, dw: number, base: number): FieldMapItem {
  if (item.kind === 'check' || item.kind === 'table') return item;
  return { ...item, w: Math.max(4, snap((item.w ?? base) + dw)) };
}

export interface SourceOption {
  value: string;
  label: string;
}

const DATE_PARTS = [
  ['year', '연'],
  ['month', '월'],
  ['day', '일'],
  ['yy', '연 뒤 두 자리'],
] as const;

/** 템플릿에서 고를 수 있는 값 출처. 표(반복 행) 필드는 table 칸에서만 쓴다 */
export function sourceOptions(schema: TemplateSchema | undefined, kind: FieldMapItem['kind']): SourceOption[] {
  if (!schema) return [];
  if (kind === 'table')
    return schema.fields.filter((f) => f.type === 'rows').map((f) => ({ value: `field.${f.key}`, label: f.label }));
  const out: SourceOption[] = [];
  if (kind === 'signature') {
    for (const p of schema.parties.filter((x) => x.signature))
      out.push({ value: `party.${p.role}.signature`, label: `${p.label} · 서명` });
    return out;
  }
  for (const f of schema.fields) {
    if (f.type === 'rows') continue;
    out.push({ value: `field.${f.key}`, label: f.label });
    if (f.type === 'date')
      for (const [k, l] of DATE_PARTS) out.push({ value: `field.${f.key}.${k}`, label: `${f.label} (${l})` });
    if (f.type === 'time') out.push({ value: `field.${f.key}.hour`, label: `${f.label} (시)` });
  }
  for (const p of schema.parties)
    for (const [attr, l] of Object.entries(PARTY_ATTR))
      if (attr !== 'signature') out.push({ value: `party.${p.role}.${attr}`, label: `${p.label} · ${l}` });
  out.push({ value: 'claim.written_date', label: '작성일' });
  for (const [k, l] of DATE_PARTS) out.push({ value: `claim.written_date.${k}`, label: `작성일 (${l})` });
  if (kind === 'check') out.push({ value: 'claim.accident_type', label: '사고 유형(질병·상해·교통)' });
  return out;
}

/** 체크 칸에서 고를 값(선택지). claim.accident_type 은 고정 */
export function checkValues(schema: TemplateSchema | undefined, source: string): SourceOption[] {
  if (source === 'claim.accident_type')
    return [
      { value: 'disease', label: '질병' },
      { value: 'injury', label: '상해(재해)' },
      { value: 'traffic', label: '교통' },
    ];
  const [head, key] = source.split('.');
  if (head !== 'field') return [];
  return (schema?.fields.find((f) => f.key === key)?.options ?? []).map((o) => ({ value: o.value, label: o.label }));
}

/** 이 템플릿으로 만들 수 있는 칸 종류(서명 대상 당사자가 없으면 서명 칸은 없다) */
export function usableKinds(schema: TemplateSchema | undefined): Exclude<FieldMapItem['kind'], 'table'>[] {
  return (['text', 'check', 'signature', 'digits'] as const).filter((k) => sourceOptions(schema, k).length > 0);
}

/** 새 칸: 고른 종류에 맞는 첫 출처로 만든다(출처 없이는 저장되지 않는다) */
export function newItem(
  kind: Exclude<FieldMapItem['kind'], 'table'>,
  page: number,
  x: number,
  y: number,
  schema: TemplateSchema | undefined,
): FieldMapItem {
  const source = sourceOptions(schema, kind)[0]?.value ?? 'claim.written_date';
  const base: FieldMapItem = { source, kind, page, x: nonNeg(x), y: nonNeg(y) };
  if (kind === 'digits') return { ...base, cells: 6, w: 90 };
  if (kind === 'check') {
    const v = checkValues(schema, source)[0]?.value;
    return v ? { ...base, value: v } : base;
  }
  if (kind === 'signature') return { ...base, w: 60 };
  return { ...base, w: 80 };
}

/** 종류를 바꿀 때 그 종류에 없는 속성을 빼고, 그 종류에 쓸 수 없는 출처면 첫 출처로 바꾼다(서버 형식 검사에 걸리지 않게) */
export function changeKind(
  item: FieldMapItem,
  kind: Exclude<FieldMapItem['kind'], 'table'>,
  schema: TemplateSchema | undefined,
): FieldMapItem {
  const rest = { ...item };
  delete rest.value;
  delete rest.cells;
  delete rest.skip;
  delete rest.lines;
  const options = sourceOptions(schema, kind);
  const source = options.some((o) => o.value === item.source) ? item.source : (options[0]?.value ?? item.source);
  const next: FieldMapItem = { ...rest, kind, source };
  if (kind === 'digits') next.cells = item.cells ?? 6;
  if (kind === 'check') {
    const values = checkValues(schema, source);
    const keep = source === item.source && item.value !== undefined;
    const v = keep ? item.value : values[0]?.value;
    if (v !== undefined) next.value = v;
  }
  if (kind === 'text' && item.lines !== undefined) next.lines = item.lines;
  return next;
}
