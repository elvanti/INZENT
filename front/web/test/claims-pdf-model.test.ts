// D-053 T2-4(FN-040): 청구서 자체 서식 배치(UI 비의존). 템플릿 값 → 표 행(선택지 이름, 민감 값 포함) → A4 칸·오버레이,
// 실제 front/pdf 조립으로 칸 넘침 없음·쪽 수를 확인한다(글꼴은 front/pdf 테스트 글꼴).
import { readFileSync } from 'node:fs';
import { assembleBundle, blankForm } from '@bozone/pdf';
import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../src/features/claims';
import { claimFormRows, layoutClaimForm } from '../src/features/claims/pdf/model';

const FONT = new Uint8Array(readFileSync(new URL('../../pdf/test/fixtures/NotoSansKR-fixture.ttf', import.meta.url)));
const PNG1 = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
);
const pet = TEMPLATES.find((t) => t.id === 'pet/v2')!.template;
const CLAIM = { insuredName: '홍길동', line: 'pet' as const, accidentType: 'disease' as const, accidentDate: '2026-11-01' };
const VALUES = {
  claim_type: 'new',
  pet_name: '초코',
  pet_accident_type: 'disease',
  claim_collateral: ['medical_expense'],
  diagnosis: '슬개골탈구삼기',
  treatment_detail: '좌측무릎수술진행',
};
const LONG = Array.from({ length: 125 }, () => '가나다라 마바사').join(' ').slice(0, 1000);

describe('청구서 표 행(claimFormRows)', () => {
  it('고정 항목 + 값이 있는 템플릿 항목(선택지는 이름, 민감 값 포함) + 첨부 쪽 수', () => {
    const rows = claimFormRows(CLAIM, pet, VALUES, 3);
    const m = new Map(rows.map((r) => [r.label, r.value]));
    expect(rows[0]).toEqual({ label: '피보험자', value: '홍길동' });
    expect(m.get('사고일')).toBe('2026-11-01');
    expect(m.get('이름')).toBe('초코');
    expect(m.get('진단명')).toBe('슬개골탈구삼기');
    expect(rows.find((r) => r.value === 'new' || r.value === 'medical_expense')).toBeUndefined(); // 코드값이 아니라 이름
    expect(rows.some((r) => r.value === '신규')).toBe(true);
    expect(rows.at(-1)).toEqual({ label: '첨부', value: '3쪽(이 문서 뒤에 이어짐)' });
    expect(claimFormRows({ ...CLAIM, accidentType: null, accidentDate: null }, pet, {}, 0).at(-1)!.value).toBe('없음');
  });
});

describe('자체 서식 배치(layoutClaimForm)', () => {
  const input = (rows: { label: string; value: string }[]) => ({
    title: '보험금 청구서',
    subtitle: '수신: 가나손해보험 · 청구 7번',
    rows,
    signatures: [{ label: '피보험자 · 홍길동', png: PNG1 }],
    footer: '청구 7번 · 가나손해보험',
  });

  it('긴 값은 쪽을 넘기며 쌓고, 칸·필드는 모두 쪽 안, 쪽마다 쪽 번호', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ label: `사고 경위 ${i + 1}`, value: LONG }));
    const l = layoutClaimForm(input(rows));
    expect(l.pages).toBeGreaterThan(3);
    expect(l.fields).toHaveLength(l.labels.length);
    for (const b of l.boxes) {
      expect(b.page).toBeLessThan(l.pages);
      expect(b.y).toBeGreaterThanOrEqual(40);
      expect(b.y + b.height).toBeLessThanOrEqual(841.89 - 40);
    }
    const footers = l.fields.filter((f) => f.kind === 'text' && /쪽$/.test(f.text));
    expect(footers.map((f) => (f.kind === 'text' ? f.text : ''))).toEqual(
      Array.from({ length: l.pages }, (_, p) => `청구 7번 · 가나손해보험 · ${p + 1}/${l.pages}쪽`),
    );
    const img = l.fields.find((f) => f.kind === 'image')!;
    expect(img.kind === 'image' && Math.round(img.width) === Math.round(img.height)).toBe(true); // 1×1 PNG 비율 유지
  });

  it('front/pdf로 실제 조립: 칸 넘침 없음, 쪽 수 = 청구서 쪽 + 첨부', async () => {
    const rows = [...claimFormRows(CLAIM, pet, { ...VALUES, treatment_detail: LONG }, 1)];
    const l = layoutClaimForm(input(rows));
    const r = await assembleBundle({
      form: { template: await blankForm(l.pages, l.boxes), font: FONT, fields: l.fields },
      attachments: [PNG1],
    });
    expect(r.overflow.map((i) => l.labels[i])).toEqual([]);
    expect(r.pageCount).toBe(l.pages + 1);
  }, 60_000);
});
