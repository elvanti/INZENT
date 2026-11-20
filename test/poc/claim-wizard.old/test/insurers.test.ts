import { describe, expect, it } from 'vitest';
import { isFaxNumber, normalizeInsurer, SAMPLE_INSURERS, type Insurer } from '../src/data/insurers';
import { ineligibility, linesInUse } from '../src/domain/claim';
import { fileKey, matchDentalForms } from '../src/features/insurers/dentalFormMatch';
import { insurersToCsv, mergeInsurers, parseInsurerCsv, parseInsurerJson } from '../src/features/insurers/insurerIo';

function insurer(id: string): Insurer {
  const found = SAMPLE_INSURERS.find((i) => i.id === id);
  if (!found) throw new Error(`보험사 없음: ${id}`);
  return found;
}

describe('샘플 보험사 목록', () => {
  it('44곳이고 치아보험 표시와 취급 종목이 서로 맞는다', () => {
    expect(SAMPLE_INSURERS).toHaveLength(44);
    expect(SAMPLE_INSURERS.filter((i) => i.hasDentalInsurance)).toHaveLength(34);
    for (const i of SAMPLE_INSURERS) {
      expect(i.supportedLines.includes('dental')).toBe(i.hasDentalInsurance);
      expect(Boolean(i.dentalFormFileName)).toBe(i.hasDentalInsurance);
      if (i.dispatchMode === 'direct_fax') expect(isFaxNumber(i.faxNumber)).toBe(true);
    }
  });

  it('팩스번호 형식', () => {
    expect(isFaxNumber('0505-161-1114')).toBe(true);
    expect(isFaxNumber('02-2127-2408')).toBe(true);
    expect(isFaxNumber('')).toBe(false);
    expect(isFaxNumber('개별 확인')).toBe(false);
    expect(isFaxNumber(undefined)).toBe(false);
  });

  it('치아보험을 끄면 종목과 양식 정보가 함께 빠진다', () => {
    const off = normalizeInsurer({ ...insurer('samsung_fire'), hasDentalInsurance: false });
    expect(off.supportedLines).toEqual(['non_life', 'pet', 'liability']);
    expect(off).not.toHaveProperty('dentalFormFileName');
    const on = normalizeInsurer({ ...insurer('axa_ins'), hasDentalInsurance: true });
    expect(on.supportedLines).toContain('dental');
    expect(on.dentalFormFileName).toBe('AXA손해보험_치과치료확인서.pdf');
  });
});

describe('청구 가능 보험사', () => {
  const known = linesInUse(SAMPLE_INSURERS);

  it('종목을 취급하지 않는 보험사는 고를 수 없다', () => {
    expect(ineligibility(insurer('samsung_fire'), 'pet', false, known)).toBeNull();
    expect(ineligibility(insurer('samsung_life'), 'pet', false, known)).toBe('line_unsupported');
    expect(ineligibility(insurer('samsung_fire'), 'life', false, known)).toBe('line_unsupported');
  });

  it('치아보험 청구는 치과치료확인서가 있는 보험사만', () => {
    expect(ineligibility(insurer('axa_ins'), 'non_life', true, known)).toBe('no_dental');
    expect(ineligibility(insurer('lina_life'), 'dental', true, known)).toBeNull();
  });

  it('보험사 목록에 없는 새 업권은 종목 제한을 걸지 않는다', () => {
    expect(ineligibility(insurer('samsung_fire'), 'dental_special', false, known)).toBeNull();
  });
});

describe('보험사 목록 가져오기·내보내기', () => {
  it('CSV 로 내보낸 목록을 다시 읽으면 같은 내용이다', () => {
    const csv = insurersToCsv(SAMPLE_INSURERS);
    const result = parseInsurerCsv(csv, 'csv');
    if (!result.ok) throw new Error(result.error);
    expect(result.skipped).toEqual([]);
    expect(result.insurers).toHaveLength(SAMPLE_INSURERS.length);
    const pick = (i: Insurer) => [
      i.name,
      i.dispatchMode,
      i.faxNumber,
      i.callCenterPhone,
      i.supportedLines,
      i.category,
      i.hasDentalInsurance,
    ];
    expect(result.insurers.map(pick)).toEqual(SAMPLE_INSURERS.map(pick));
  });

  it('JSON: 형식이 맞는 항목만 받고 나머지는 이유를 알려 준다', () => {
    const good = {
      id: 'x1',
      name: '새보험',
      supportedLines: ['non_life'],
      dispatchMode: 'direct_fax',
      faxNumber: '02-000-0000',
    };
    const result = parseInsurerJson(
      JSON.stringify([
        good,
        { ...good, id: 'x2', dentalFormUrl: 'javascript:alert(1)' },
        { ...good, id: 'x3', dentalFormDataUrl: 'data:text/html;base64,PHNjcmlwdD4=' },
        { ...good, id: 'x4', dispatchMode: 'pigeon' },
        { id: 'x5' },
      ]),
    );
    if (!result.ok) throw new Error(result.error);
    expect(result.insurers.map((i) => i.id)).toEqual(['x1']);
    expect(result.insurers[0]).toMatchObject({ category: 'non_life', hasDentalInsurance: false });
    expect(result.skipped).toHaveLength(4);
  });

  it('JSON: 배열이 아니거나 문법이 틀리면 실패', () => {
    expect(parseInsurerJson('{"a":1}')).toMatchObject({ ok: false });
    expect(parseInsurerJson('[')).toMatchObject({ ok: false });
  });

  it('병합은 이름이 같으면 덮어쓰되 id 는 유지한다', () => {
    const incoming = normalizeInsurer({
      ...insurer('samsung_fire'),
      id: 'csv_1',
      name: '삼성 화재',
      faxNumber: '0505-999-9999',
    });
    const merged = mergeInsurers(SAMPLE_INSURERS, [incoming], 'merge');
    expect(merged).toHaveLength(SAMPLE_INSURERS.length);
    expect(merged.find((i) => i.id === 'samsung_fire')?.faxNumber).toBe('0505-999-9999');
    expect(mergeInsurers(SAMPLE_INSURERS, [incoming], 'replace')).toEqual([incoming]);
  });
});

describe('치과치료확인서 파일 ↔ 보험사', () => {
  it('파일 이름에서 보험사 부분만 뽑는다', () => {
    expect(fileKey('교보라이프플래닛_치과치료확인서.pdf')).toBe('교보라이프플래닛');
    expect(fileKey('KB 손해보험 - 치과진료확인서(2026).PDF')).toBe('kb손해보험');
  });

  it('이름이 일부 겹치는 보험사를 섞지 않는다', () => {
    const result = matchDentalForms(SAMPLE_INSURERS, [
      'DB생명_치과치료확인서.pdf',
      'KDB생명_치과치료확인서.pdf',
      'DB손해보험_치과치료확인서.pdf',
      '교보라이프플래닛_치과치료확인서.pdf',
      'MG새마을금고_치과치료확인서.pdf',
      '에이스손해보험_치과치료확인서.pdf',
    ]);
    expect(Object.fromEntries(result.matched)).toEqual({
      db_life: 'DB생명_치과치료확인서.pdf',
      kdb_life: 'KDB생명_치과치료확인서.pdf',
      db_ins: 'DB손해보험_치과치료확인서.pdf',
      kyobo_lifeplanet: '교보라이프플래닛_치과치료확인서.pdf',
      mg_mutual: 'MG새마을금고_치과치료확인서.pdf',
      chubb_ace: '에이스손해보험_치과치료확인서.pdf',
    });
    expect(result.ambiguous).toEqual([]);
    expect(result.unmatched).toEqual([]);
  });

  it('애매하거나 겹치거나 못 찾은 파일은 짝짓지 않고 알려 준다', () => {
    const result = matchDentalForms(SAMPLE_INSURERS, [
      '삼성_치과치료확인서.pdf',
      '라이나생명_치과치료확인서.pdf',
      '라이나생명_치과치료확인서(구버전).pdf',
      '없는보험_치과치료확인서.pdf',
      '치과치료확인서.pdf',
    ]);
    expect([...result.matched.keys()]).toEqual(['lina_life']);
    expect(result.ambiguous).toEqual([{ file: '삼성_치과치료확인서.pdf', candidates: ['삼성화재', '삼성생명'] }]);
    expect(result.duplicates).toEqual(['라이나생명_치과치료확인서(구버전).pdf']);
    expect(result.unmatched).toEqual(['없는보험_치과치료확인서.pdf', '치과치료확인서.pdf']);
  });
});
