import { describe, expect, it } from 'vitest';
import {
  ageOn,
  buildCustomerOverview,
  buildImportReport,
  diffCustomerFields,
  importTemplateHeaders,
  IMPORT_MAX_ROWS,
  mapImportHeaders,
  pickCustomerFields,
  planCustomerUpdate,
  splitRrnPrefix,
  type Customer,
  type CustomerRelation,
  type CustomerViewer,
} from '../src/index.js';

const T1 = 'tenant-1';

function customer(over: Partial<Customer> & Pick<Customer, 'id' | 'name'>): Customer {
  return {
    tenantId: T1,
    ownerUserId: 'planner-a',
    createdByUserId: 'planner-a',
    customerType: 'managed',
    phone: null,
    birthDate: null,
    gender: null,
    rrnFront6: null,
    rrnBack1: null,
    rrnEnc: null,
    jobCode: null,
    jobText: null,
    workplaceName: null,
    homeAddress: null,
    homeAddressDetail: null,
    officeAddress: null,
    officeAddressDetail: null,
    isDriver: null,
    drivingType: null,
    medicalNoteEnc: null,
    memo: null,
    createdVia: 'manual',
    version: 3,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    deletedAt: null,
    ...over,
  };
}

const owner: CustomerViewer = { tenantId: T1, userId: 'planner-a', role: 'planner' };
const admin: CustomerViewer = { tenantId: T1, userId: 'boss', role: 'admin' };
const other: CustomerViewer = { tenantId: T1, userId: 'planner-b', role: 'planner' };

describe('고객 상세(overview)', () => {
  const hong = customer({
    id: 'c1',
    name: '홍길동',
    phone: '01012345678',
    birthDate: '1990-05-20',
    gender: 'M',
    rrnFront6: '900520',
    rrnBack1: '1',
    rrnEnc: { blob: 1 },
    homeAddress: '서울시 중구',
    homeAddressDetail: '101호',
  });
  const wife = customer({ id: 'c2', name: '김영희' });
  const stranger = customer({ id: 'c3', name: '남의고객', ownerUserId: 'planner-b' });
  const gone = customer({ id: 'c4', name: '삭제됨', deletedAt: '2026-11-02T00:00:00Z' });
  const byId = new Map([hong, wife, stranger, gone].map((c) => [c.id, c]));
  const relations: CustomerRelation[] = [
    { customerId: 'c1', relatedCustomerId: 'c2', relationCode: '배우자' },
    { customerId: 'c1', relatedCustomerId: 'c3', relationCode: '형제자매' },
    { customerId: 'c1', relatedCustomerId: 'c4', relationCode: '자녀' },
    { customerId: 'c2', relatedCustomerId: 'c1', relationCode: '배우자' },
  ];

  it('등록자 본인: 전체 번호, 마스킹 주민번호, 권한, 가족', () => {
    const o = buildCustomerOverview(hong, owner, { today: '2026-11-17', relations, customersById: byId })!;
    expect(o.phoneDisplay).toBe('010-1234-5678');
    expect(o.rrnDisplay).toBe('900520-1******');
    expect(o.hasEncryptedRrn).toBe(true);
    expect(o.age).toBe(36);
    expect(o.homeAddress).toBe('서울시 중구 101호');
    expect(o.permissions).toEqual({ canEdit: true, canDecrypt: true });
    expect(o.family).toEqual([
      { customerId: 'c2', name: '김영희', relationCode: '배우자', visible: true },
      { customerId: 'c3', name: '비공개', relationCode: '형제자매', visible: false },
    ]);
  });

  it('다른 엔진 칸은 기본 not_connected, 넘기면 그대로', () => {
    const o = buildCustomerOverview(hong, owner, {
      today: '2026-11-17',
      policies: { state: 'loaded', items: [{ policyId: 'p1' }] },
    })!;
    expect(o.policies).toEqual({ state: 'loaded', items: [{ policyId: 'p1' }] });
    expect(o.medical).toEqual({ state: 'not_connected' });
    expect(o.claims).toEqual({ state: 'not_connected' });
  });

  it('admin: 번호 가림, 병력은 넘겨도 locked', () => {
    const o = buildCustomerOverview(hong, admin, {
      today: '2026-11-17',
      medical: { state: 'loaded', items: ['고혈압'] },
    })!;
    expect(o.phoneDisplay).toBe('010-****-5678');
    expect(o.permissions).toEqual({ canEdit: false, canDecrypt: false });
    expect(o.medical.state).toBe('locked');
  });

  it('볼 권한이 없거나 삭제된 고객은 null', () => {
    expect(buildCustomerOverview(hong, other, { today: '2026-11-17' })).toBeNull();
    expect(buildCustomerOverview(gone, owner, { today: '2026-11-17' })).toBeNull();
  });

  it('만 나이: 생일 전날·당일', () => {
    expect(ageOn('1990-05-20', '2026-05-19')).toBe(35);
    expect(ageOn('1990-05-20', '2026-05-20')).toBe(36);
    expect(ageOn(null, '2026-05-20')).toBeNull();
  });
});

describe('엑셀 일괄 등록(import)', () => {
  it('머리글: 별칭·공백·괄호, 모르는 열, 중복 열, 주민번호 전체 열', () => {
    const m = mapImportHeaders(['고객명', ' 휴대폰 ', '주민등록번호', '취미', '성명', '운전 여부(Y/N)']);
    expect([...m.columns.entries()]).toEqual([
      [0, 'name'],
      [1, 'phone'],
      [2, 'rrnFull'],
    ]);
    expect(m.unknownHeaders).toEqual(['취미', '운전 여부(Y/N)']);
    expect(m.duplicateHeaders).toEqual(['성명']);
    expect(m.rrnFullColumn).toBe(2);
    expect(m.hasName).toBe(true);
  });

  it('이름 열이 없으면 전체 거부', () => {
    const r = buildImportReport([['연락처'], ['01012345678']], []);
    expect(r.fatal).toContain('이름');
    expect(r.rows).toEqual([]);
  });

  it('행 수 상한', () => {
    const table = [['이름'], ...Array.from({ length: IMPORT_MAX_ROWS + 1 }, () => ['가'])];
    expect(buildImportReport(table, []).fatal).toContain(String(IMPORT_MAX_ROWS));
  });

  it('주민번호 13자리는 앞6+뒤1 만 남는다', () => {
    expect(splitRrnPrefix('900520-1234567')).toEqual({ rrnFront6: '900520', rrnBack1: '1' });
    expect(splitRrnPrefix('900520-12')).toBeNull();
  });

  it('행별 검증·값 변환·빈 행·파일 안/기존 중복', () => {
    const existing = [
      customer({ id: 'e1', name: '홍길동', birthDate: '1990-05-20', gender: 'M', phone: '01012345678' }),
    ];
    const r = buildImportReport(
      [
        ['이름', '연락처', '주민등록번호', '성별', '구분', '운전'],
        ['홍길동', '010-1234-5678', '900520-1987654', '남', '관리', '예'],
        ['', '', '', '', '', ''],
        ['김영희', '010-9999-0000', '', '여자', '가망', 'N'],
        ['', '010-1111-2222', '', '', '', ''],
        ['이몽룡', '010-3333-4444', '9005201234567', '여', '', ''],
        ['성춘향', '', '', '중성', '고객', '모름'],
        ['김영희', '01099990000', '', 'F', '', ''],
      ],
      existing,
    );
    expect(r.fatal).toBeNull();
    expect(r.summary).toEqual({ total: 6, ok: 3, failed: 3, duplicates: 1, skippedBlank: 1 });

    const [hong, kim, noName, lee, sung, kim2] = r.rows;
    expect(hong!.rowNumber).toBe(2);
    expect(hong!.value).toMatchObject({
      name: '홍길동',
      phone: '01012345678',
      rrnFront6: '900520',
      rrnBack1: '1',
      birthDate: '1990-05-20',
      gender: 'M',
      isDriver: true,
      customerType: 'managed',
    });
    expect(hong!.duplicateOfIds).toEqual(['e1']);
    expect(JSON.stringify(hong!.value)).not.toContain('987654');

    expect(kim!.value).toMatchObject({ gender: 'F', customerType: 'prospect', isDriver: false });
    expect(noName!.errors.map((e) => e.field)).toEqual(['name']);
    expect(lee!.errors).toEqual([{ field: 'gender', message: '성별이 주민등록번호와 다릅니다.' }]);
    expect(sung!.errors.map((e) => e.field)).toEqual(['gender', 'customerType', 'isDriver']);
    // 김영희는 생년월일이 없어 중복 판정 대상이 아니다(네 값이 모두 있어야 한다).
    expect(kim2!.duplicateOfRows).toEqual([]);
  });

  it('파일 안 중복은 앞 행 번호를 가리킨다', () => {
    const row = ['홍길동', '01012345678', '900520-1234567'];
    const r = buildImportReport([['이름', '연락처', '주민번호'], row, row], []);
    expect(r.rows[1]!.duplicateOfRows).toEqual([2]);
    expect(r.summary.duplicates).toBe(1);
  });

  it('양식 머리글은 대표 이름만, 앞6·뒤1 열은 빼고', () => {
    const h = importTemplateHeaders();
    expect(h[0]).toBe('이름');
    expect(h).toContain('주민등록번호');
    expect(h).not.toContain('주민번호앞자리');
    expect(mapImportHeaders(h).unknownHeaders).toEqual([]);
  });
});

describe('고객 수정(update)', () => {
  const current = customer({
    id: 'c1',
    name: '홍길동',
    phone: '01012345678',
    birthDate: '1990-05-20',
    gender: 'M',
    rrnFront6: '900520',
    rrnBack1: '1',
    rrnEnc: { blob: 1 },
    isDriver: true,
  });
  const base = { ...pickCustomerFields(current) };

  it('바뀐 칸 없음', () => {
    const p = planCustomerUpdate(current, { ...base, phone: '010-1234-5678' });
    expect(p).toMatchObject({ ok: true, changes: [], patch: {}, expectedVersion: 3, rrnChanged: false });
  });

  it('바뀐 칸만 patch, 화면 글자', () => {
    const p = planCustomerUpdate(current, { ...base, phone: '01099998888', isDriver: false, memo: '  ' });
    if (!p.ok) throw new Error('should be ok');
    // 운전 '안 함'은 운전 구분 '비운전'으로도 남는다(0032)
    expect(p.patch).toEqual({ phone: '01099998888', isDriver: false, drivingType: 'none' });
    expect(p.changes.map((c) => [c.label, c.beforeText, c.afterText])).toEqual([
      ['연락처', '010-1234-5678', '010-9999-8888'],
      ['운전 여부', '예', '아니오'],
      ['운전 구분', '(없음)', '비운전'],
    ]);
    expect(p.rrnChanged).toBe(false);
  });

  it('주민번호가 바뀌면 rrnChanged', () => {
    const p = planCustomerUpdate(current, {
      ...base,
      rrnFront6: '910101',
      rrnBack1: '2',
      birthDate: null,
      gender: null,
    });
    if (!p.ok) throw new Error('should be ok');
    expect(p.rrnChanged).toBe(true);
    expect(p.patch).toMatchObject({ rrnFront6: '910101', rrnBack1: '2', birthDate: '1991-01-01', gender: 'F' });
  });

  it('검증 실패는 그대로 돌려준다', () => {
    const p = planCustomerUpdate(current, { ...base, name: ' ' });
    expect(p.ok).toBe(false);
  });

  it('diff 빈 값 표시', () => {
    const d = diffCustomerFields(base, { ...base, memo: '메모' });
    expect(d).toEqual([
      { field: 'memo', label: '메모', before: null, after: '메모', beforeText: '(없음)', afterText: '메모' },
    ]);
  });
});
