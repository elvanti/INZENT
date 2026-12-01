// 심평원 상병코드 → KCD 정규화, 치과 판별, 간편심사 주요 질병 분류.

/**
 * 심평원 출력의 상병코드는 앞에 양방 'A' / 한방 'B' 가 붙고 점이 없다('AI109' → I10.9, 'BU303' → U30.3).
 * 약국 등 상병이 없는 줄은 '$'. 접두가 없는 코드('I109', 'I10.9')도 받는다.
 */
export function normalizeHiraCode(raw: string): { kcd: string | null; medicine: '양방' | '한방' | '' } {
  const s = raw.trim().toUpperCase().replace(/\s+/g, '').replace(/\./g, '');
  let medicine: '양방' | '한방' | '' = '';
  let body = s;
  const prefixed = /^([AB])([A-Z]\d{2}[0-9A-Z]*)$/.exec(s);
  if (prefixed) {
    medicine = prefixed[1] === 'A' ? '양방' : '한방';
    body = prefixed[2]!;
  }
  if (!/^[A-Z]\d{2}[0-9A-Z]*$/.test(body)) return { kcd: null, medicine };
  const kcd = body.length > 3 ? `${body.slice(0, 3)}.${body.slice(3)}` : body;
  return { kcd, medicine };
}

/** 'I10.9' → 'I10'. 같은 병으로 묶는 단위. */
export function kcdGroupKey(kcd: string): string {
  return kcd.slice(0, 3);
}

function codeValue(kcd: string): number {
  // 'I63.9' → I*1000 + 63*10 + 9 처럼 비교용 숫자로. 소수 첫째 자리까지만 본다.
  const letter = kcd.charCodeAt(0) - 64;
  const main = Number(kcd.slice(1, 3));
  const sub = /\.(\d)/.exec(kcd)?.[1];
  return letter * 10000 + main * 10 + (sub === undefined ? 0 : Number(sub));
}

/** kcd 가 [from, to] 범위(양끝 포함)에 드는지. from/to 는 'C00' 또는 'K70.3' 꼴. 3자리 to 는 그 하위코드 전부 포함. */
export function kcdInRange(kcd: string, from: string, to: string): boolean {
  const v = codeValue(kcd);
  const lo = codeValue(from);
  const hi = to.includes('.') ? codeValue(to) : codeValue(to) + 9;
  return v >= lo && v <= hi;
}

/** 치아·잇몸 질환(K00–K08). 치과 진료는 알릴의무 작성 대상에서 뺀다. */
export function isDentalKcd(kcd: string | null): boolean {
  return kcd !== null && kcdInRange(kcd, 'K00', 'K08');
}

export function isDentalProvider(provider: string, department: string): boolean {
  return /치과|치주|구강|치의/.test(department) || /치과/.test(provider);
}

export function isPharmacy(provider: string): boolean {
  return /약국$/.test(provider.replace(/\s+/g, ''));
}

/** 간편심사 '5년 이내' 질문의 주요 질병. 범위는 KCD-8 기준이며 상품마다 다를 수 있다. */
export interface MajorDiseaseRule {
  id: string;
  label: string;
  ranges: readonly (readonly [string, string])[];
}

export const MAJOR_DISEASE_RULES: readonly MajorDiseaseRule[] = [
  {
    id: 'cancer',
    label: '암',
    ranges: [
      ['C00', 'C97'],
      ['D00', 'D09'],
    ],
  },
  { id: 'angina', label: '협심증', ranges: [['I20', 'I20']] },
  {
    id: 'mi',
    label: '심근경색',
    ranges: [
      ['I21', 'I23'],
      ['I25.2', 'I25.2'],
    ],
  },
  {
    id: 'valve',
    label: '심장판막증',
    ranges: [
      ['I05', 'I08'],
      ['I34', 'I39'],
    ],
  },
  {
    id: 'cirrhosis',
    label: '간경화증',
    ranges: [
      ['K70.3', 'K70.3'],
      ['K71.7', 'K71.7'],
      ['K74.3', 'K74.6'],
    ],
  },
  { id: 'hemorrhage', label: '뇌출혈', ranges: [['I60', 'I62']] },
  { id: 'infarction', label: '뇌경색', ranges: [['I63', 'I63']] },
  {
    id: 'stroke',
    label: '뇌졸중',
    ranges: [
      ['I64', 'I64'],
      ['I69', 'I69'],
    ],
  },
];

export function majorDiseaseOf(kcd: string | null): MajorDiseaseRule | null {
  if (!kcd) return null;
  return MAJOR_DISEASE_RULES.find((r) => r.ranges.some(([a, b]) => kcdInRange(kcd, a, b))) ?? null;
}
