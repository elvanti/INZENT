import { describe, expect, it } from 'vitest';
import type { MedicalVisit } from '../src/index.js';
import {
  DIAGNOSIS_GROUPS,
  UNCLAIMED_COMMON,
  inferSilsonGeneration,
  isInjuryKcd,
  kcdInGroup,
  ruleFor,
  buildFixedEvents,
  buildSilsonEvents,
  dedupeVisits,
  firstDiagnosisDate,
} from '../src/index.js';

describe('unclaimed 기준표', () => {
  it('ETC·표에 없는 코드는 규칙이 없다', () => {
    expect(ruleFor('ETC_01')).toBeNull();
    expect(ruleFor('SIL_02')).toBeNull();
    expect(ruleFor('HSP_08')).toBeNull();
  });

  it('코드별 규칙 종류', () => {
    expect(ruleFor('SIL_01')?.kind).toBe('silson_covered');
    const srg = ruleFor('SRG_05');
    expect(srg).toMatchObject({ kind: 'surgery' });
    expect(typeof (srg as { alwaysCheck: string | null }).alwaysCheck).toBe('string');
    expect(ruleFor('SRG_01')).toMatchObject({ kind: 'surgery', excludeNames: ['백내장', '대장용종', '용종절제'] });
    expect(ruleFor('CAN_01')).toMatchObject({ kind: 'diagnosis', group: 'cancer' });
    expect(ruleFor('CAN_02')).toMatchObject({ kind: 'diagnosis', group: 'minor_cancer', waitingDays: null, reduction: null });
    expect(ruleFor('HSP_03')).toMatchObject({ kind: 'inpatient_daily', cause: 'injury' });
  });

  it('암 면책·감액은 미확인 값', () => {
    const r = ruleFor('CAN_03');
    if (r?.kind !== 'diagnosis') throw new Error('diagnosis 규칙이어야 한다');
    expect(r.waitingDays).toMatchObject({ value: 90, verified: false });
    expect(r.reduction?.days).toMatchObject({ value: 365, verified: false });
    expect(r.reduction?.rate).toMatchObject({ value: 0.5, verified: false });
  });

  it('실손 세대 추정', () => {
    expect(inferSilsonGeneration('2009-09-30')).toBeNull();
    expect(inferSilsonGeneration('2009-10-01')).toBe('gen2');
    expect(inferSilsonGeneration('2017-03-31')).toBe('gen2');
    expect(inferSilsonGeneration('2017-04-01')).toBe('gen3');
    expect(inferSilsonGeneration('2021-07-01')).toBe('gen4');
    expect(inferSilsonGeneration('2026-05-01')).toBe('gen5');
  });

  it('상해 KCD 판별', () => {
    for (const k of ['S82.0', 'T21.1', 'V01', 'Y09']) expect(isInjuryKcd(k)).toBe(true);
    expect(isInjuryKcd('I10')).toBe(false);
    expect(isInjuryKcd(null)).toBe(false);
  });

  it('KCD 군 판별', () => {
    expect(kcdInGroup('C44.9', DIAGNOSIS_GROUPS.cancer)).toBe(false);
    expect(kcdInGroup('C50.9', DIAGNOSIS_GROUPS.cancer)).toBe(true);
    expect(kcdInGroup('C44.9', DIAGNOSIS_GROUPS.minor_cancer)).toBe(true);
    expect(kcdInGroup('S02.5', DIAGNOSIS_GROUPS.fracture_no_tooth)).toBe(false);
    expect(kcdInGroup('S02.5', DIAGNOSIS_GROUPS.fracture)).toBe(true);
    expect(kcdInGroup('S82.0', DIAGNOSIS_GROUPS.fracture_no_tooth)).toBe(true);
    expect(kcdInGroup('I63.9', DIAGNOSIS_GROUPS.stroke)).toBe(true);
    expect(kcdInGroup('I64', DIAGNOSIS_GROUPS.stroke)).toBe(false);
    expect(kcdInGroup('T25.1', DIAGNOSIS_GROUPS.burn)).toBe(true);
  });

  it('공통 기준값', () => {
    expect(UNCLAIMED_COMMON.claimYears).toEqual({ value: 3, verified: true, note: expect.any(String) });
    expect(UNCLAIMED_COMMON.urgentDays.value).toBe(90);
    expect(UNCLAIMED_COMMON.fractureEpisodeDays.verified).toBe(false);
  });
});

describe('사건', () => {
  const visit = (o: Partial<MedicalVisit> & { id: string; date: string }): MedicalVisit => ({
    provider: '가나의원',
    providerGrade: null,
    careType: 'outpatient',
    days: 1,
    kcd: 'J00',
    diseaseName: '감기',
    medicine: '양방',
    totalCost: 10000,
    coveredSelfPay: 3000,
    nonCoveredSelfPay: null,
    source: 'manual',
    ...o,
  });
  const TODAY = '2026-12-07';

  it('dedupeVisits: 같은 id 하나로, 날짜·기관·id 순', () => {
    const out = dedupeVisits([
      visit({ id: 'b', date: '2026-02-01' }),
      visit({ id: 'a', date: '2026-01-01' }),
      visit({ id: 'b', date: '2026-02-01' }),
    ]);
    expect(out.map((v) => v.id)).toEqual(['a', 'b']);
  });

  it('실손: 같은 날 같은 기관 외래 2줄과 약국을 한 사건으로', () => {
    const ev = buildSilsonEvents(
      [
        visit({ id: 'v1', date: '2026-05-01' }),
        visit({ id: 'v2', date: '2026-05-01', kcd: 'J06.9', coveredSelfPay: 2000 }),
        visit({ id: 'v3', date: '2026-05-01', provider: '다라약국', careType: 'pharmacy', kcd: 'J00', coveredSelfPay: 4000 }),
      ],
      TODAY,
    );
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ kind: 'silson_visit', kcd: 'J00', pharmacySelfPay: 4000, coveredSelfPay: 5000 });
    expect(ev[0]!.visitIds.sort()).toEqual(['v1', 'v2', 'v3']);
  });

  it('실손: 같은 날 외래가 없으면 약국 단독 사건', () => {
    const ev = buildSilsonEvents(
      [visit({ id: 'p1', date: '2026-05-01', provider: '다라약국', careType: 'pharmacy', coveredSelfPay: 4000 })],
      TODAY,
    );
    expect(ev).toHaveLength(1);
    expect(ev[0]!.pharmacySelfPay).toBe(4000);
  });

  it('실손: 입원 줄 1개 = 사건 1개, 끝날은 date+days-1', () => {
    const ev = buildSilsonEvents(
      [visit({ id: 'h1', date: '2026-03-10', careType: 'inpatient', days: 5, kcd: 'K35.8' })],
      TODAY,
    );
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ careType: 'inpatient', date: '2026-03-10', endDate: '2026-03-14', days: 5 });
  });

  it('실손: 금액 없는 외래는 같은 기관·같은 병군끼리 간격 30일 이내로 묶는다', () => {
    const mk = (id: string, date: string) =>
      visit({ id, date, provider: '가나정형외과', kcd: 'M54.5', coveredSelfPay: null, totalCost: 5000 });
    const ev = buildSilsonEvents(
      [mk('a', '2026-01-03'), mk('b', '2026-01-10'), mk('c', '2026-01-20'), mk('d', '2026-03-30')],
      TODAY,
    );
    expect(ev).toHaveLength(2);
    expect(ev[0]).toMatchObject({ date: '2026-01-03', endDate: '2026-01-20', visitCount: 3, totalCost: 15000 });
    expect(ev[1]).toMatchObject({ date: '2026-03-30', visitCount: 1 });
  });

  it('실손: 청구 기한이 지난 금액 없는 외래는 묶기 전에 뺀다', () => {
    const mk = (id: string, date: string) =>
      visit({ id, date, provider: '가나정형외과', kcd: 'M54.5', coveredSelfPay: null, totalCost: 5000 });
    // old 는 3년이 지났고(2026-11-20 만료) a 와 19일 간격이라 그대로 이으면 사건 전체가 만료로 보인다.
    const ev2 = buildSilsonEvents([mk('old', '2023-11-20'), mk('a', '2023-12-10'), mk('b', '2026-11-20')], TODAY);
    expect(ev2.map((e) => e.date)).toEqual(['2023-12-10', '2026-11-20']);
    expect(ev2[0]!.visitCount).toBe(1);
  });

  it('내일 날짜 진료는 어떤 사건에도 없다', () => {
    const v = visit({ id: 'f', date: '2026-12-08', kcd: 'C50.9' });
    expect(buildSilsonEvents([v], TODAY)).toEqual([]);
    expect(buildFixedEvents([v], [], TODAY)).toEqual([]);
  });

  it('진단: 1회만이면 확신 아님, 서로 다른 날 2회·입원·같은 날 수술이면 확신', () => {
    const one = buildFixedEvents([visit({ id: 'c1', date: '2025-01-01', kcd: 'C50.9' })], [], TODAY);
    expect(one.find((e) => e.ruleGroup === 'cancer')).toMatchObject({ kind: 'diagnosis', confident: false });

    const two = buildFixedEvents(
      [visit({ id: 'c1', date: '2025-01-01', kcd: 'C50.9' }), visit({ id: 'c2', date: '2025-02-01', kcd: 'C50.9' })],
      [],
      TODAY,
    );
    expect(two.find((e) => e.ruleGroup === 'cancer')).toMatchObject({ confident: true, date: '2025-01-01' });

    const inp = buildFixedEvents(
      [visit({ id: 'c1', date: '2025-01-01', kcd: 'C50.9', careType: 'inpatient', days: 3 })],
      [],
      TODAY,
    );
    expect(inp.find((e) => e.ruleGroup === 'cancer')?.confident).toBe(true);

    const surg = buildFixedEvents(
      [visit({ id: 'c1', date: '2025-01-01', kcd: 'C50.9' })],
      [{ date: '2025-01-01', provider: '가나의원', name: '유방절제술', level: 'surgery' }],
      TODAY,
    );
    expect(surg.find((e) => e.ruleGroup === 'cancer')?.confident).toBe(true);
  });

  it('진단: 일반암과 유사암은 군별로 따로 사건이 된다', () => {
    const ev = buildFixedEvents([visit({ id: 'm1', date: '2025-01-01', kcd: 'C44.9' })], [], TODAY);
    const groups = ev.filter((e) => e.kind === 'diagnosis').map((e) => e.ruleGroup);
    expect(groups).toEqual(['minor_cancer']);
  });

  it('골절: 같은 부위를 30일 이내 묶어 사고 1건, 6/1 은 별도', () => {
    const mk = (id: string, date: string) => visit({ id, date, kcd: 'S82.0', provider: '가나정형외과' });
    const ev = buildFixedEvents([mk('a', '2026-02-01'), mk('b', '2026-02-20'), mk('c', '2026-06-01')], [], TODAY);
    const fx = ev.filter((e) => e.kind === 'fracture' && e.ruleGroup === 'fracture');
    expect(fx).toHaveLength(2);
    expect(fx[0]).toMatchObject({ date: '2026-02-01', confident: true, injury: true });
    expect(fx[0]!.visitIds).toEqual(['a', 'b']);
    expect(fx[1]).toMatchObject({ date: '2026-06-01', confident: false });
    expect(ev.filter((e) => e.kind === 'fracture' && e.ruleGroup === 'fracture_no_tooth')).toHaveLength(2);
  });

  it('화상 사건', () => {
    const ev = buildFixedEvents([visit({ id: 'b1', date: '2026-02-01', kcd: 'T25.1' })], [], TODAY);
    expect(ev.find((e) => e.kind === 'burn')).toMatchObject({ ruleGroup: 'burn', confident: false });
  });

  it('수술: 같은 날 같은 기관 진료의 KCD 로 상해 여부를 정한다', () => {
    const procs = [{ date: '2026-04-01', provider: '가나정형외과', name: '수부 정복술', level: 'surgery' as const }];
    const ev = buildFixedEvents([visit({ id: 's1', date: '2026-04-01', provider: '가나정형외과', kcd: 'S62.3' })], procs, TODAY);
    expect(ev.find((e) => e.kind === 'surgery')).toMatchObject({
      injury: true,
      kcd: 'S62.3',
      surgeryLevel: 'surgery',
      surgeryName: '수부 정복술',
    });
    const none = buildFixedEvents([], procs, TODAY);
    expect(none.find((e) => e.kind === 'surgery')).toMatchObject({ kcd: null, injury: false });
  });

  it('입원 사건', () => {
    const ev = buildFixedEvents(
      [visit({ id: 'h1', date: '2026-03-10', careType: 'inpatient', days: 4, kcd: 'S82.0' })],
      [],
      TODAY,
    );
    expect(ev.find((e) => e.kind === 'inpatient')).toMatchObject({ injury: true, endDate: '2026-03-13', days: 4 });
  });

  it('firstDiagnosisDate', () => {
    const vs = [
      visit({ id: 'x2', date: '2024-03-01', kcd: 'C50.1' }),
      visit({ id: 'x1', date: '2023-01-05', kcd: 'C50.9' }),
    ];
    expect(firstDiagnosisDate(vs, DIAGNOSIS_GROUPS.cancer)).toBe('2023-01-05');
    expect(firstDiagnosisDate(vs, DIAGNOSIS_GROUPS.burn)).toBeNull();
  });
});

describe('사건 보정', () => {
  const visit = (o: Partial<MedicalVisit> & { id: string; date: string }): MedicalVisit => ({
    provider: '가나의원',
    providerGrade: null,
    careType: 'outpatient',
    days: 1,
    kcd: 'J00',
    diseaseName: '감기',
    medicine: '양방',
    totalCost: 10000,
    coveredSelfPay: null,
    nonCoveredSelfPay: null,
    source: 'manual',
    ...o,
  });

  it('약국 줄은 기관명을 못 알아봐도 금액 없는 외래 묶음에 들어가지 않는다', () => {
    const ev = buildSilsonEvents(
      [
        visit({ id: 'p1', date: '2026-05-01', provider: '다라온누리', careType: 'pharmacy' }),
        visit({ id: 'p2', date: '2026-05-10', provider: '다라온누리', careType: 'pharmacy' }),
      ],
      '2026-12-07',
    );
    expect(ev).toHaveLength(2);
    expect(ev.every((e) => e.visitCount === 1)).toBe(true);
  });

  it('같은 날·기관·이름의 수술 줄은 사건 1개', () => {
    const p = { date: '2026-04-01', provider: '가나의원', name: '충수절제술', level: 'surgery' as const };
    const ev = buildFixedEvents([], [p, { ...p }], '2026-12-07');
    expect(ev.filter((e) => e.kind === 'surgery')).toHaveLength(1);
  });
});
