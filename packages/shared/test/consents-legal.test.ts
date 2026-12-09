import { describe, expect, it } from 'vitest';
import { resolvePlannerLegal, validateSeedFiles, type LegalDocument } from '../src/index.js';

// FN-070 설계사 약관류 동의 상태·시드 검증
const NOW = '2026-12-01T00:00';
const doc = (id: string, consentType: LegalDocument['consentType'], effectiveAt: string, requiresReconsent = false): LegalDocument => ({
  id,
  consentType,
  version: id,
  effectiveAt,
  requiresReconsent,
});
const terms1 = doc('t1', 'planner_terms', '2026-01-01');
const terms2 = doc('t2', 'planner_terms', '2026-06-01'); // 재동의 불필요 개정
const terms3 = doc('t3', 'planner_terms', '2026-09-01', true); // 재동의 필요 개정
const privacy = doc('p1', 'privacy_policy', '2026-01-01');
const status = (docs: LegalDocument[], accepted: string[]) =>
  resolvePlannerLegal(
    docs,
    accepted.map((id) => ({ consentDocumentId: id, acceptedAt: '2026-01-02' })),
    NOW,
  );
const of = (s: ReturnType<typeof status>, type: string) => s.find((x) => x.consentType === type)!;

describe('resolvePlannerLegal', () => {
  it('3종을 늘 돌려주고, 문서가 없는 종류는 pending이 아니다', () => {
    const s = status([terms1], []);
    expect(s.map((x) => x.consentType)).toEqual(['planner_terms', 'privacy_policy', 'processing_entrustment']);
    expect(of(s, 'planner_terms').pending).toBe(true);
    expect(of(s, 'privacy_policy')).toMatchObject({ current: null, pending: false });
  });

  it('지금 버전에 동의하면 충족', () => {
    expect(of(status([terms1, privacy], ['t1']), 'planner_terms')).toMatchObject({ pending: false, accepted: { document: { id: 't1' } } });
  });

  it('재동의가 필요 없는 개정은 이전 동의로 충족, 필요한 개정은 다시 동의해야 한다', () => {
    expect(of(status([terms1, terms2], ['t1']), 'planner_terms').pending).toBe(false);
    expect(of(status([terms1, terms2, terms3], ['t1']), 'planner_terms')).toMatchObject({ pending: true, current: { id: 't3' } });
    expect(of(status([terms1, terms2, terms3], ['t3']), 'planner_terms').pending).toBe(false);
  });

  it('재동의 필요 개정 뒤의 가벼운 개정도 그 필요 버전 이후 동의가 있어야 충족', () => {
    const terms4 = doc('t4', 'planner_terms', '2026-10-01');
    expect(of(status([terms1, terms3, terms4], ['t1']), 'planner_terms').pending).toBe(true);
    expect(of(status([terms1, terms3, terms4], ['t3']), 'planner_terms').pending).toBe(false);
  });

  it('아직 시행 전 버전은 보지 않는다(재동의 필요여도), 모르는 문서 동의는 무시한다', () => {
    const future = doc('tf', 'planner_terms', '2027-01-01', true);
    expect(of(status([terms1, future], ['t1']), 'planner_terms')).toMatchObject({ pending: false, current: { id: 't1' } });
    expect(of(status([terms1], ['zz']), 'planner_terms').pending).toBe(true);
  });

  it('현재 문서보다 늦게 시행됐다가 은퇴된 재동의 개정은 하한에 넣지 않는다(검토 L2)', () => {
    const reverted = { ...doc('t9', 'planner_terms', '2026-10-01', true), retiredAt: '2026-10-02' };
    expect(of(status([terms1, terms2, reverted], ['t1']), 'planner_terms')).toMatchObject({ pending: false, current: { id: 't2' } });
  });

  it('기준 시각을 읽을 수 없으면 RangeError', () => {
    expect(() => resolvePlannerLegal([], [], 'x')).toThrow(RangeError);
  });
});

describe('약관류 시드 검증(legal/<type>/v<N>.json)', () => {
  const base = {
    schemaVersion: 1,
    consentType: 'planner_terms',
    version: 'v0',
    effectiveAt: '2026-11-25T00:00:00+09:00',
    body: ['키 분실 시 민감정보 복구 불가', '웹 코드 공급망 한계'],
  };
  const run = (data: unknown, path = 'legal/planner_terms/v0.json') =>
    validateSeedFiles([{ path, data }]).issues.map((i) => i.message);

  it('올바른 문서는 통과하고 requiresReconsent 기본값은 false', () => {
    const r = validateSeedFiles([{ path: 'legal/planner_terms/v0.json', data: base }]);
    expect(r.issues).toEqual([]);
    expect(r.data.legal[0]!.requiresReconsent).toBe(false);
  });

  it('경로와 내용이 다르면, 모르는 유형이면 실패. 고객 동의서 유형은 받는다', () => {
    expect(run(base, 'legal/planner_terms/v1.json')[0]).toContain('경로');
    expect(run({ ...base, consentType: 'pet_terms' }, 'legal/pet_terms/v0.json').length).toBeGreaterThan(0);
    expect(run({ ...base, consentType: 'collect_use' }, 'legal/collect_use/v0.json')).toEqual([]);
  });

  const at = (version: string, effectiveAt: string, over: Record<string, unknown> = {}) => ({
    path: `legal/planner_terms/${version}.json`,
    data: { ...base, version, effectiveAt, ...over },
  });
  const issues = (...files: { path: string; data: unknown }[]) => validateSeedFiles(files).issues.map((i) => `${i.path}: ${i.message}`);

  it('같은 유형은 버전 번호 순서대로 시행 시각이 엄격히 늘어야 한다(v10은 v9 다음, 검토 L3)', () => {
    expect(issues(at('v9', '2026-11-25T00:00:00+09:00'), at('v10', '2026-12-01T00:00:00+09:00'))).toEqual([]);
    expect(issues(at('v9', '2026-12-01T00:00:00+09:00'), at('v10', '2026-11-25T00:00:00+09:00'))).toEqual([
      'legal/planner_terms/v10.json: 시행 시각이 이전 버전(v9)보다 늦어야 한다',
    ]);
    expect(issues(at('v0', '2026-11-25T00:00:00+09:00'), at('v1', '2026-11-25T00:00:00+09:00'))).toHaveLength(1);
  });

  it('초안 다음 버전은 재동의 필수(초안 동의를 검토본 동의로 보지 않음, 검토 L4)', () => {
    const draft = at('v0', '2026-11-25T00:00:00+09:00', { draft: true });
    expect(issues(draft, at('v1', '2026-12-01T00:00:00+09:00'))[0]).toContain('requiresReconsent');
    expect(issues(draft, at('v1', '2026-12-01T00:00:00+09:00', { requiresReconsent: true }))).toEqual([]);
  });

  it('서비스 이용약관에는 필수 대외 표기 문구 2개가 있어야 한다', () => {
    expect(run({ ...base, body: ['웹 코드 공급망'] })).toEqual(['필수 대외 표기 문구 없음: "키 분실 시 민감정보 복구 불가"']);
    expect(run({ ...base, body: ['키 분실 시 민감정보 복구 불가'] })).toEqual(['필수 대외 표기 문구 없음: "웹 코드 공급망"']);
  });
});
