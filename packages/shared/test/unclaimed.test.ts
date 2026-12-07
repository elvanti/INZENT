import { describe, expect, it } from 'vitest';
import {
  DIAGNOSIS_GROUPS,
  UNCLAIMED_COMMON,
  inferSilsonGeneration,
  isInjuryKcd,
  kcdInGroup,
  ruleFor,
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
