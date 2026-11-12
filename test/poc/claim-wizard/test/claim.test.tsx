import { buildRenderModel } from '@bozone/shared';
import { describe, expect, it } from 'vitest';
import { CODE_OPTIONS } from '../src/data/codes';
import { DEFAULT_CUSTOMER, SAMPLE_CUSTOMERS } from '../src/data/customers';
import { SAMPLE_INSURERS } from '../src/data/insurers';
import { BUILTIN_TEMPLATES } from '../src/data/templates';
import { SimulatedFaxPort } from '../src/delivery/simulatedFax';
import { resolvePerson, signerKey, validSignature, type Signatures } from '../src/domain/parties';
import type { ClaimDocumentProps } from '../src/print/ClaimDocument';
import { buildClaimHtml, claimDocumentName } from '../src/print/printClaim';

const SIGNATURE = 'data:image/png;base64,iVBORw0KGgo=';

describe('당사자', () => {
  it('수익자는 기본이 피보험자 본인, 예금주를 다르게 적으면 그 사람', () => {
    expect(resolvePerson('beneficiary', DEFAULT_CUSTOMER, { payout_method: 'registered' }, {})).toMatchObject({
      name: '김보존',
      isInsured: true,
    });
    const other = resolvePerson(
      'beneficiary',
      DEFAULT_CUSTOMER,
      { payout_method: 'manual', payout_holder: ' 김배우자 ' },
      {},
    );
    expect(other).toMatchObject({ name: '김배우자', rrn: '', isInsured: false });
    // 등록 계좌로 받을 때는 남아 있는 예금주 값을 쓰지 않는다.
    expect(
      resolvePerson('beneficiary', DEFAULT_CUSTOMER, { payout_method: 'registered', payout_holder: '김배우자' }, {})
        .isInsured,
    ).toBe(true);
  });

  it('친권자는 화면에서 받은 이름을 쓴다', () => {
    expect(resolvePerson('guardian_father', DEFAULT_CUSTOMER, {}, {})).toMatchObject({ name: '', nameEditable: true });
    expect(resolvePerson('guardian_father', DEFAULT_CUSTOMER, {}, { guardian_father: ' 김아빠 ' }).name).toBe('김아빠');
  });

  it('서명은 서명한 사람이 그대로일 때만 유효하다', () => {
    const [first, second] = SAMPLE_CUSTOMERS;
    if (!first || !second) throw new Error('샘플 고객 부족');
    const signatures: Signatures = { insured: { dataUrl: SIGNATURE, signerKey: signerKey(first.id, first) } };
    expect(validSignature(signatures, 'insured', signerKey(first.id, first))).toBe(SIGNATURE);
    expect(validSignature(signatures, 'insured', signerKey(second.id, second))).toBeNull();
    expect(validSignature(signatures, 'beneficiary', signerKey(first.id, first))).toBeNull();
  });
});

describe('모의 팩스 채널', () => {
  it('접수번호를 순서대로 만들고 보낸 것으로 처리한다(실제 발송 없음)', async () => {
    const port = new SimulatedFaxPort(0);
    expect(port.simulated).toBe(true);
    expect(await port.handOff()).toEqual({ ref: 'SIM-0001' });
    expect(await port.handOff()).toEqual({ ref: 'SIM-0002' });
    expect(await port.getStatus()).toEqual({ status: 'delivered' });
  });
});

describe('인쇄용 청구서', () => {
  const nonLife = BUILTIN_TEMPLATES.find((e) => e.id === 'non_life/v1');
  const samsung = SAMPLE_INSURERS.find((i) => i.id === 'samsung_fire');
  if (!nonLife || !samsung) throw new Error('샘플 데이터 없음');

  const props = (over: Partial<ClaimDocumentProps> = {}): ClaimDocumentProps => {
    const dental = over.dental ?? false;
    const model = buildRenderModel(
      nonLife.template,
      {
        claim_category: dental ? 'dental' : 'disease',
        accident_date: '2026-04-10',
        accident_detail: '#16 크라운 <b>보철</b>',
        payout_method: 'registered',
      },
      { codeOptions: CODE_OPTIONS },
    );
    return {
      insurers: [samsung],
      model,
      parties: [
        {
          role: 'insured',
          label: '피보험자',
          name: '김보존',
          rrn: '900815-1234567',
          phone: '010-2345-6789',
          signature: true,
          signatureDataUrl: SIGNATURE,
        },
        {
          role: 'beneficiary',
          label: '수익자',
          name: '김보존',
          rrn: '900815-1234567',
          phone: '010-2345-6789',
          signature: true,
          signatureDataUrl: null,
        },
      ],
      registeredAccount: { bankName: 'KB국민은행', accountNumber: '123401-04-567890', holderName: '김보존' },
      attachments: [{ name: '영수증.jpg', category: '청구 구비서류', pages: 1 }],
      claimDate: '2026-11-12',
      dental,
      dentalFormsFolderUrl: 'https://example.com/forms',
      ...over,
    };
  };

  it('입력값·선택지 이름·등록 계좌·서명을 담는다', () => {
    const html = buildClaimHtml(props());
    expect(html).toContain('삼성화재 — 통합 보험금 청구서');
    expect(html).toContain('<td>질병</td>');
    expect(html).toContain('KB국민은행 123401-04-567890');
    expect(html).toContain(`<img src="${SIGNATURE}"`);
    expect(html).toContain('(수익자 서명)');
    expect(html).toContain('첨부 #1');
    expect(html).not.toContain('치과치료확인서 (공통 서식)');
  });

  it('입력값과 보험사 이름은 HTML 로 해석되지 않는다', () => {
    const evil = { ...samsung, name: '<script>alert(1)</script>', formCode: '"><img src=x onerror=alert(1)>' };
    const html = buildClaimHtml(props({ insurers: [evil] }));
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('#16 크라운 &lt;b&gt;보철&lt;/b&gt;');
  });

  it('치아보험이면 보험사마다 치과치료확인서 서식을 붙이고, 이미지가 아닌 값은 넣지 않는다', () => {
    const withForm = { ...samsung, dentalFormDataUrl: 'javascript:alert(1)' };
    const html = buildClaimHtml(props({ dental: true, insurers: [withForm] }));
    expect(html).toContain('삼성화재 — 치아보험 보험금 청구서');
    expect(html).toContain('삼성화재 — 치과치료확인서 (공통 서식)');
    expect(html).toContain('삼성화재_치과치료확인서.pdf');
    expect(html).not.toContain('javascript:');
    expect(html.match(/class="sheet"/g)).toHaveLength(2);
  });

  it('문서 이름', () => {
    expect(claimDocumentName(props())).toBe('삼성화재_보험금청구서_2026-11-12');
    expect(claimDocumentName(props({ dental: true, insurers: [samsung, samsung] }))).toBe(
      '통합_2개사_치아보험청구_및_치과치료확인서_2026-11-12',
    );
  });
});
