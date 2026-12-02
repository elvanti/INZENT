import { describe, expect, it } from 'vitest';
import nonLifeV1 from '../../../data/claim-templates/non_life/v1.json' with { type: 'json' };
import { validateSeedFiles, type SeedFile } from '../src/index.js';

// TASK-050 시드 검증 규칙(합성 자료). 저장소 data/ 전체 검사는 tooling/seed-validate/seed-data.test.mjs.

const tpl: SeedFile = { path: 'claim-templates/non_life/v1.json', data: nonLifeV1 };
const field = (nonLifeV1 as { fields: { key: string; options?: { value: string }[] }[] }).fields.find((f) => f.options)!;
const parties = (nonLifeV1 as { parties: { role: string; signature?: boolean }[] }).parties;
const signer = parties.find((p) => p.signature)!;
const nonSigner = parties.find((p) => !p.signature);

const insurer = (over: Record<string, unknown> = {}, line: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  id: 1,
  code: 'ganada',
  name: '가나다손해보험',
  shortName: '가나다',
  lines: [{ line: 'non_life', claimFaxNumber: '0212345678', faxSource: 'official', sourceUrl: 'https://example.com/claim', verifiedAt: '2026-11-18', ...line }],
  ...over,
});
const layout = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  templateLine: 'non_life',
  templateVersion: 1,
  insurer: 'ganada',
  version: 1,
  status: 'draft',
  basePdf: null,
  fieldMap: [
    { source: `field.${field.key}`, kind: 'check', page: 1, x: 10, y: 10, value: field.options![0]!.value },
    { source: `party.${signer.role}.signature`, kind: 'signature', page: 1, x: 100, y: 700, w: 120 },
    { source: `party.${signer.role}.rrn`, kind: 'digits', page: 1, x: 10, y: 50, cells: 13 },
  ],
  ...over,
});
const run = (...files: SeedFile[]) => validateSeedFiles([tpl, ...files]).issues.map((i) => `${i.path}: ${i.message}`);
const INS = (data: unknown, code = 'ganada'): SeedFile => ({ path: `insurers/${code}.json`, data });
const LAY = (data: unknown, path = 'claim-forms/non_life/ganada/v1.json'): SeedFile => ({ path, data });

describe('보험사 시드', () => {
  it('정상 보험사·양식은 문제 없음', () => {
    expect(run(INS(insurer()), LAY(layout()))).toEqual([]);
  });

  it('팩스번호는 숫자만, 출처·검증일 없이 둘 수 없다(DB CHECK와 같음)', () => {
    expect(run(INS(insurer({}, { claimFaxNumber: '02-1234-5678' })))).toHaveLength(1);
    expect(run(INS(insurer({}, { verifiedAt: null })))[0]).toContain('출처');
    expect(run(INS(insurer({}, { sourceUrl: null })))[0]).toContain('출처');
    expect(run(INS(insurer({}, { claimFaxNumber: null, faxSource: null, sourceUrl: null, verifiedAt: null })))).toEqual([]); // 미확인은 null
  });

  it('D-052 팩스 방식·출처 규칙', () => {
    const U = 'https://github.com/OSQTR/bozone/blob/main/info/2026-11-21_insurer-contacts-user.md';
    const nul = { claimFaxNumber: null, faxSource: null, sourceUrl: null, verifiedAt: null };
    // 통과
    expect(run(INS(insurer({}, { claimFaxMode: 'fixed' })))).toEqual([]);
    expect(run(INS(insurer({}, { faxSource: 'user', sourceUrl: U, verifiedAt: '2026-11-21' })))).toEqual([]);
    for (const m of ['customer_issued', 'online_only', 'unknown']) expect(run(INS(insurer({}, { ...nul, claimFaxMode: m })))).toEqual([]);
    expect(validateSeedFiles([INS(insurer({}, nul))]).data.insurers[0]!.lines[0]!.claimFaxMode).toBe('unknown');
    expect(validateSeedFiles([INS(insurer())]).data.insurers[0]!.lines[0]!.claimFaxMode).toBe('fixed');
    // 거부
    expect(run(INS(insurer({}, { claimFaxMode: 'customer_issued' }))).join()).toContain('null이어야');
    expect(run(INS(insurer({}, { claimFaxMode: 'online_only' }))).join()).toContain('null이어야');
    expect(run(INS(insurer({}, { ...nul, claimFaxMode: 'fixed' }))).join()).toContain('fixed');
    expect(run(INS(insurer({}, { claimFaxMode: 'unknown' }))).join()).toContain('fixed');
    expect(run(INS(insurer({}, { claimFaxMode: 'bogus' })))).toHaveLength(1);
    expect(run(INS(insurer({}, { faxSource: null }))).join()).toContain('faxSource');
    expect(run(INS(insurer({}, { ...nul, faxSource: 'official' }))).join()).toContain('faxSource');
    expect(run(INS(insurer({}, { faxSource: 'user' }))).join()).toContain('사용자 원본');
  });

  it('D-052 callCenterPhone·kind·mergedInto', () => {
    expect(run(INS(insurer({ callCenterPhone: '15885114', kind: 'mutual_aid' })))).toEqual([]);
    expect(run(INS(insurer({ callCenterPhone: '1588-5114' })))).toHaveLength(1);
    expect(run(INS(insurer({ callCenterPhone: '1234567' })))).toHaveLength(1);
    expect(run(INS(insurer({ kind: 'bank' })))).toHaveLength(1);
    const parent = INS(insurer({ code: 'parent', id: 2 }), 'parent');
    expect(run(INS(insurer({ active: false, mergedInto: 'parent' })), parent)).toEqual([]);
    expect(run(INS(insurer({ mergedInto: 'parent' })), parent).join()).toContain('active=false');
    expect(run(INS(insurer({ active: false, mergedInto: 'nope' }))).join()).toContain('mergedInto nope');
    expect(run(INS(insurer({ active: false, mergedInto: 'ganada' }))).join()).toContain('자기 자신');
  });

  it('파일 이름 = code, id·code 유일, 업권 중복 금지', () => {
    expect(run(INS(insurer(), 'other'))[0]).toContain('파일 이름');
    expect(run(INS(insurer()), INS(insurer({ code: 'rama', name: '라마' }), 'rama')).join()).toContain('id 1 중복');
    const twoLines = insurer({ lines: [insurer().lines[0], insurer().lines[0]] });
    expect(run(INS(twoLines)).join()).toContain('업권 non_life 중복');
  });
});

describe('양식 배치 시드', () => {
  it('경로와 내용(업권·보험사·버전)이 같아야 한다', () => {
    expect(run(INS(insurer()), LAY(layout(), 'claim-forms/non_life/ganada/v2.json')).join()).toContain('경로');
    expect(run(LAY(layout({ insurer: null }), 'claim-forms/non_life/_generic/v1.json'))).toEqual([]);
  });

  it('템플릿·보험사·업권이 있어야 한다', () => {
    expect(run(LAY(layout())).join()).toContain('보험사 ganada가 없다');
    expect(run(INS(insurer()), LAY(layout({ templateVersion: 9 }))).join()).toContain('템플릿 non_life/v9');
    const lifeOnly = insurer({}, { line: 'life' });
    expect(run(INS(lifeOnly), LAY(layout())).join()).toContain('non_life 업권이 없다');
  });

  it('배치 항목은 템플릿의 필드·역할·옵션만, 서명 칸은 서명 대상 역할만', () => {
    const bad = (item: Record<string, unknown>) => run(INS(insurer()), LAY(layout({ fieldMap: [item] }))).join();
    expect(bad({ source: 'field.no_such', kind: 'text', page: 1, x: 0, y: 0 })).toContain('필드 no_such');
    expect(bad({ source: 'party.vet.name', kind: 'text', page: 1, x: 0, y: 0 })).toContain('역할 vet');
    expect(bad({ source: `field.${field.key}`, kind: 'check', page: 1, x: 0, y: 0, value: 'zzz' })).toContain('옵션 값 zzz');
    // 표(table)는 반복 행(rows) 필드에만
    expect(bad({ source: `field.${field.key}`, kind: 'table', page: 1, rows: [100], columns: [{ key: 'x', x: 1 }] })).toContain('반복 행 필드');
    // 년·월·일 칸 나눔(.year·.month·.day)은 날짜 필드에만(field 는 선택형)
    expect(bad({ source: `field.${field.key}.year`, kind: 'text', page: 1, x: 0, y: 0 })).toContain('날짜 필드에만');
    expect(bad({ source: `party.${signer.role}.name`, kind: 'signature', page: 1, x: 0, y: 0 })).toContain('party.<role>.signature');
    expect(bad({ source: `party.${signer.role}.rrn`, kind: 'digits', page: 1, x: 0, y: 0 })).toContain('cells');
    // 청구 사고 유형(claim.accident_type)은 check 칸, value 는 disease·injury·traffic
    expect(bad({ source: 'claim.accident_type', kind: 'text', page: 1, x: 0, y: 0 })).toContain('claim.accident_type');
    expect(bad({ source: 'claim.accident_type', kind: 'check', page: 1, x: 0, y: 0, value: 'fire' })).toContain('claim.accident_type');
    expect(bad({ source: 'claim.accident_type', kind: 'check', page: 1, x: 0, y: 0, value: 'traffic' })).toBe('');
    // skip 은 digits 에만, lines 는 폭(w)이 있는 글자 칸에만
    expect(bad({ source: `party.${signer.role}.rrn`, kind: 'text', page: 1, x: 0, y: 0, skip: 6 })).toContain('skip은 digits에만');
    expect(bad({ source: `party.${signer.role}.name`, kind: 'text', page: 1, x: 0, y: 0, lines: 2 })).toContain('lines는 w 가 있는 text에만');
    expect(bad({ source: `party.${signer.role}.name`, kind: 'text', page: 1, x: 0, y: 0, w: 50, lines: 2 })).toBe('');
    if (nonSigner) expect(bad({ source: `party.${nonSigner.role}.signature`, kind: 'signature', page: 1, x: 0, y: 0 })).toContain('서명 대상이 아니다');
  });

  it('게시 양식은 게시 템플릿에만, 같은 (템플릿, 보험사, 버전) 중복 금지', () => {
    const tplStatus = (nonLifeV1 as { status: string }).status;
    const published = run(INS(insurer()), LAY(layout({ status: 'published' })));
    if (tplStatus === 'published') expect(published).toEqual([]);
    else expect(published.join()).toContain('게시 양식은 게시 템플릿에만');
    expect(
      validateSeedFiles([tpl, INS(insurer()), LAY(layout()), LAY(layout())]).issues.map((i) => i.message).join(),
    ).toContain('중복');
  });

  it('알 수 없는 경로의 JSON은 문제로 보고한다', () => {
    expect(run({ path: 'insurer/ganada.json', data: insurer() })[0]).toContain('알 수 없는 시드 경로');
  });
});

describe('원본 양식 등록부(claim-forms/documents.json)', () => {
  const SHA = 'ab'.repeat(32);
  const DOCS = (documents: unknown[], tags: unknown[] = [{ group: 'doc', key: 'claim_form', label: '보험금 청구서' }]): SeedFile => ({
    path: 'claim-forms/documents.json',
    data: { schemaVersion: 1, tags, documents },
  });
  const doc = (over: Record<string, unknown> = {}) => ({ sha256: SHA, title: '가나다 청구서', insurer: 'ganada', bytes: 10, file: 'general/가나다.pdf', tags: ['doc:claim_form'], ...over });
  const withPdf = layout({ basePdf: { key: 'ganada/general.pdf', sha256: SHA } });

  it('배치의 원본 PDF 가 등록부에 있으면 통과, 없거나 등록부 파일이 없으면 오류', () => {
    expect(run(INS(insurer()), LAY(withPdf), DOCS([doc()]))).toEqual([]);
    expect(run(INS(insurer()), LAY(withPdf), DOCS([]))[0]).toContain(`원본 PDF ${SHA}가 claim-forms/documents.json에 없다`);
    expect(run(INS(insurer()), LAY(withPdf))[0]).toContain('documents.json에 없다');
  });

  it('해시·태그 중복, 없는 태그·보험사, 태그 형식', () => {
    const issues = run(
      INS(insurer()),
      DOCS(
        [doc(), doc({ tags: ['doc:claim_form', 'doc:claim_form', 'state:unused'], insurer: 'nope' })],
        [
          { group: 'doc', key: 'claim_form', label: 'a' },
          { group: 'doc', key: 'claim_form', label: 'b' },
        ],
      ),
    );
    expect(issues.join('\n')).toMatch(/태그 doc:claim_form 중복/);
    expect(issues.join('\n')).toMatch(/원본 양식 (ab)+ 중복/);
    expect(issues.join('\n')).toMatch(/보험사 nope가 없다/);
    expect(issues.join('\n')).toMatch(/태그 state:unused가 tags 에 없다/);
    expect(run(DOCS([doc({ tags: ['Doc-Claim'] })]))[0]).toContain('<group>:<key>');
  });
});
