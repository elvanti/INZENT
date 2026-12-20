// 보험사 원본 양식 위 오버레이(2026-11-28): 양식 배치(fieldMap, shared SeedClaimFormLayoutSchema)를 청구 값으로 풀어 front/pdf OverlayField 로 만든다.
// UI·네트워크 비의존 순수 함수. 평문 값은 호출자(flow) 메모리에서만 다룬다.
// 쪽 번호: 배치는 1부터, front/pdf 는 0부터.
// 값 출처: field.<key>[.year|.month|.day](청구 값) · party.<역할>.<항목>(청구 당사자 스냅숏) · table(반복 행).
// 주민번호·생년월일은 당사자와 연결된 등록 고객 정보에서 가져온다(2026-11-28 사용자 결정 — 청구 스냅숏만 읽는 0024 M1 의 예외).
// 그 밖에 출처가 없는 항목(계좌 등)은 찍지 않고 missing 에 모은다.
import { claimSignaturePlan } from '../model/signatures';
import type { OverlayField } from '@inzent/pdf';
import type { ClaimTemplate, Field } from '@inzent/shared';

type Values = Record<string, unknown>;
export interface OverlayParty {
  role: string;
  sameAsRole: string | null;
  name: string | null;
  phone: string | null;
  jobText: string | null;
  workplace: string | null;
  address: string | null;
}
/** 등록 고객에서 가져온 신원(주민번호는 13자리 전체 또는 가린 "900101-1******", 생년월일 YYYY-MM-DD) */
export interface OverlayIdentity {
  rrn: string | null;
  birthDate: string | null;
}
export interface OverlayInputs {
  fieldMap: Record<string, unknown>[];
  template: ClaimTemplate;
  values: Values;
  parties: OverlayParty[];
  /** 당사자 목록이 비었을 때 피보험자 이름 */
  insuredName: string;
  /** 역할별 서명 PNG */
  signatures: Record<string, Uint8Array>;
  /** 역할별 등록 고객 신원(연결된 고객이 없으면 없음) */
  identities?: Record<string, OverlayIdentity>;
  /** 작성일(claim.written_date) YYYY-MM-DD. 없으면 오늘 */
  writtenDate?: string;
  /** 청구의 사고일 YYYY-MM-DD(청구 작성 첫 화면). 템플릿 accident_date 가 비었을 때 쓴다 */
  accidentDate?: string | null;
  /** 청구의 사고 유형(disease·injury·traffic). claim.accident_type 체크칸 */
  accidentType?: string | null;
}
export interface BaseOverlay {
  fields: OverlayField[];
  /** fields 와 같은 순서의 사람이 읽는 이름(넘침 안내용) */
  labels: string[];
  /** 배치에 있지만 청구 스냅숏에 값 출처가 없는 항목(예: party.insured.rrn) */
  missing: string[];
  /** 원본 양식에 들어가지 않는 행의 위치와 사유. 실제 내용은 별지를 만들 때에만 읽는다. */
  droppedRows: { key: string; index: number; label: string; reason: 'no_table' | 'full' }[];
}

interface Item {
  source: string;
  kind: 'text' | 'check' | 'signature' | 'digits';
  page: number;
  x: number;
  y: number;
  w?: number;
  size?: number;
  value?: string;
  cells?: number;
  skip?: number;
  lines?: number;
}
interface Table {
  source: string;
  kind: 'table';
  page: number;
  rows: number[];
  size?: number;
  match?: { key: string; in: string[] };
  columns: {
    key: string;
    x: number;
    dy?: number;
    w?: number;
    kind?: 'text' | 'check' | 'digits';
    value?: string;
    cells?: number;
    lines?: number;
    map?: Record<string, string>;
    fallbackKey?: string;
  }[];
}

const DEFAULT_SIZE = 9;
const PART = { year: [0, 4], yy: [2, 4], month: [5, 7], day: [8, 10] } as const;
const datePart = (v: unknown, part?: string): string | null => {
  if (typeof v !== 'string') return null;
  if (!part) return v;
  // 시각(HH:MM)의 "시" 칸
  if (part === 'hour') return /^\d{2}:\d{2}/.test(v) ? v.slice(0, 2) : null;
  const r = PART[part as keyof typeof PART];
  return r && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.slice(r[0], r[1]) : null;
};
/** 오늘(이 기기 현지 날짜) YYYY-MM-DD */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const formatPhone = (d: string) =>
  d.length === 11
    ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`
    : d.length === 10
      ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`
      : d;

/** 값 → 찍을 글자(선택형은 선택지 이름) */
function textOf(f: Pick<Field, 'type' | 'options'> | undefined, v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  const label = (x: unknown) => f?.options?.find((o) => o.value === x)?.label ?? String(x);
  if (Array.isArray(v)) return v.length ? v.map(label).join(', ') : null;
  if (typeof v === 'boolean') return v ? '예' : '아니오';
  return label(v);
}
/** check 칸: value 가 있으면 같을 때(여러 선택은 포함), 없으면 값이 있을 때 */
function checked(v: unknown, value: string | undefined): boolean {
  if (value === undefined) return v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
  if (Array.isArray(v)) return v.includes(value);
  if (typeof v === 'boolean') return String(v) === value;
  return v === value;
}

export function buildBaseOverlay(input: OverlayInputs): BaseOverlay {
  const fields: OverlayField[] = [];
  const labels: string[] = [];
  const missing = new Set<string>();
  /** 원본에 한 번이라도 찍힌 서명자 역할 */
  const placed = new Set<string>();
  const tables: Table[] = [];
  const byKey = new Map(input.template.fields.map((f) => [f.key, f]));
  const plan = claimSignaturePlan(input.template, input.values, input.accidentType, { items: input.parties });
  const parties = new Map(input.parties.map((p) => [p.role, p]));
  // 수익자 당사자 행이 없고 청구 내용의 "피보험자와 수익자의 관계"가 본인이면 피보험자와 같은 사람이다(당사자 자동 채움의 기본값과 같다).
  // 당사자를 등록하지 않고 서명까지 받은 청구도 수익자 칸(이름·주민번호·서명)이 채워진다(2026-12-15 삼성생명 제보)
  if (!parties.has('beneficiary') && input.values.beneficiary_relation === 'self')
    parties.set('beneficiary', {
      role: 'beneficiary',
      sameAsRole: 'insured',
      name: null,
      phone: null,
      jobText: null,
      workplace: null,
      address: null,
    });
  // 원본 양식에 친권자 칸이 한쪽(부 또는 모)만 있는데 단독 친권자가 다른 쪽이면 그 칸이 단독 친권자 칸이다
  // (게시된 보험사 배치 다수가 '법정대리인' 칸을 부 출처로만 잡았다). 공동 친권은 바꾸지 않는다
  const mapped = new Set(input.fieldMap.map((f) => String((f as { source?: string }).source ?? '').split('.')[1]));
  const guardianSlot: Record<string, string> = {};
  for (const [slot, other] of [
    ['guardian_father', 'guardian_mother'],
    ['guardian_mother', 'guardian_father'],
  ] as const)
    if (mapped.has(slot) && !mapped.has(other) && plan.roles.includes(other) && !plan.roles.includes(slot))
      guardianSlot[slot] = other;
  const roleOf = (role: string) => guardianSlot[role] ?? role;
  const partyOf = (role: string): OverlayParty | undefined => {
    const p = parties.get(role);
    return p?.sameAsRole ? (parties.get(p.sameAsRole) ?? p) : p;
  };
  const identityOf = (role: string): OverlayIdentity | undefined => {
    const p = parties.get(role);
    return input.identities?.[p?.sameAsRole ?? role];
  };
  const partyValue = (role: string, attr: string): string | null | undefined => {
    const p = partyOf(role);
    const id = identityOf(role);
    const rrnDigits = id?.rrn?.replace(/[^0-9*]/g, '') ?? '';
    const birth = id?.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(id.birthDate) ? id.birthDate : null;
    switch (attr) {
      case 'rrn':
        // 보험사 청구에는 13자리 전체가 필요하다(2026-11-28 사용자) — 가린 번호는 찍지 않고 missing(flow 가 막는다)
        return /^\d{13}$/.test(rrnDigits) ? `${rrnDigits.slice(0, 6)}-${rrnDigits.slice(6)}` : undefined;
      case 'rrn_front':
        return rrnDigits.length >= 6 ? rrnDigits.slice(0, 6) : null;
      case 'birth_sex':
        return rrnDigits.length >= 7 ? `${rrnDigits.slice(0, 6)}-${rrnDigits[6]}` : null;
      case 'birth':
        return birth ? birth.replace(/-/g, '.') : null;
      case 'birth_year':
        return birth?.slice(0, 4) ?? null;
      case 'birth_month':
        return birth?.slice(5, 7) ?? null;
      case 'birth_day':
        return birth?.slice(8, 10) ?? null;
      case 'name':
        return p?.name ?? ((parties.get(role)?.sameAsRole ?? role) === 'insured' ? input.insuredName : null);
      case 'phone':
        return p?.phone ? formatPhone(p.phone) : null;
      case 'address':
        return p?.address ?? null;
      case 'job':
        return p?.jobText ?? null;
      case 'workplace':
        return p?.workplace ?? null;
      // 보험금 받을 계좌(청구 값 payout_*): "계좌번호 직접 기재"일 때만 찍는다. "기존 등록 계좌"면 비워 두어 보험사가 등록 계좌로 지급
      case 'bank_name':
      case 'account_number':
      case 'account_holder': {
        if (input.values.payout_account_mode !== 'direct') return null;
        const key = {
          bank_name: 'payout_bank',
          account_number: 'payout_account_number',
          account_holder: 'payout_account_holder',
        }[attr];
        const v = input.values[key];
        return typeof v === 'string' && v ? v : null;
      }
      default:
        return undefined; // 스냅숏에 없는 항목
    }
  };
  const pushText = (
    label: string,
    page: number,
    x: number,
    y: number,
    text: string,
    size: number,
    w?: number,
    lines?: number,
  ) => {
    fields.push({
      kind: 'text',
      page: page - 1,
      x,
      y,
      text,
      size,
      minSize: Math.min(size, 5),
      ...(w ? { maxWidth: w } : {}),
      ...(w && lines ? { maxLines: lines, valign: 'middle' as const } : {}),
    });
    labels.push(label);
  };
  // 칸 나눔: 숫자·영문만(질병코드 K02.1 → K021), 칸마다 한 글자(skip: 앞에서 건너뛸 글자 수)
  const pushDigits = (
    label: string,
    page: number,
    x: number,
    y: number,
    text: string,
    size: number,
    w: number | undefined,
    cells: number,
    skip = 0,
  ) => {
    const step = (w ?? cells * 10) / cells;
    [...text.replace(/[^0-9A-Za-z]/g, '').slice(skip, skip + cells)].forEach((c, i) =>
      pushText(label, page, x + i * step, y, c, size),
    );
  };
  const pushCheck = (label: string, page: number, x: number, y: number, size: number) => {
    fields.push({ kind: 'check', page: page - 1, x, y, size, checked: true });
    labels.push(label);
  };

  // 한 값을 여러 digits 칸 묶음으로 나눠 찍는 항목(같은 출처·쪽·줄): skip 순서
  const groupKey = (it: Item) => `${it.source}|${it.page}|${it.y}`;
  const digitGroups = new Map<string, number[]>();
  for (const raw of input.fieldMap)
    if (raw.kind === 'digits') {
      const it = raw as unknown as Item;
      digitGroups.set(
        groupKey(it),
        [...(digitGroups.get(groupKey(it)) ?? []), it.skip ?? 0].sort((p, q) => p - q),
      );
    }

  for (const raw of input.fieldMap) {
    if (raw.kind === 'table') {
      tables.push(raw as unknown as Table);
      continue;
    }
    const it = raw as unknown as Item;
    const size = it.size ?? DEFAULT_SIZE;
    const [head, a, b] = it.source.split('.');
    if (it.kind === 'signature') {
      // 같은 사람(sameAsRole, 예: 수익자 = 피보험자)은 그 사람의 서명을 그 칸에도 — 서명 화면도 한 번만 받는다
      const role = roleOf(a!);
      const signer = plan.sources.get(role);
      const png = input.signatures[signer ?? role];
      if (!png && signer) missing.add(it.source);
      if (png) {
        placed.add(signer ?? role);
        const width = it.w ?? 60;
        fields.push({ kind: 'image', page: it.page - 1, x: it.x, y: it.y, width, height: width * 0.4, png });
        labels.push(it.source);
      }
      continue;
    }
    let v: unknown;
    let f: Field | undefined;
    if (head === 'field') {
      f = byKey.get(a!);
      // 사고일: 템플릿 항목(사고정보 직접 입력의 "사고(발병)일")이 비었으면 청구의 사고일(청구 작성 첫 화면)
      const raw = a === 'accident_date' && !input.values[a!] ? input.accidentDate : input.values[a!];
      v = b ? datePart(raw, b) : raw;
    } else if (head === 'claim') {
      v = a === 'accident_type' ? (input.accidentType ?? null) : datePart(input.writtenDate ?? today(), b);
    } else {
      v = partyValue(roleOf(a!), b!);
      if (v === undefined) {
        missing.add(it.source);
        continue;
      }
    }
    if (it.kind === 'check') {
      if (checked(v, it.value)) pushCheck(it.source, it.page, it.x, it.y, size);
      continue;
    }
    const text = textOf(b && head === 'field' ? undefined : f, v);
    if (text === null) continue;
    if (it.kind === 'digits' && it.cells) {
      const group = digitGroups.get(groupKey(it))!;
      const nth = group.indexOf(it.skip ?? 0);
      if (b === 'phone' && head === 'party' && group.length > 1) {
        // 전화는 10·11자리에 따라 묶음 길이가 달라 고정 skip 대신 "-" 묶음 순서대로 칸을 채운다. 묶음을 못 나누면 첫 칸 자리에 글자로
        const parts = text.split('-');
        if (parts.length === group.length)
          pushDigits(it.source, it.page, it.x, it.y, parts[nth]!, size, it.w, it.cells);
        else if (nth === 0) pushText(it.source, it.page, it.x, it.y, text, size);
      } else if (group.length === 1 && text.replace(/[^0-9A-Za-z]/g, '').length - (it.skip ?? 0) > it.cells)
        // 칸보다 긴 값(긴 계좌번호 등)은 뒷자리를 버리지 않고 칸 줄에 글자로 찍는다
        pushText(it.source, it.page, it.x, it.y, text, size, it.w);
      else pushDigits(it.source, it.page, it.x, it.y, text, size, it.w, it.cells, it.skip);
    } else pushText(it.source, it.page, it.x, it.y, text, size, it.w, it.lines);
  }
  // 서명 칸이 있는 원본 양식에 필수 친권자 서명이 한 곳도 찍히지 않았으면 빠진 것으로 본다(보호자 서명 없는 미성년 청구서가 준비되지 않게)
  if (input.fieldMap.some((f) => f.kind === 'signature'))
    for (const role of plan.roles)
      if (role.startsWith('guardian_') && !placed.has(role)) missing.add(`party.${role}.signature`);

  // 표: 입력 행을 배치 순서대로 첫 번째로 맞는 표의 빈 줄에 한 번만(넘치는 행은 원본에 안 찍힘 — 자체 서식에는 있음)
  const droppedRows: BaseOverlay['droppedRows'] = [];
  const used = new Map<Table, number>();
  for (const t of tables) used.set(t, 0);
  for (const f of input.template.fields) {
    if (f.type !== 'rows') continue;
    const key = f.key;
    const value = input.values[key];
    if (!Array.isArray(value)) continue;
    const rows = value as Values[];
    rows.forEach((row, ri) => {
      const matching = tables.filter(
        (x) => x.source === 'field.' + key && (!x.match || x.match.in.includes(String(row[x.match.key]))),
      );
      const t = matching.find((x) => used.get(x)! < x.rows.length);
      if (!t) {
        droppedRows.push({
          key,
          index: ri,
          label: f.label + ' ' + String(ri + 1) + '번째 행',
          reason: matching.length ? 'full' : 'no_table',
        });
        return;
      }
      const y = t.rows[used.get(t)!]!;
      used.set(t, used.get(t)! + 1);
      const size = t.size ?? 7;
      for (const c of t.columns) {
        const [ck, part] = c.key.split('.');
        const col = f?.columns?.find((x) => x.key === ck);
        const v = part ? datePart(row[ck!], part) : row[ck!];
        const yy = y + (c.dy ?? 0);
        if (c.kind === 'check') {
          if (checked(v, c.value)) pushCheck(`${t.source}[${ri + 1}].${c.key}`, t.page, c.x, yy, size);
          continue;
        }
        const fb = c.fallbackKey;
        const text =
          c.map && typeof v === 'string' && c.map[v] !== undefined
            ? c.map[v]!
            : c.map && fb
              ? textOf(
                  f?.columns?.find((x) => x.key === fb),
                  row[fb],
                )
              : textOf(part ? undefined : col, v);
        if (text === null) continue;
        const label = `${t.source}[${ri + 1}].${c.key}`;
        if (c.kind === 'digits' && c.cells) pushDigits(label, t.page, c.x, yy, text, size, c.w, c.cells);
        else pushText(label, t.page, c.x, yy, text, size, c.w, c.lines);
      }
    });
  }
  return { fields, labels, missing: [...missing], droppedRows };
}
