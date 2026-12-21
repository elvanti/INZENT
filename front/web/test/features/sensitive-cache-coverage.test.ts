// refactor/dedup-front-tooling.md D6: 민감 응답 목록(platform/api/sensitive.ts)은 손으로 관리한다. 새 엔드포인트가 목록에서 빠지면
// 민감 응답이 RTK 캐시에 남는다. 이 테스트는 "있는 항목이 0인가"(sensitive-cache.test.ts)가 아니라 "빠진 것이 없는가"를 본다.
// 판정 기준
//  1) 경로 규칙: GET 경로가 고객 데이터(고객·청구·계약·파일·민감 재입력·기기 등록 재래핑) 아래면 반드시 keepUnusedDataFor 0.
//  2) 분류 의무: 그 밖의 query 는 아래 NOT_SENSITIVE 에 이유와 함께 있어야 한다. 어느 쪽에도 없는 새 query 는 실패(기본 거부).
// 생성 엔드포인트(generated.ts)와 feature 가 주입한 엔드포인트(listClaimsPage 등)를 모두 본다. mutation 은 캐시 대상이 아니라 제외.
import { describe, expect, it } from 'vitest';
import { baseApi } from '../../src/platform/api/baseApi';
import '../../src/state/store';

// feature 가 주입하는 엔드포인트까지 등록되게 feature api 모듈을 모두 불러온다
const featureApis = import.meta.glob('../../src/features/*/api.ts', { eager: true });

/** 고객 데이터 경로(이 아래 GET 은 민감). 새 고객 데이터 경로가 생기면 여기에 넣는다 */
const SENSITIVE_PATH =
  /^\/v1\/(customers|claims|policies|files|signatures|signing-links|devices\/enrollments|consultations|schedule|performance)(\/|$)/;

/** 민감하지 않은 query 와 이유(고객 데이터가 아님). 새 항목은 리뷰 대상 */
const NOT_SENSITIVE: Record<string, string> = {
  listClaimTemplates: '게시한 공용 청구 양식 정의',
  getHealth: '헬스 체크',
  getMe: '로그인 사용자 본인 계정·멤버십(고객 데이터 아님)',
  getFeatures: '기능 플래그',
  listMembers: '조직 구성원 목록(직원 정보, 고객 데이터 아님)',
  previewJoinCode: '조직 코드 미리보기(조직·팀 이름)',
  listJoinParentCandidates: '참여 화면의 상위자 후보(구성원 이름만)',
  listMyJoinRequests: '본인 참여 신청(조직·팀 이름)',
  oauthProviders: '켜진 소셜 로그인 업체 이름',
  oauthIdentities: '본인 소셜 로그인 연동(업체·업체 이메일, 고객 데이터 아님)',
  getOrganization: '조직 정보·조직 코드·대표 목록(고객 데이터 아님)',
  getOrgChart: '조직도(팀·구성원 이름·역할)',
  listJoinRequests: '참여 승인 대기(신청한 직원 이름·이메일, 고객 데이터 아님)',
  getOrgStats: '조직·팀 1일 통계(집계 수치만)',
  listAudit: '감사 로그(행위·식별자, 값 없음)',
  listDevices: '본인 기기 목록(공개키 지문·상태)',
  recipientKeys: '기기 공개키(공개 정보)',
  listConsentDocuments: '동의서 문서 목록(공개 참조)',
  listAssistantAssignments: '보조자 배정(조직 정보)',
  listSupportAccess: '지원 접근 승인(조직 정보)',
  listInsurers: '보험사 마스터(공개 참조)',
  searchDiseases: '질병코드 공공 참조(검색어만 보냄, 고객 데이터 아님)',
  searchDrugs: '약 정보 공공 참조(검색어만 보냄, 고객 데이터 아님)',
  searchHospitals: '병원 공공 참조(기관 이름·지역만 보냄, 고객 데이터 아님)',
  searchPharmacies: '약국 공공 참조(기관 이름·지역만 보냄, 고객 데이터 아님)',
  getReferenceStatus: '공공데이터 검색 자료 기준·적재 상태(고객 데이터 아님)',
  getCouponBundles: '쿠폰 묶음 상품·가격(기준 데이터, 고객 데이터 아님)',
  getClaimFormLayout: '보험사 원본 양식 배치(공개 참조 ref, 좌표만)',
  getClaimFormLayoutPdf: '보험사 원본 양식 PDF(제3자 공개 서식, 개인정보 없음)',
  // FN-070 약관 동의 게이트: 서비스 약관 본문과 본인의 동의 상태(고객 데이터 아님)
  listLegalDocuments: '서비스 약관·개인정보 처리방침 본문과 버전(공개 문서)',
  getLegalDocument: '약관 문서 한 건(공개 문서)',
  getMyLegal: '로그인 사용자 본인의 약관 동의 상태(고객 데이터 아님)',
  getKeyLossStatus: '내 기기 키 세대 상태와 분실 선언 유예 시각',
  getPlannerProfile: '로그인 사용자 본인의 명함 프로필·보험사 사번(고객 데이터 아님, 0079)',
  getPushConfig: '웹 푸시 사용 가능 여부와 서버 VAPID 공개키(공개 값, 0080)',
};

type Def = { type?: string; keepUnusedDataFor?: number; query?: (a: unknown) => string | { url: string; method?: string } };
function definitionOf(name: string): Def {
  let def: Def | undefined;
  baseApi.enhanceEndpoints({ endpoints: { [name]: (d: object) => void (def = d as Def) } as never });
  return def!;
}
// 경로만 뽑는다: 인자 속성은 모두 'X'
const ARG: unknown = new Proxy({}, { get: (_t, p) => (p === Symbol.toPrimitive ? () => 'X' : 'X') });
const queries = Object.keys(baseApi.endpoints)
  .map((name) => ({ name, def: definitionOf(name) }))
  .filter((e) => e.def.type === 'query')
  .map(({ name, def }) => {
    const q = def.query!(ARG);
    const r = typeof q === 'string' ? { url: q } : q;
    return { name, url: r.url, method: (r.method ?? 'GET').toUpperCase(), keep: def.keepUnusedDataFor };
  });

describe('민감 캐시 목록 누락 검사(D6)', () => {
  it('feature api 와 생성·주입 query 를 실제로 읽었다', () => {
    expect(Object.keys(featureApis).length).toBeGreaterThan(0);
    expect(queries.length).toBeGreaterThanOrEqual(30);
    expect(queries.map((q) => q.name)).toContain('listClaimsPage'); // 주입 엔드포인트
  });

  it('고객 데이터 경로의 GET query 는 모두 keepUnusedDataFor 0', () => {
    const missing = queries.filter((q) => q.method === 'GET' && SENSITIVE_PATH.test(q.url) && q.keep !== 0);
    expect(missing.map((q) => `${q.name} ${q.url}`)).toEqual([]);
  });

  it('그 밖의 query 는 NOT_SENSITIVE 에 이유와 함께 분류되어 있다(분류되지 않은 새 query 는 실패)', () => {
    const unclassified = queries.filter((q) => q.keep !== 0 && !(q.name in NOT_SENSITIVE));
    expect(unclassified.map((q) => `${q.name} ${q.method} ${q.url}`)).toEqual([]);
  });

  it('NOT_SENSITIVE 는 고객 데이터 경로를 담지 않고, 없는 이름도 없다', () => {
    const byName = new Map(queries.map((q) => [q.name, q]));
    for (const name of Object.keys(NOT_SENSITIVE)) {
      const q = byName.get(name);
      expect(q, `${name}: 없는 query`).toBeDefined();
      expect(SENSITIVE_PATH.test(q!.url), `${name}: 고객 데이터 경로 ${q!.url}`).toBe(false);
      expect(q!.keep, `${name}: 민감 목록에도 있다`).not.toBe(0);
    }
  });
});
