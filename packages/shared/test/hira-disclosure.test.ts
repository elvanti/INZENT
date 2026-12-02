import { describe, expect, it } from 'vitest';
import {
  HiraDocKind,
  classifySurgery,
  crossCheckSummary,
  evaluateDisclosure,
  extractHiraTable,
  formatDisclosureReport,
  ingredientKeyOf,
  isInjection,
  kcdInRange,
  majorDiseaseOf,
  mergeHiraDocuments,
  normalizeHiraCode,
  parseHiraDocument,
  type BasicVisit,
  type DetailItem,
  type HiraHistory,
  type PrescriptionItem,
  type QuestionResult,
} from '../src/index.js';
import { addMonths, chainIntervals } from '../src/hira-disclosure/dates.js';
import { BASIC_COLUMNS, DETAIL_COLUMNS, RX_COLUMNS, SUMMARY_COLUMNS, hiraPage } from './fixtures/hira-pages.js';

describe('상병코드', () => {
  it('심평원 접두(A 양방·B 한방)를 떼고 점을 넣는다', () => {
    expect(normalizeHiraCode('AI109')).toEqual({ kcd: 'I10.9', medicine: '양방' });
    expect(normalizeHiraCode('BU303')).toEqual({ kcd: 'U30.3', medicine: '한방' });
    expect(normalizeHiraCode('AJ40')).toEqual({ kcd: 'J40', medicine: '양방' });
    expect(normalizeHiraCode('K35.8')).toEqual({ kcd: 'K35.8', medicine: '' });
    expect(normalizeHiraCode('$').kcd).toBeNull();
    expect(normalizeHiraCode('').kcd).toBeNull();
  });

  it('범위·주요 질병', () => {
    expect(kcdInRange('C50.9', 'C00', 'C97')).toBe(true);
    expect(kcdInRange('D12.6', 'D00', 'D09')).toBe(false);
    expect(kcdInRange('K70.3', 'K70.3', 'K70.3')).toBe(true);
    expect(kcdInRange('K70.0', 'K70.3', 'K70.3')).toBe(false);
    expect(majorDiseaseOf('I63.9')?.label).toBe('뇌경색');
    expect(majorDiseaseOf('I61.0')?.label).toBe('뇌출혈');
    expect(majorDiseaseOf('I25.2')?.label).toBe('심근경색');
    expect(majorDiseaseOf('I25.1')).toBeNull();
    expect(majorDiseaseOf('D05.1')?.label).toBe('암');
    expect(majorDiseaseOf('I10.9')).toBeNull();
  });
});

describe('날짜 구간', () => {
  it('빈 날 허용치 안이면 이어 붙이고 덮인 날만 센다', () => {
    const c = chainIntervals(
      [
        { start: '2025-01-01', end: '2025-01-30' },
        { start: '2025-01-20', end: '2025-02-10' }, // 겹침
        { start: '2025-02-15', end: '2025-02-20' }, // 4일 빔
        { start: '2025-03-10', end: '2025-03-10' }, // 17일 빔 → 끊김
      ],
      7,
    );
    expect(c).toHaveLength(2);
    expect(c[0]).toMatchObject({ start: '2025-01-01', end: '2025-02-20', coveredDays: 41 + 6, spanDays: 51, parts: 3 });
  });

  it('달 빼기는 말일을 맞춘다', () => {
    expect(addMonths('2026-05-31', -3)).toBe('2026-02-28');
    expect(addMonths('2026-01-16', -60)).toBe('2021-01-16');
  });
});

describe('PDF 글자 → 표', () => {
  const page = hiraPage({
    title: '기본진료정보',
    printed: '2026-1-16 5:06 PM',
    columns: BASIC_COLUMNS,
    rows: [
      [['1'], ['2025-11-13'], ['가나다라마바', '약국'], ['일반의'], ['외래'], ['$'], ['해당없음'], ['1'], ['242,070']],
      // 칸이 5줄로 길게 접힌 행 바로 뒤에 한 줄짜리 행 — 끝줄이 아래 행으로 넘어가면 안 된다
      [['2'], ['2025-10-30'], ['하나의원'], ['내과'], ['외래'], ['AI109'], ['(양방)기', '타 및 상세', '불명의 원', '발성 고혈', '압'], ['1'], ['15,440']],
      [['3'], ['2025-10-01'], ['둘정형외과'], ['정형외과'], ['외래'], ['AM5456'], ['(양방)요통'], ['1'], ['8,810']],
      [['4'], ['2025-09-01'], ['셋병원'], ['외과'], ['입원'], ['AK358'], ['(양방)급성 충수염'], ['4'], ['1,200,000']],
    ],
    mergeHeader: [2, 3],
    merge: [[2, 4]],
  });

  it('여러 줄 칸, 길이가 다른 행, 합쳐진 조각을 바르게 나눈다', () => {
    const t = extractHiraTable([page]);
    expect(t.title).toBe('기본진료정보');
    expect(t.printedOn).toBe('2026-01-16');
    expect(t.headers).toEqual([
      '순번',
      '진료시작일',
      '병·의원&약국',
      '진단과',
      '입원/외래',
      '주상병코드',
      '주상병명',
      '내원일수',
      '총진료비(건강보험적용분)',
    ]);
    expect(t.rows.map((r) => r[0])).toEqual(['1', '2', '3', '4']);
    expect(t.rows[0]![2]).toBe('가나다라마바약국');
    expect(t.rows[1]![6]).toBe('(양방)기타 및 상세불명의 원발성 고혈압');
    expect(t.rows[2]![6]).toBe('(양방)요통');
    expect(t.rows[2]!.slice(4, 6)).toEqual(['외래', 'AM5456']); // '외래 AM5456' 한 조각을 나눔
    expect(t.warnings).toEqual([]);
  });

  it('머리글로 종류를 정하고 기록으로 바꾼다', () => {
    const doc = parseHiraDocument([page], 'scan_001.pdf');
    expect(doc.kind).toBe(HiraDocKind.BASIC);
    expect(doc.basic[1]).toMatchObject({ kcd: 'I10.9', diseaseName: '기타 및 상세불명의 원발성 고혈압', medicine: '양방' });
    expect(doc.basic[3]).toMatchObject({ visitType: '입원', days: 4, kcd: 'K35.8', totalCost: 1_200_000 });
  });

  it('제목이 없어도 머리글로 4종을 가린다', () => {
    const kind = (columns: typeof BASIC_COLUMNS, row: string[][]) =>
      parseHiraDocument([hiraPage({ title: '', columns, rows: [row] })]).kind;
    expect(kind(DETAIL_COLUMNS, [['1'], ['2025-01-01'], ['하나의원'], ['진찰료/초진(양방)'], ['초진진찰료-의원'], ['1'], ['1'], ['1']])).toBe('detail');
    expect(kind(RX_COLUMNS, [['1'], ['2025-01-01'], ['하나약국'], ['처방조제'], ['가나정'], ['amlodipine'], ['1'], ['1'], ['30']])).toBe('prescription');
    expect(kind(SUMMARY_COLUMNS, [['1'], ['하나의원'], ['0(3)'], ['30,000']])).toBe('summary');
  });

  it('칸 안에서 길게 접힌 글자는 옆 칸으로 나누지 않는다', () => {
    const p = hiraPage({
      title: '세부진료정보',
      columns: DETAIL_COLUMNS,
      rows: [[['1'], ['2025-01-01'], ['하나병원'], ['특수장비/CT진단(양방)'], ['일반전산화단층영상진단-', '두부-특수검사-CT 혈관조', '영'], ['1'], ['1'], ['1']]],
    });
    // 둘째 줄이 열 사이 경계는 넘지만 옆 열 머리글 앞에서 끝나게 한다(실제 PDF: 줄 끝 439pt, 옆 머리글 시작 446pt)
    const long = p.items.find((i) => i.str.startsWith('두부'))!;
    long.width = 439 - long.x;
    const doc = parseHiraDocument([p]);
    expect(doc.detail[0]).toMatchObject({ name: '일반전산화단층영상진단-두부-특수검사-CT 혈관조영', dose: '1' });
  });
});

describe('진료정보요약 대조', () => {
  const v = (provider: string, visitType: string, days: number): BasicVisit => ({
    seq: 1, date: '2025-01-01', provider, department: '', visitType, rawCode: 'AI109', kcd: 'I10.9', diseaseName: '', medicine: '양방', days, totalCost: null,
  });
  it('기관별 일수가 맞으면 조용하고, 다르면 알린다', () => {
    const basic = [v('하나의원', '외래', 1), v('하나의원', '외래', 1), v('셋병원', '입원', 4)];
    expect(crossCheckSummary(basic, [
      { seq: 1, provider: '하나의원', inpatientDays: 0, outpatientDays: 2, totalCost: null },
      { seq: 2, provider: '셋병원', inpatientDays: 4, outpatientDays: 0, totalCost: null },
    ])).toEqual([]);
    expect(crossCheckSummary(basic, [{ seq: 1, provider: '하나의원', inpatientDays: 0, outpatientDays: 3, totalCost: null }])).toHaveLength(2);
  });
});

describe('분류 규칙', () => {
  it('수술은 좁게, 처치·재료는 뺀다', () => {
    expect(classifySurgery({ category: '처치 및 수술/처치 및 수술(양방)', name: '결장경하 종양 수술-폴립절제술' })).toBe('surgery');
    expect(classifySurgery({ category: '처치 및 수술/처치 및 수술(양방)', name: '제왕절개만출술' })).toBe('surgery');
    expect(classifySurgery({ category: '처치 및 수술/처치 및 수술(양방)', name: '절제용 SNARE' })).toBeNull();
    expect(classifySurgery({ category: '처치 및 수술/캐스트(양방)', name: '부목-단하지[하퇴로부터족부까지]' })).toBeNull();
    expect(classifySurgery({ category: '처치 및 수술/처치 및 수술(양방)', name: '치근활택술[1/3악당]' })).toBeNull();
    expect(classifySurgery({ category: '처치 및 수술/처치 및 수술(양방)', name: '절개술[배농포함]' })).toBe('check');
    expect(classifySurgery({ category: '검사료/자체검사(양방)', name: '결장경검사' })).toBeNull();
    // 티눈 냉동응고술은 수술(2026-11-29 사용자 기준)
    expect(classifySurgery({ category: '처치 및 수술/처치 및 수술(양방)', name: '티눈제거술(전기소작,냉동응고술 또는 약물밀봉대)' })).toBe('surgery');
    // '고정술'이 들어가도 응급고정술(목 보호대·부목 채우기)은 처치다. 골절 내고정술은 수술
    expect(classifySurgery({ category: '처치 및 수술/처치 및 수술(양방)', name: '응급고정술[Cervical Collar 착용 등을 이용한경추부 고정]' })).toBeNull();
    expect(classifySurgery({ category: '처치 및 수술/처치 및 수술(양방)', name: '관혈적정복술-내고정술' })).toBe('surgery');
  });

  it('성분 키와 주사제', () => {
    expect(ingredientKeyOf({ ingredient: 'clopidogrel bisulfate (as clopidogrel)', drugName: '' })).toBe('clopidogrel');
    expect(ingredientKeyOf({ ingredient: 'chlorpheniramin e maleate', drugName: '' })).toBe('chlorpheniramine');
    expect(ingredientKeyOf({ ingredient: 'null', drugName: '가나탕_(1포)' })).toBe('가나탕');
    expect(isInjection({ drugName: '가나미다졸람주사_(5mg/5mL)' })).toBe(true);
    expect(isInjection({ drugName: '가나트리암시놀론주_(40mg/1mL)' })).toBe(true);
    expect(isInjection({ drugName: '가나정(아세클로페낙)_(0.1g/1정)' })).toBe(false);
  });
});

// ── 판정 시나리오(모두 지어낸 자료) ─────────────────────────────────────

let seq = 0;
const visit = (date: string, provider: string, rawCode: string, name: string, o: Partial<BasicVisit> = {}): BasicVisit => {
  const { kcd, medicine } = normalizeHiraCode(rawCode);
  return {
    seq: ++seq, date, provider, department: '내과', visitType: '외래', rawCode, kcd, diseaseName: name, medicine, days: 1, totalCost: 10_000, ...o,
  };
};
const pharmacy = (date: string, provider: string, rawCode = '$') => visit(date, provider, rawCode, '', { department: '일반의' });
const rx = (date: string, provider: string, drugName: string, ingredient: string, totalDays: number, dispenseType = '처방조제'): PrescriptionItem => ({
  seq: ++seq, date, provider, dispenseType, drugName, ingredient, dose: '1', timesPerDay: '1', totalDays,
});
const detail = (date: string, provider: string, category: string, name: string): DetailItem => ({
  seq: ++seq, date, provider, category, name, dose: '1', timesPerDay: '1', totalDays: 1,
});

function scenario(): HiraHistory {
  const basic: BasicVisit[] = [];
  const prescriptions: PrescriptionItem[] = [];
  const details: DetailItem[] = [];
  // 고혈압: 2021-03 부터 60일씩, 약국 청구 주상병도 고혈압
  let d = '2021-03-02';
  for (let i = 0; i < 29; i++) {
    basic.push(visit(d, '하나내과의원', 'AI109', '본태성 고혈압'));
    basic.push(pharmacy(d, '하나약국', 'AI109'));
    prescriptions.push(rx(d, '하나약국', '가나디핀정_(5mg/1정)', 'amlodipine besylate (as amlodipine)', 60));
    d = new Date(Date.parse(d) + 60 * 86_400_000).toISOString().slice(0, 10);
  }
  // 같은 날 기관지염 진료 → 약국 청구 주상병은 기관지염이지만 혈압약이 섞임
  basic.push(visit('2024-01-13', '하나이비인후과의원', 'AJ40', '기관지염', { department: '이비인후과' }));
  basic.push(pharmacy('2024-01-13', '둘약국', 'AJ40'));
  prescriptions.push(rx('2024-01-13', '둘약국', '가나디핀정_(5mg/1정)', 'amlodipine besylate (as amlodipine)', 60));
  prescriptions.push(rx('2024-01-13', '둘약국', '다라캡슐_(1캡슐)', 'erdosteine', 5));
  // 뇌경색: 대학병원 + 문전약국($), 마지막 처방은 병원 진료가 아직 안 보임
  for (const day of ['2021-04-01', '2021-10-01', '2022-04-01', '2022-10-01', '2023-04-01', '2023-10-01', '2024-04-01', '2024-10-01', '2025-04-01']) {
    basic.push(visit(day, '가나대학교병원', 'AI639', '뇌경색증', { department: '신경과' }));
    basic.push(pharmacy(day, '대학앞약국'));
    prescriptions.push(rx(day, '대학앞약국', '마바정_(75mg/1정)', 'clopidogrel bisulfate (as clopidogrel)', 180));
  }
  basic.push(pharmacy('2025-09-28', '대학앞약국'));
  prescriptions.push(rx('2025-09-28', '대학앞약국', '마바정_(75mg/1정)', 'clopidogrel bisulfate (as clopidogrel)', 180));
  // 충수염 입원 4일 + 수술, 짧은 입원 2일
  basic.push(visit('2023-05-01', '셋병원', 'AK358', '급성 충수염', { visitType: '입원', days: 4, department: '외과' }));
  details.push(detail('2023-05-01', '셋병원', '처치 및 수술/처치 및 수술(양방)', '충수절제술-단순'));
  basic.push(visit('2024-06-01', '셋병원', 'AA099', '위장염', { visitType: '입원', days: 2, department: '내과' }));
  // 상복부 통증 → 검사 → 추가검사(내시경)
  basic.push(visit('2025-06-30', '넷병원', 'AR1019', '상복부통증'));
  details.push(detail('2025-06-30', '넷병원', '검사료/자체검사(양방)', '크레아티닌'));
  basic.push(visit('2025-07-11', '넷병원', 'AR1019', '상복부통증'));
  details.push(detail('2025-07-11', '넷병원', '검사료/자체검사(양방)', '위내시경검사'));
  prescriptions.push(rx('2025-07-11', '넷병원', '가나미다졸람주사_(5mg/5mL)', 'midazolam', 1, '외래'));
  // 수면제 30일(1년 안)
  basic.push(visit('2025-08-01', '다섯정신건강의학과의원', 'AG470', '불면증', { department: '정신건강의학과' }));
  prescriptions.push(rx('2025-08-01', '다섯정신건강의학과의원', '가나졸피뎀정_(10mg/1정)', 'zolpidem tartrate', 30, '외래'));
  // 3개월 안: 새 진단(급성 기관지염), 치과
  basic.push(visit('2025-12-01', '여섯의원', 'AJ209', '급성 기관지염'));
  basic.push(visit('2025-12-05', '일곱치과의원', 'AK053', '만성 치주염', { department: '치주과' }));
  details.push(detail('2025-12-05', '일곱치과의원', '처치 및 수술/처치 및 수술(양방)', '치석제거[1/3악당]'));
  return { basic, detail: details, prescriptions, summary: [], printedOn: '2026-01-16', warnings: [] };
}

describe('알릴의무 판정', () => {
  const report = evaluateDisclosure(scenario());
  const q = (id: QuestionResult['id']) => [...report.standard, ...report.simplified].find((x) => x.id === id)!;
  const verdictOf = (id: QuestionResult['id'], group: string) => q(id).findings.find((f) => f.groupKey === group)?.verdict;

  it('기준일은 PDF 출력일', () => {
    expect(report.referenceDate).toBe('2026-01-16');
    expect(q('S1')).toMatchObject({ from: '2025-10-16', to: '2026-01-16' });
  });

  it('치과는 판정에서 뺀다', () => {
    expect(report.diseases.some((d) => d.groupKey === 'K05')).toBe(false);
    expect(report.excluded.map((e) => e.reason)).toContain('치과 진료');
  });

  it('S1 3개월: 새 진단과 계속 투약(진료 없이 처방만 이어진 뇌경색 포함)', () => {
    expect(q('S1').answer).toBe('예');
    expect(verdictOf('S1', 'J20')).toBe('disclose');
    expect(verdictOf('S1', 'I63')).toBe('disclose'); // 2025-09-28 처방(180일)이 기준일까지 이어짐
    expect(verdictOf('S1', 'I10')).toBe('disclose');
  });

  it('S2 상시 복용: 이어진 처방은 고지, 주사제는 보지 않고, 마약류 성분은 확인', () => {
    expect(verdictOf('S2', 'I63')).toBe('disclose');
    expect(verdictOf('S2', 'I10')).toBe('disclose');
    expect(verdictOf('S2', 'G47')).toBe('check');
    expect(q('S2').findings.some((f) => f.reasons.some((r) => r.includes('미다졸람')))).toBe(false);
  });

  it('S3 같은 기관 검사 후 추가검사는 확인 필요', () => {
    expect(q('S3').answer).toBe('확인 필요');
    expect(verdictOf('S3', 'R10')).toBe('check');
  });

  it('S4 5년: 입원은 하루라도 고지(2일 입원 포함)·수술은 고지', () => {
    expect(verdictOf('S4', 'K35')).toBe('disclose');
    expect(q('S4').findings.find((f) => f.groupKey === 'K35')!.reasons.join(' ')).toMatch(/입원 2023-05-01 4일.*수술 2023-05-01 충수절제술/);
    expect(verdictOf('S4', 'A09')).toBe('disclose');
    expect(q('S4').label).not.toContain('3일');
    expect(verdictOf('S4', 'I10')).toBe('disclose');
  });

  it('섞인 처방의 혈압약은 성분 기준으로 고혈압에 붙인다', () => {
    const j40 = report.diseases.find((d) => d.groupKey === 'J40')!;
    expect(j40.medications.some((m) => m.ingredient === 'amlodipine')).toBe(false);
    expect(report.warnings.join(' ')).toContain('성분 기준으로 상병을 고친 처방 1건');
  });

  it('E1 간편 3개월: 새 진단만 고지, 계속 다니던 병은 고지 대상 아님', () => {
    expect(verdictOf('E1', 'J20')).toBe('disclose');
    expect(verdictOf('E1', 'I10')).toBeUndefined(); // 3개월 안에 고혈압 진료가 없음(처방만)
    expect(q('E1').answer).toBe('예');
  });

  it('E2 10년 입원·수술, E3 5년 주요 질병', () => {
    expect(verdictOf('E2', 'K35')).toBe('disclose');
    expect(verdictOf('E2', 'A09')).toBe('disclose');
    expect(verdictOf('E3', 'I63')).toBe('disclose');
    expect(verdictOf('E3', 'I10')).toBeUndefined();
  });

  it('간편 3개월: 전부터 다니던 병의 진료는 해당없음(skip)', () => {
    const h = scenario();
    h.basic.push(visit('2025-12-20', '하나내과의원', 'AI109', '본태성 고혈압'));
    const r = evaluateDisclosure(h);
    const f = r.simplified[0]!.findings.find((x) => x.groupKey === 'I10')!;
    expect(f.verdict).toBe('skip');
    expect(f.reasons.join(' ')).toContain('재진단 아님');
  });

  it('글로 옮긴 결과', () => {
    const text = formatDisclosureReport(report);
    expect(text).toContain('■ S1');
    expect(text).toContain('[간편체]');
    expect(text).toContain('[판정에서 뺀 기록');
  });

  it('기준일을 따로 줄 수 있고, 자료가 기준일보다 한참 앞서 끝나면 알린다', () => {
    const r = evaluateDisclosure(scenario(), { referenceDate: '2026-11-13' });
    expect(r.referenceDate).toBe('2026-11-13');
    expect(r.warnings.join(' ')).toMatch(/기준일보다 \d+일 앞선다/);
  });
});

describe('문서 합치기', () => {
  it('같은 파일을 두 번 넣으면 한 번만 쓰고, 빠진 종류를 알린다', () => {
    const page = hiraPage({
      title: '기본진료정보',
      printed: '2026-1-16 5:06 PM',
      columns: BASIC_COLUMNS,
      rows: [[['1'], ['2025-11-13'], ['하나의원'], ['내과'], ['외래'], ['AI109'], ['(양방)고혈압'], ['1'], ['15,440']]],
    });
    const a = parseHiraDocument([page], 'a.pdf');
    const b = parseHiraDocument([page], 'b.pdf');
    const h = mergeHiraDocuments([a, b]);
    expect(h.basic).toHaveLength(1);
    expect(h.printedOn).toBe('2026-01-16');
    expect(h.warnings.join(' ')).toContain('세부진료정보가 없어');
    expect(h.warnings.join(' ')).toContain('내용이 같아');
  });
});

describe('S4 계속 7일 이상 치료', () => {
  // 사용자 기준(2026-11-29): 계속 치료는 같은 병으로 받은 진료 횟수. 7일 처방은 7일 투약이지 7일 치료가 아니다
  const hist = (visitDates: string[], rxDays: number) =>
    ({
      basic: visitDates.flatMap((d) => [visit(d, '여덟의원', 'AJ209', '급성 기관지염'), pharmacy(d, '여덟약국', 'AJ209')]),
      detail: [],
      prescriptions: visitDates.map((d) => rx(d, '여덟약국', '가나정_(1정)', 'acetaminophen', rxDays)),
      summary: [],
      printedOn: '2026-01-16',
      warnings: [],
    }) as HiraHistory;
  const s4 = (h: HiraHistory) =>
    evaluateDisclosure(h).standard.find((x) => x.id === 'S4')!.findings.find((f) => f.groupKey === 'J20');

  it('외래 1회 + 7일·29일 처방은 고지 아님, 30일 처방은 투약으로 고지', () => {
    expect(s4(hist(['2024-05-01'], 7))).toBeUndefined();
    expect(s4(hist(['2024-05-01'], 29))).toBeUndefined();
    expect(s4(hist(['2024-05-01'], 30))!.reasons.join(' ')).toMatch(/계속 투약 30일/);
  });

  it('같은 병으로 진료 7회면 계속 치료로 고지(간격 무관), 6회는 아님', () => {
    const seven = ['2022-01-03', '2022-06-10', '2023-02-01', '2023-09-09', '2024-01-15', '2024-08-20', '2025-03-03'];
    const f = s4(hist(seven, 3))!;
    expect(f.verdict).toBe('disclose');
    expect(f.reasons.join(' ')).toContain('계속 치료 7회(2022-01-03~2025-03-03)');
    expect(s4(hist(seven.slice(0, 6), 3))).toBeUndefined();
  });
});

describe('판정 경계(CodeRabbit 지적)', () => {
  const H = (o: Partial<HiraHistory>): HiraHistory =>
    ({ basic: [], detail: [], prescriptions: [], summary: [], printedOn: '2026-12-01', warnings: [], ...o }) as HiraHistory;
  const Q = (h: HiraHistory, id: QuestionResult['id']) =>
    [...evaluateDisclosure(h).standard, ...evaluateDisclosure(h).simplified].find((x) => x.id === id)!;

  it('치과 한 번 간 병원의 다른 날 진료·시술은 빼지 않는다(치과 진료일만 뺀다)', () => {
    const h = H({
      basic: [
        visit('2026-01-05', '열병원', 'AK053', '치주염', { department: '치과' }),
        visit('2026-01-08', '열병원', 'AK358', '급성 충수염', { department: '외과', visitType: '입원', days: 4 }),
      ],
      detail: [detail('2026-01-08', '열병원', '처치 및 수술/처치 및 수술(양방)', '충수절제술-단순')],
    });
    expect(Q(h, 'S4').findings.find((f) => f.groupKey === 'K35')?.reasons.join(' ')).toContain('충수절제술');
  });

  it('상병을 못 찾은 수술도 S4·E2 에서 본다', () => {
    const h = H({ detail: [detail('2026-06-01', '열병원', '처치 및 수술/처치 및 수술(양방)', '충수절제술-단순')] });
    expect(Q(h, 'E2').answer).toBe('예');
  });

  it('기준일 뒤 입원·수술·처방은 넣지 않고, 기간 밖 처방일은 세지 않는다', () => {
    const after = H({
      basic: [visit('2026-12-02', '열병원', 'AK358', '급성 충수염', { visitType: '입원', days: 4 })],
      prescriptions: [rx('2026-12-02', '열병원', '가나정_(1정)', 'amlodipine', 90, '외래')],
    });
    expect(Q(after, 'S4').findings.find((f) => f.groupKey === 'K35')).toBeUndefined();
    expect(Q(after, 'E2').findings.find((f) => f.groupKey === 'K35')).toBeUndefined();
    expect(Q(after, 'S2').findings).toEqual([]);
    // 2021-11-21 시작 45일 처방: 5년 기간(2021-12-01~) 안에는 35일만 — 2021-11-01 시작이면 기간 안 15일로 30일 미만
    const short = H({
      basic: [visit('2021-11-01', '열의원', 'AI109', '고혈압')],
      prescriptions: [rx('2021-11-01', '열의원', '가나정_(1정)', 'amlodipine', 45, '외래')],
    });
    expect(Q(short, 'S4').findings.find((f) => f.groupKey === 'I10')).toBeUndefined();
  });

  it('자료가 질문 기간 안에서 시작하면 자료상 첫 진료는 확인 필요(E1)', () => {
    const h = H({ basic: [visit('2026-11-15', '열의원', 'AJ209', '급성 기관지염')] });
    const f = Q(h, 'E1').findings.find((x) => x.groupKey === 'J20')!;
    expect(f.verdict).toBe('check');
    expect(f.reasons.join(' ')).toContain('그 전 진료를 알 수 없음');
  });

  it('E3: 같은 묶음의 최근 코드가 주요 질환이 아니어도 기간 안 주요 질환 진료를 본다', () => {
    const h = H({
      basic: [
        visit('2025-01-10', '열병원', 'AK746', '간경화'),
        visit('2026-11-01', '열병원', 'AK740', '간섬유증'),
      ],
    });
    expect(Q(h, 'E3').findings.find((f) => f.groupKey === 'K74')?.verdict).toBe('disclose');
  });

  it('S1: 수술인지 모르는 시술만 있으면 확인 필요(수술로 적지 않는다)', () => {
    expect(classifySurgery({ category: '처치 및 수술/처치 및 수술(양방)', name: '절개배농술' })).toBe('check');
    const h = H({ detail: [detail('2026-11-01', '열의원', '처치 및 수술/처치 및 수술(양방)', '절개배농술')] });
    const s1 = Q(h, 'S1');
    expect(s1.answer).toBe('확인 필요');
    expect(s1.findings[0]!.reasons.join(' ')).toContain('수술 여부 확인 2026-11-01 절개배농술');
  });

  it('후보 없는 약국 처방은 앞선 확실한 연결만 따른다(뒤에 생긴 진단을 붙이지 않는다)', () => {
    const h = H({
      basic: [visit('2026-02-10', '열의원', 'AI109', '고혈압')],
      prescriptions: [
        rx('2026-01-10', '열약국', '가나정_(1정)', 'amlodipine', 30),
        rx('2026-02-10', '열의원', '가나정_(1정)', 'amlodipine', 30, '외래'),
      ],
    });
    const r = evaluateDisclosure(h);
    expect(r.diseases.find((d) => d.groupKey === 'I10')?.firstDate).toBe('2026-02-10');
    // 뒤 처방이 3건 이상 같은 상병이어도(다수결 보정) 앞의 상병 미확인 처방을 끌어오지 않는다
    const many = H({
      basic: ['2026-02-10', '2026-03-10', '2026-04-10'].map((d) => visit(d, '열의원', 'AI109', '고혈압')),
      prescriptions: [
        rx('2026-01-10', '열약국', '가나정_(1정)', 'amlodipine', 30),
        ...['2026-02-10', '2026-03-10', '2026-04-10'].map((d) => rx(d, '열의원', '가나정_(1정)', 'amlodipine', 30, '외래')),
      ],
    });
    expect(evaluateDisclosure(many).diseases.find((d) => d.groupKey === 'I10')?.firstDate).toBe('2026-02-10');
  });

  it('치과 상병(K00~K08)으로 뺀 날의 시술은 상병 미확인 수술로 남기지 않는다', () => {
    const h = H({
      basic: [visit('2026-11-01', '열병원', 'AK021', '상아질우식')],
      detail: [detail('2026-11-01', '열병원', '처치 및 수술/처치 및 수술(양방)', '충수절제술-단순')],
    });
    expect(Q(h, 'E2').answer).toBe('아니오');
  });

  it('E1: 상병을 모르는 3개월 안 수술도 E2 처럼 본다', () => {
    const h = H({ detail: [detail('2026-11-01', '열의원', '처치 및 수술/처치 및 수술(양방)', '충수절제술-단순')] });
    expect(Q(h, 'E2').answer).toBe('예');
    expect(Q(h, 'E1').answer).toBe('예');
  });
});

describe('문서 읽기 경계(CodeRabbit 지적)', () => {
  const row = (seq: string, date: string, provider: string, code = 'AI109') =>
    [[seq], [date], [provider], ['내과'], ['외래'], [code], ['(양방)고혈압'], ['1'], ['15,440']];

  it('달력에 없는 날짜·출력 시각은 버리고 알린다', () => {
    const page = hiraPage({ title: '기본진료정보', printed: '2025-2-29 5:06 PM', columns: BASIC_COLUMNS, rows: [row('1', '2025-02-29', '하나의원')] });
    const doc = parseHiraDocument([page], 'x.pdf');
    expect(doc.printedOn).toBeNull();
    expect(doc.basic).toHaveLength(0);
    expect(doc.warnings.join(' ')).toContain('날짜로 읽지 못함');
  });

  it('같은 내용을 다른 날 출력한 파일이 있으면 최근 출력일을 쓰고 어긋남을 알린다', () => {
    const p = (printed: string) => hiraPage({ title: '기본진료정보', printed, columns: BASIC_COLUMNS, rows: [row('1', '2025-11-13', '하나의원')] });
    const h = mergeHiraDocuments([parseHiraDocument([p('2026-1-15 5:06 PM')], 'jan.pdf'), parseHiraDocument([p('2026-2-15 5:06 PM')], 'feb.pdf')]);
    expect(h.printedOn).toBe('2026-02-15');
    expect(h.warnings.join(' ')).toContain('출력일이 서로 다른');
  });

  it('요약이 한 기관을 여러 줄로 나눠도 더해서 한 번 비교한다', () => {
    const v = (days: number): BasicVisit => ({
      seq: 1, date: '2025-01-01', provider: '하나의원', department: '', visitType: '외래', rawCode: 'AI109', kcd: 'I10.9', diseaseName: '', medicine: '양방', days, totalCost: null,
    });
    expect(
      crossCheckSummary([v(5)], [
        { seq: 1, provider: '하나의원', inpatientDays: 0, outpatientDays: 2, totalCost: null },
        { seq: 2, provider: '하나의원', inpatientDays: 0, outpatientDays: 3, totalCost: null },
      ]),
    ).toEqual([]);
  });

  it('뒤쪽에 칸이 빠졌으면 이름으로 첫 쪽 머리글에 맞춘다(밀리지 않는다)', () => {
    const first = hiraPage({ title: '기본진료정보', printed: '2026-1-16 5:06 PM', columns: BASIC_COLUMNS, rows: [row('1', '2025-11-13', '하나의원')] });
    // 2쪽: 병·의원 칸이 없다
    const cols2 = BASIC_COLUMNS.filter((c) => c.header[0] !== '병·의원&약국');
    const r2 = row('2', '2025-11-14', '').filter((_, i) => i !== 2);
    const second = hiraPage({ title: '기본진료정보', columns: cols2, rows: [r2] });
    const t = extractHiraTable([first, second]);
    const codeCol = t.headers.findIndex((h) => h.includes('주상병') && h.includes('코드'));
    expect(t.rows[1]![codeCol]).toBe('AI109');
    expect(t.warnings.join(' ')).toContain('칸 이름으로 맞춤');
  });
});
