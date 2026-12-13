// 병원·약국 찾기(심평원 병원정보서비스·약국정보서비스) 검색 조건 코드표. 서버 검사와 화면 선택지가 같이 쓴다.
// 종별·진료과목은 심평원 OpenAPI 활용가이드(병원정보서비스 210616) 요청 명세 그대로다.
// 시도 코드는 가이드에 서울(110000)만 예시로 있어, 나머지는 심평원 시도 코드 체계(앞 두 자리)로 적었다.

export type CodeOption = { code: string; label: string };

export const HIRA_SIDO: readonly CodeOption[] = [
  { code: '110000', label: '서울' },
  { code: '210000', label: '부산' },
  { code: '220000', label: '인천' },
  { code: '230000', label: '대구' },
  { code: '240000', label: '광주' },
  { code: '250000', label: '대전' },
  { code: '260000', label: '울산' },
  { code: '410000', label: '세종' },
  { code: '310000', label: '경기' },
  { code: '320000', label: '강원' },
  { code: '330000', label: '충북' },
  { code: '340000', label: '충남' },
  { code: '350000', label: '전북' },
  { code: '360000', label: '전남' },
  { code: '370000', label: '경북' },
  { code: '380000', label: '경남' },
  { code: '390000', label: '제주' },
];

/** 병원 종별(clCd) */
export const HIRA_HOSPITAL_KINDS: readonly CodeOption[] = [
  { code: '01', label: '상급종합병원' },
  { code: '11', label: '종합병원' },
  { code: '21', label: '병원' },
  { code: '28', label: '요양병원' },
  { code: '29', label: '정신병원' },
  { code: '31', label: '의원' },
  { code: '41', label: '치과병원' },
  { code: '51', label: '치과의원' },
  { code: '61', label: '조산원' },
  { code: '71', label: '보건소' },
  { code: '72', label: '보건지소' },
  { code: '73', label: '보건진료소' },
  { code: '75', label: '보건의료원' },
  { code: '92', label: '한방병원' },
  { code: '93', label: '한의원' },
];

/** 진료과목(dgsbjtCd) */
export const HIRA_DEPARTMENTS: readonly CodeOption[] = [
  { code: '00', label: '일반의' },
  { code: '01', label: '내과' },
  { code: '02', label: '신경과' },
  { code: '03', label: '정신건강의학과' },
  { code: '04', label: '외과' },
  { code: '05', label: '정형외과' },
  { code: '06', label: '신경외과' },
  { code: '07', label: '흉부외과' },
  { code: '08', label: '성형외과' },
  { code: '09', label: '마취통증의학과' },
  { code: '10', label: '산부인과' },
  { code: '11', label: '소아청소년과' },
  { code: '12', label: '안과' },
  { code: '13', label: '이비인후과' },
  { code: '14', label: '피부과' },
  { code: '15', label: '비뇨의학과' },
  { code: '16', label: '영상의학과' },
  { code: '17', label: '방사선종양학과' },
  { code: '18', label: '병리과' },
  { code: '19', label: '진단검사의학과' },
  { code: '20', label: '결핵과' },
  { code: '21', label: '재활의학과' },
  { code: '22', label: '핵의학과' },
  { code: '23', label: '가정의학과' },
  { code: '24', label: '응급의학과' },
  { code: '25', label: '직업환경의학과' },
  { code: '26', label: '예방의학과' },
  { code: '50', label: '구강악안면외과' },
  { code: '51', label: '치과보철과' },
  { code: '52', label: '치과교정과' },
  { code: '53', label: '소아치과' },
  { code: '54', label: '치주과' },
  { code: '55', label: '치과보존과' },
  { code: '56', label: '구강내과' },
  { code: '57', label: '영상치의학과' },
  { code: '58', label: '구강병리과' },
  { code: '59', label: '예방치과' },
  { code: '61', label: '통합치의학과' },
  { code: '80', label: '한방내과' },
  { code: '81', label: '한방부인과' },
  { code: '82', label: '한방소아과' },
  { code: '83', label: '한방안이비인후피부과' },
  { code: '84', label: '한방신경정신과' },
  { code: '85', label: '침구과' },
  { code: '86', label: '한방재활의학과' },
  { code: '87', label: '사상체질과' },
  { code: '88', label: '한방응급' },
];

/** 진료과목 이름(심평원 진료과목 마스터) → 코드. '·'·띄어쓰기는 무시하고, 바뀐 이름(심장혈관흉부외과)도 받는다. 없으면 null */
const DEPT_ALIASES: Record<string, string> = { 심장혈관흉부외과: '07' };
const deptKey = (name: string) => name.replace(/[·\s]/g, '');
const DEPT_BY_NAME = new Map(HIRA_DEPARTMENTS.map((d) => [deptKey(d.label), d.code]));
export function departmentCode(name: string): string | null {
  const k = deptKey(name);
  return DEPT_ALIASES[k] ?? DEPT_BY_NAME.get(k) ?? null;
}

export type DepartmentSubject = { name: string; specialists: number | null };
/** '내과|정형외과(2)' → [{ 내과, null }, { 정형외과, 2 }] (괄호 = 전문의 수) */
export function parseSubjects(text: string): DepartmentSubject[] {
  return text
    .split('|')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const m = /^(.+?)\((\d+)\)$/.exec(x);
      return m ? { name: m[1]!.trim(), specialists: Number(m[2]) } : { name: x, specialists: null };
    });
}

export const codesOf = (list: readonly CodeOption[]) => list.map((o) => o.code) as [string, ...string[]];

/** 주소 첫머리 → 심평원 시도 코드. 긴 이름(특별시·광역시·도)과 줄인 이름을 모두 받는다 */
const SIDO_PREFIX: readonly [RegExp, string][] = [
  [/^서울(특별시|시)?$/, '110000'],
  [/^부산(광역시|시)?$/, '210000'],
  [/^인천(광역시|시)?$/, '220000'],
  [/^대구(광역시|시)?$/, '230000'],
  [/^광주(광역시)?$/, '240000'],
  [/^대전(광역시|시)?$/, '250000'],
  [/^울산(광역시|시)?$/, '260000'],
  [/^세종(특별자치시|시)?$/, '410000'],
  [/^경기(도)?$/, '310000'],
  [/^강원(도|특별자치도)?$/, '320000'],
  [/^(충청북도|충북)$/, '330000'],
  [/^(충청남도|충남)$/, '340000'],
  [/^(전라북도|전북|전북특별자치도)$/, '350000'],
  [/^(전라남도|전남)$/, '360000'],
  [/^(경상북도|경북)$/, '370000'],
  [/^(경상남도|경남)$/, '380000'],
  [/^제주(도|특별자치도)?$/, '390000'],
];

/**
 * 주소에서 읍·면·동 이름 하나를 그대로 꺼낸다. 건물 동(101동)·도로명(…로·…길)은 아니다.
 * 숫자는 지우지 않는다: 역삼1동은 행정동 번호지만 대저1동은 심평원 자료에도 그 이름으로 있다. 두 경우는 서버가 함께 찾는다(emdongCandidates).
 */
function emdongOf(token: string): string | null {
  const t = token.trim();
  if (!/^[가-힣0-9.]{1,20}(동|읍|면|가)$/.test(t) || /^\d+동$/.test(t) || /[로길]\d*$/.test(t)) return null;
  if (!/[가-힣]/.test(t.slice(0, -1))) return null;
  return t;
}

/** 읍면동 검색어로 맞춰 볼 이름들: 그 이름 그대로와, 번호 붙은 동이면 번호를 뗀 법정동(역삼1동 → 역삼동) */
export function emdongCandidates(emdong: string): string[] {
  const t = emdong.trim();
  const legal = t.replace(/^([가-힣]+)\d+(?:\.\d+)?동$/, '$1동');
  return legal === t ? [t] : [t, legal];
}

export type AddressArea = { sido: string; sidoLabel: string; emdong: string };

/**
 * 자유 입력 주소에서 시도와 읍면동을 뽑는다(병원·약국 찾기를 고객 주소 근처로 열 때).
 * 도로명 주소는 끝 괄호의 첫 이름(…로 215 (신내동, ○○아파트)), 지번 주소는 시군구 다음의 …동·…읍·…면.
 * 좌표로 바꾸지 않으므로 주소를 바깥으로 보내지 않는다. 시도나 읍면동을 못 찾으면 null.
 */
export function addressArea(address: string | null | undefined): AddressArea | null {
  const a = (address ?? '').replace(/\s+/g, ' ').trim();
  if (!a) return null;
  const tokens = a.split(' ');
  const sido = SIDO_PREFIX.find(([re]) => re.test(tokens[0]!))?.[1];
  if (!sido) return null;
  const paren = /\(([^)]*)\)\s*$/.exec(a)?.[1]?.split(',')[0];
  let emdong = paren ? emdongOf(paren) : null;
  if (!emdong) {
    // 괄호 앞 본문에서 시군구(…시·…군·…구) 다음 첫 읍면동. 도로명(…로·…길)이 먼저 나오면 지번 주소가 아니다
    for (const t of tokens.slice(1)) {
      if (/[로길]$/.test(t) || /^\d/.test(t) || t.startsWith('(')) break;
      const e = emdongOf(t);
      if (e) {
        emdong = e;
        break;
      }
    }
  }
  if (!emdong) return null;
  return { sido, sidoLabel: HIRA_SIDO.find((s) => s.code === sido)!.label, emdong };
}
