// 표준 1~5종 수술분류표로 심평원 수술 이름의 종을 정한다.
// 근거: 생명보험 약관 별표 <1~5종 수술분류표>(라이나생명 무배당 수술보장특약 약관 별표3 대조).
// 회사·상품마다 표가 조금씩 달라 결과는 '표준 분류표 기준'이며 화면이 약관 확인을 함께 묻는다.
// 이름만으로 확실한 것만 정한다. 애매하면 null(종 모름 → 지금처럼 확인 필요).

export interface SurgeryClass {
  cls: 1 | 2 | 3 | 4 | 5;
  /** 분류표 항 번호(악성신생물 절은 '암 N') */
  item: string;
}

type Rule = { test: RegExp; not?: RegExp; cls: SurgeryClass['cls']; item: string };

// 수술이 아닌 처치: 치과 처치(근골 수술 단서 — 교합조정 등)·창상봉합·포경.
// '수술'은 분류표에 정한 행위만 말하므로(사용 지침 1) 종수술 특약 대상이 아니다.
const NOT_IN_TABLE = /교합조정|치관|치아|치근|치조|발치|임플란트|근관|창상봉합|포경/;

// 88항: 내시경·카테터·경피적 수술(복강경·흉강경은 해당 부위 항목으로 본다 — 88항 주)
const ENDOSCOPIC = /내시경|[가-힣]경하|카테터|경피적|경피/;
const LAPAROSCOPIC = /복강경|흉강경/;
const ENDO_SITES: Rule[] = [
  { test: /뇌|심장|관상동맥|관동맥/, cls: 3, item: '88-1' },
  {
    test: /방광|요관|요도|신장|신우|전립선|자궁|난소|난관|질식|음경|고환|수지|족지|손가락|발가락/,
    cls: 1,
    item: '88-3',
  },
  {
    test: /(^|[^부])위|식도|십이지장|결장|대장|직장|소장|담도|담관|췌|간장|간절제|후두|기관지|폐|척추|추간판|관절/,
    cls: 2,
    item: '88-2',
  },
];

// 관혈(또는 복강경) 수술: 부위·이름으로 항을 정한다. 앞에서부터 처음 맞는 것.
const OPEN: Rule[] = [
  { test: /백내장|수정체/, cls: 1, item: '71' },
  { test: /녹내장/, cls: 3, item: '70' },
  { test: /망막박리/, cls: 2, item: '72' },
  { test: /편도|아데노이드/, cls: 1, item: '17' },
  { test: /충수|맹장/, cls: 2, item: '41' },
  { test: /탈장/, cls: 1, item: '39' },
  { test: /치핵|치루|탈항/, cls: 1, item: '44' },
  { test: /담낭/, cls: 3, item: '36' },
  { test: /부갑상선|갑상선/, cls: 3, item: '57' },
  { test: /제왕절개/, cls: 1, item: '54' },
  { test: /하지\s*정맥류/, cls: 1, item: '23' },
  { test: /체외충격파/, cls: 2, item: '87' },
  { test: /고막\s*성형|고실성형/, not: /패치/, cls: 2, item: '79' },
  { test: /유양돌기|유양동/, cls: 2, item: '80' },
  { test: /부비동|부비강/, cls: 1, item: '15' },
  // 표준 표에 항목은 없지만 보험사들이 보통 1종으로 지급한다(설계사 확인, 2026-12-08)
  { test: /비갑개/, cls: 1, item: '통상' },
  { test: /피부\s*양성\s*종양|피부양성종양/, cls: 1, item: '통상' },
  { test: /유방\s*(전)?절단|유방\s*전절제/, cls: 3, item: '3' },
  { test: /유방/, cls: 1, item: '4' },
  { test: /자궁|난소|난관/, not: /경질|질식|자궁경부\s*원추/, cls: 2, item: '52' },
  { test: /추간판|척추/, not: /정복술(?!.*관혈)/, cls: 3, item: '9' },
  { test: /(수지|족지|손가락|발가락).*(관혈|정복|내고정)/, cls: 1, item: '13-1' },
  {
    test: /(대퇴|경골|비골|요골|척골|상완|슬개|족관절|발목|중수|중족|수근|족근|주관절|견관절|고관절|슬관절).*(관혈|내고정|치환)/,
    cls: 2,
    item: '13-2',
  },
  { test: /인공\s*(슬|고|견)?관절\s*치환/, cls: 2, item: '13-2' },
  { test: /쇄골|견갑골|늑골|흉골/, not: /도수|비관혈/, cls: 2, item: '10' },
  { test: /(아킬레스)?건\s*(봉합|재건|이식)|인대\s*(봉합|재건)|힘줄|회전근개/, cls: 1, item: '14' },
];

const pick = (rules: Rule[], name: string): SurgeryClass | null => {
  const r = rules.find((x) => x.test.test(name) && !(x.not && x.not.test(name)));
  return r ? { cls: r.cls, item: r.item } : null;
};

/**
 * 수술 이름(심평원 세부진료)과 상병코드로 표준 분류표의 종을 정한다.
 * 'none' = 분류표에 없는 처치(종수술 특약 대상 아님), null = 이름으로 정할 수 없음.
 */
export function surgeryClassOf(name: string, kcd: string | null): SurgeryClass | 'none' | null {
  const n = name.replace(/\s+/g, ' ');
  const cancer = kcd !== null && /^C/.test(kcd);
  if (cancer) {
    if (/^C44/.test(kcd)) return null; // 기타피부암은 따로 정하는 항이 있어 이름만으로 못 가른다
    // Ⅱ-2: 내시경·카테터·고주파 수술은 3종. 관혈 수술은 근치(5종)인지 이름으로 몰라 정하지 않는다
    return ENDOSCOPIC.test(n) || /고주파/.test(n) ? { cls: 3, item: '암 2' } : null;
  }
  if (NOT_IN_TABLE.test(n)) return 'none';
  if (ENDOSCOPIC.test(n) && !LAPAROSCOPIC.test(n)) return pick(ENDO_SITES, n);
  return pick(OPEN, n);
}

/** 종수술 특약 이름의 종. '1-5종'·'1~3종'·'1종~5종'처럼 범위는 지우고, 따로 적힌 단일 종만 읽는다 */
export function riderClassOf(riderName: string): number | null {
  const n = riderName.replace(/\s+/g, '').replace(/[1-5]종?[-~∼～][1-5]종/g, '');
  const m = /([1-5])종/.exec(n);
  return m ? Number(m[1]) : null;
}
