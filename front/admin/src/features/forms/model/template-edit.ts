// 템플릿 편집기의 순수 로직: 목록 순서 바꾸기, 새 구역·항목·당사자, 키 바꾸기 전파, 조건식 만들기·참조 찾기, 검사.
// 검사는 서버와 같은 parseTemplate 을 쓴다(저장 전 화면에서 바로 보이게). 최종 판정은 서버 저장 응답이다.
import {
  CHOICE_TYPES,
  PARTY_ROLES,
  parseTemplate,
  referencedKeys,
  type Condition,
  type FieldType,
  type PartyRole,
  type TemplateInput,
} from '@inzent/shared';

// zod 입력 타입은 조건식(lazy)을 unknown 으로 둔다. 편집기는 Condition 으로 다룬다(그대로 TemplateInput 에 들어간다)
type WithCond<T, K extends string> = Omit<T, K> & { [P in K]?: Condition };
export type TplField = WithCond<TemplateInput['fields'][number], 'required_when' | 'visible_when'>;
export type TplParty = WithCond<TemplateInput['parties'][number], 'required_when'>;
export type Tpl = Omit<TemplateInput, 'fields' | 'parties'> & { fields: TplField[]; parties: TplParty[] };

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: '한 줄 글자',
  textarea: '여러 줄 글자',
  number: '숫자',
  date: '날짜',
  time: '시각',
  phone: '전화번호',
  rrn: '주민번호',
  select: '목록에서 고르기',
  radio: '하나 고르기',
  multi_select: '여러 개 고르기',
  boolean: '예/아니오',
  rows: '반복 행(표)',
};

export const ROLE_LABEL: Record<PartyRole, string> = {
  insured: '피보험자',
  guardian_father: '친권자(부)',
  guardian_mother: '친권자(모)',
  contractor: '계약자',
  beneficiary: '수익자',
  reward_recipient: '보상금 수령인',
  claimant: '청구인',
  account_holder: '예금주',
  vet: '수의사',
};

export const isChoice = (t: string) => (CHOICE_TYPES as readonly string[]).includes(t);

export function move<T>(xs: readonly T[], i: number, delta: number): T[] {
  const j = i + delta;
  if (j < 0 || j >= xs.length) return [...xs];
  const out = [...xs];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

function freshKey(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  for (let n = 1; ; n++) if (!set.has(`${base}_${n}`)) return `${base}_${n}`;
}

export function addSection(t: Tpl): Tpl {
  const key = freshKey(
    'section',
    t.sections.map((s) => s.key),
  );
  return { ...t, sections: [...t.sections, { key, label: '새 구역' }] };
}

/** 구역 key 를 바꾸면 그 구역 항목의 section 도 바꾼다 */
export function renameSection(t: Tpl, from: string, to: string): Tpl {
  return {
    ...t,
    sections: t.sections.map((s) => (s.key === from ? { ...s, key: to } : s)),
    fields: t.fields.map((f) => (f.section === from ? { ...f, section: to } : f)),
  };
}

/** 항목이 남은 구역은 지우지 않는다(항목이 갈 곳이 없어진다) */
export function removeSection(t: Tpl, key: string): Tpl {
  if (t.fields.some((f) => f.section === key)) return t;
  return { ...t, sections: t.sections.filter((s) => s.key !== key) };
}

export function addField(t: Tpl, section: string): { tpl: Tpl; key: string } {
  const key = freshKey('new_field', [...t.fields.map((f) => f.key), ...(t.contextKeys ?? [])]);
  // 구역 안 마지막 항목 뒤에 넣는다(구역별로 묶어 보이게)
  const last = t.fields.map((f) => f.section).lastIndexOf(section);
  const field: TplField = { key, type: 'text', label: '새 항목', section };
  const fields = [...t.fields];
  fields.splice(last < 0 ? fields.length : last + 1, 0, field);
  return { tpl: { ...t, fields }, key };
}

/** 같은 구역 안에서 위·아래 항목과 자리 바꾸기 */
export function moveField(t: Tpl, key: string, delta: -1 | 1): Tpl {
  const i = t.fields.findIndex((f) => f.key === key);
  const f = t.fields[i];
  if (!f) return t;
  let j = i + delta;
  while (j >= 0 && j < t.fields.length && t.fields[j]!.section !== f.section) j += delta;
  if (j < 0 || j >= t.fields.length) return t;
  return { ...t, fields: move(t.fields, i, j - i) };
}

/** 종류를 바꿀 때 그 종류에 쓸 수 없는 속성을 뺀다(서버 검사에 걸리지 않게) */
export function changeFieldType(f: TplField, type: FieldType): TplField {
  const next: TplField = { ...f, type };
  if (!isChoice(type)) {
    delete next.options;
    delete next.codeGroup;
  } else if (!next.options && !next.codeGroup) next.options = [{ value: 'option_1', label: '선택지 1' }];
  if (type !== 'text' && type !== 'textarea') delete next.maxLength;
  if (type !== 'number') {
    delete next.min;
    delete next.max;
  }
  if (type === 'rows') {
    next.columns = next.columns ?? [{ key: 'item', type: 'text', label: '내용' }];
    next.maxRows = next.maxRows ?? 10;
    delete next.sensitive;
  } else {
    delete next.columns;
    delete next.maxRows;
  }
  if (type === 'rrn') next.sensitive = true;
  return next;
}

/** 조건식 안의 field 참조를 바꾼다 */
export function renameInCondition(c: Condition, from: string, to: string): Condition {
  if ('all' in c) return { all: c.all.map((x) => renameInCondition(x, from, to)) };
  if ('any' in c) return { any: c.any.map((x) => renameInCondition(x, from, to)) };
  if ('not' in c) return { not: renameInCondition(c.not, from, to) };
  return c.field === from ? { ...c, field: to } : c;
}

/** 항목 key 바꾸기: 다른 항목·당사자 조건식의 참조도 같이 바꾼다 */
export function renameField(t: Tpl, from: string, to: string): Tpl {
  const re = (c: Condition | undefined) => (c ? renameInCondition(c, from, to) : undefined);
  const strip = <T extends object>(o: T) =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
  return {
    ...t,
    fields: t.fields.map((f) =>
      strip({
        ...f,
        key: f.key === from ? to : f.key,
        visible_when: re(f.visible_when),
        required_when: re(f.required_when),
      }),
    ),
    parties: t.parties.map((p) => strip({ ...p, required_when: re(p.required_when) })),
  };
}

/** 이 key 를 조건식에서 쓰는 곳(지우기 전 안내) */
export function referencesTo(t: Tpl, key: string): string[] {
  const out: string[] = [];
  for (const f of t.fields)
    for (const [name, c] of [
      ['보일 조건', f.visible_when],
      ['필수 조건', f.required_when],
    ] as const)
      if (c && referencedKeys(c).includes(key)) out.push(`${f.label} · ${name}`);
  for (const p of t.parties)
    if (p.required_when && referencedKeys(p.required_when).includes(key)) out.push(`${p.label} · 필수 조건`);
  return out;
}

export function addParty(t: Tpl): Tpl {
  const used = new Set(t.parties.map((p) => p.role));
  const role = PARTY_ROLES.find((r) => !used.has(r));
  if (!role) return t;
  return { ...t, parties: [...t.parties, { role, label: ROLE_LABEL[role] }] };
}

/** 당사자를 지우면 다른 당사자의 same_as 에서도 뺀다 */
export function removeParty(t: Tpl, role: PartyRole): Tpl {
  return {
    ...t,
    parties: t.parties
      .filter((p) => p.role !== role)
      .map((p) => (p.same_as?.includes(role) ? { ...p, same_as: p.same_as.filter((r) => r !== role) } : p)),
  };
}

/** 당사자 역할 바꾸기: 다른 당사자의 same_as 참조도 바꾼다 */
export function changePartyRole(t: Tpl, from: PartyRole, to: PartyRole): Tpl {
  return {
    ...t,
    parties: t.parties.map((p) => ({
      ...(p.role === from ? { ...p, role: to } : p),
      ...(p.same_as ? { same_as: p.same_as.map((r) => (r === from ? to : r)) } : {}),
    })),
  };
}

export type CondKind = 'eq' | 'ne' | 'in' | 'filled' | 'has' | 'all' | 'any' | 'not';
export const COND_LABEL: Record<CondKind, string> = {
  eq: '값이 같을 때',
  ne: '값이 다를 때',
  in: '값이 다음 중 하나일 때',
  filled: '입력 여부',
  has: '여러 개 고르기에 포함될 때',
  all: '모두 맞을 때(그리고)',
  any: '하나라도 맞을 때(또는)',
  not: '다음이 아닐 때',
};

export const condKind = (c: Condition): CondKind =>
  (['all', 'any', 'not', 'eq', 'ne', 'in', 'filled', 'has'] as const).find((k) => k in c)!;

/** 조건식 종류를 바꾼다. 묶음(all·any·not)은 지금 조건을 안에 넣고, 단순 조건은 참조 항목을 이어받는다 */
export function changeCondKind(c: Condition, kind: CondKind, firstField: string): Condition {
  const field = 'field' in c ? c.field : firstField;
  switch (kind) {
    case 'all':
    case 'any': {
      const inner = 'all' in c ? c.all : 'any' in c ? c.any : [c];
      return kind === 'all' ? { all: inner } : { any: inner };
    }
    case 'not':
      return { not: c };
    case 'eq':
      return { field, eq: 'eq' in c ? c.eq : 'ne' in c ? c.ne : true };
    case 'ne':
      return { field, ne: 'ne' in c ? c.ne : 'eq' in c ? c.eq : true };
    case 'in':
      return { field, in: 'in' in c ? c.in : ['eq' in c ? c.eq : ''] };
    case 'filled':
      return { field, filled: true };
    case 'has':
      return { field, has: 'has' in c ? c.has : '' };
  }
}

/** 조건에서 고를 수 있는 참조: 템플릿 항목(자기 자신 빼고)과 contextKeys */
export function conditionKeys(t: Tpl, self?: string): { value: string; label: string }[] {
  return [
    ...t.fields.filter((f) => f.key !== self).map((f) => ({ value: f.key, label: `${f.label} (${f.key})` })),
    ...(t.contextKeys ?? []).map((k) => ({ value: k, label: `${k} (청구 기본값)` })),
  ];
}

export function templateIssues(t: Tpl): string[] {
  const r = parseTemplate(t, { lines: 'any' });
  return r.ok ? [] : r.issues;
}
