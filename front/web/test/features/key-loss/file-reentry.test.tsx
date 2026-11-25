// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, screen, waitFor } from '@testing-library/react';
import { keystore } from '../../../src/platform/keystore';
import { ME, T1, fakeApi, renderApp, signedIn } from '../../app-harness';

// FN-057 파일 재입력: 잃은 키의 첨부·증권은 표시된 자리에서 다시 올리면(바꾸기) 서버가 닫고 안내가 사라진다
configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });
const DEV = '44444444-4444-4444-8444-444444444444';
const USER = '33333333-3333-4333-8333-333333333333';
const CL = '77777777-7777-4777-8777-777777777777';
const C1 = '55555555-5555-4555-8555-555555555555';
const NEW = '99999991-9999-4999-8999-999999999999';
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const keys = async (owner: string) => {
  const { publicKey } = await keystore.generate();
  return {
    [`GET /v1/recipient-keys?ownerUserId=${owner}`]: () => [200, { ownerUserId: owner, generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }] as [number, unknown],
    'POST /v1/files': () => [201, { fileId: NEW, uploadPath: 'x' }] as [number, unknown],
    [`PUT /v1/files/${NEW}/content`]: () => [204, null] as [number, unknown],
  };
};
const png = () => new File([Uint8Array.from([137, 80, 78, 71, 1])], 'a.png', { type: 'image/png' });

describe('파일 재입력', () => {
  it('청구 첨부: 표시된 첨부만 다시 올리기 → 같은 자리 바꾸기 요청, 안내가 사라진다', async () => {
    signedIn(ME(T1));
    const att = (id: string, fileId: string, order: number) => ({ id, fileId, kind: 'id_card', pageOrder: order, imageMode: 'scan', pageCount: 1, uploadedBy: 'u' });
    let items = [att('a1', '11111111-1111-4111-8111-111111111111', 1), att('a2', '22222222-2222-4222-8222-222222222222', 2)];
    let open = [{ field: 'claim_attachment', createdAt: 'x', refId: 'a2' }];
    const out = () => [200, { items, totalPages: items.length }] as [number, unknown];
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, { id: CL, claimNo: 1, line: 'non_life', status: 'draft', tab: 'drafting', insuredName: '홍길동', insuredCustomerId: null, ownerUserId: 'u', targetCount: 0, updatedAt: '2026-11-19T00:00:00Z', templateId: 't', templateVersion: 1, signMode: 'in_person', source: 'manual', reclaimOfId: null, accidentType: 'disease', accidentDate: null, values: { accident_detail_mode: 'attached' }, memo: null, version: 1, targets: [] }],
      [`GET /v1/claims/${CL}/parties`]: () => [200, { roles: [], items: [], revision: 'r0', editable: true }],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/attachments`]: out,
      [`GET /v1/sensitive-reentries?entityType=claim&entityId=${CL}`]: () => [200, { items: open }],
      ...(await keys('u')),
      [`POST /v1/claims/${CL}/attachments`]: (b) => {
        const x = b as { fileId: string; replacesAttachmentId: string };
        items = items.map((i) => (i.id === x.replacesAttachmentId ? { ...att('a3', x.fileId, i.pageOrder) } : i));
        open = [];
        return out();
      },
    });
    renderApp(`/claims/${CL}`);
    expect((await screen.findByText(/다시 입력이 필요한 항목이 있습니다/)).textContent).toContain('청구 첨부 파일');
    expect(await screen.findByText('다시 올리기 필요')).toBeTruthy();
    expect(screen.queryByLabelText('1번 다시 올리기')).toBeNull();
    fireEvent.change(screen.getByLabelText('2번 다시 올리기'), { target: { files: [png()] } });
    await waitFor(() => expect(screen.queryByText('다시 올리기 필요')).toBeNull());
    await waitFor(() => expect(screen.queryByText(/다시 입력이 필요한 항목이 있습니다/)).toBeNull());
    expect(api.calls.find((c) => c.key === `POST /v1/claims/${CL}/attachments`)!.body).toEqual({ fileId: NEW, kind: 'id_card', imageMode: 'scan', pageCount: 1, replacesAttachmentId: 'a2' });
  });

  it('증권: 파일이 남아 있어도 다시 올리기를 보이고, 바꾸면 표시가 사라진다', async () => {
    signedIn(ME(T1));
    const base = { id: 'p1', customerId: C1, insurerId: null, line: null, productName: '건강보험', policyNumber: null, contractorCustomerId: C1, contractorName: null, insuredCustomerId: C1, insuredName: null, premiumKrw: null, contractDate: null, endTermCode: null, endTermText: null, paymentTermCode: null, paymentTermText: null, status: 'active', maturityDate: null, maturingSoon: false };
    let open = [{ field: 'policy_certificate', createdAt: 'x', refId: 'p1' }];
    let version = 1;
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, {
        id: C1, ownerUserId: USER, createdByUserId: USER, customerType: 'managed', name: '홍길동', phone: '01012345678', birthDate: '1990-01-01', gender: 'M',
        rrnMasked: null, jobCode: null, jobText: null, workplaceName: null, homeAddress: null, homeAddressDetail: null, officeAddress: null,
        officeAddressDetail: null, isDriver: false, memo: null, createdVia: 'manual', version: 1, updatedAt: '2026-11-19T00:00:00Z',
      }],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/policies`]: () => [200, { items: [{ ...base, certificate: { fileId: '88888888-8888-4888-8888-888888888888', mime: 'application/pdf' }, version }], monthlyPremiumKrw: 0, unknownCount: 0 }],
      [`GET /v1/sensitive-reentries?entityType=customer&entityId=${C1}`]: () => [200, { items: open }],
      ...(await keys(USER)),
      'PUT /v1/policies/p1/certificate': () => ((open = []), version++, [200, { ...base, certificate: { fileId: NEW, mime: 'image/png' }, version }]),
    });
    renderApp(`/customers/${C1}`);
    expect(await screen.findByText('증권 다시 올리기 필요')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('건강보험 증권 올리기'), { target: { files: [png()] } });
    await waitFor(() => expect(screen.queryByText('증권 다시 올리기 필요')).toBeNull());
    expect(api.calls.find((c) => c.key === 'PUT /v1/policies/p1/certificate')!.body).toEqual({ version: 1, fileId: NEW });
  });

  it('동의 증빙: 유효한 동의라도 증빙을 잃었으면 배지와 다시 받기 항목을 보이고, 새 증빙으로 기록하면 사라진다', async () => {
    signedIn(ME(T1));
    let open = [{ field: 'consent_evidence', createdAt: 'x', refId: 'r1' }];
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, {
        id: C1, ownerUserId: USER, createdByUserId: USER, customerType: 'managed', name: '홍길동', phone: '01012345678', birthDate: '1990-01-01', gender: 'M',
        rrnMasked: null, jobCode: null, jobText: null, workplaceName: null, homeAddress: null, homeAddressDetail: null, officeAddress: null,
        officeAddressDetail: null, isDriver: false, memo: null, createdVia: 'manual', version: 1, updatedAt: '2026-11-19T00:00:00Z',
      }],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/consents`]: () => [200, { ready: true, statuses: [{ consentType: 'collect_use', state: 'valid', outdated: false, recordId: open.length ? 'r1' : 'r2', documentVersion: 'v1', issues: [] }] }],
      'GET /v1/consent-documents': () => [200, { items: [{ id: 'd1', consentType: 'collect_use', version: 'v1', effectiveAt: 'x', requiresReconsent: false }] }],
      [`GET /v1/sensitive-reentries?entityType=customer&entityId=${C1}`]: () => [200, { items: open }],
      ...(await keys(USER)),
      [`POST /v1/customers/${C1}/consents`]: () => ((open = []), [201, { id: 'r2' }]),
    });
    renderApp(`/customers/${C1}`);
    expect(await screen.findByText('증빙 다시 받기 필요')).toBeTruthy();
    expect((await screen.findByText(/다시 입력이 필요한 항목이 있습니다/)).textContent).toContain('동의서 증빙 파일');
    fireEvent.click(await screen.findByText(/개인\(신용\)정보 수집·이용 \(v1\)/));
    fireEvent.change(screen.getByLabelText(/서명된 동의서/), { target: { files: [png()] } });
    await waitFor(() => expect(screen.queryByText('증빙 다시 받기 필요')).toBeNull());
    expect(api.calls.find((c) => c.key === `POST /v1/customers/${C1}/consents`)!.body).toMatchObject({ consentDocumentId: 'd1', evidenceFileId: NEW });
  });
});
