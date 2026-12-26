// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { cleanup, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { ToastProvider } from '@yuzu/ui';
import { StepUpProvider } from '../../../src/features/security';
import { useCustomerSubmission } from '../../../src/features/unclaimed';
import { baseApi } from '../../../src/platform/api/baseApi';
import { store } from '../../../src/state/store';
import { findUnclaimed, tidyPolicies } from '@yuzu/shared';
import { ENC_FIELD_TYPE_IDS } from '@yuzu/shared';
import { encryptBytesForRecipients, envelopeBytes, keystore } from '../../../src/platform/keystore';
import type { UnclaimedSubmission } from '../../../src/features/unclaimed/model/customerFlow';
import { clearSummaries } from '../../../src/features/unclaimed/model/summaryCache';
import { templatesRoute } from '../../claim-templates';
import { ME, T1, fakeApi, renderApp, signedIn } from '../../app-harness';

// 설계사 화면(/customers/:id/unclaimed): 최신 제출본을 이 기기에서 풀어 두 목록 → [해당 없음]·[청구] 결정을 암호화 묶음으로 저장
const C1 = '55555555-5555-4555-8555-555555555555';
const DEV = '44444444-4444-4444-8444-444444444444';
const C2 = '88888888-8888-4888-8888-888888888888';
const INPUT = '66666666-6666-4666-8666-666666666666';
const USER = ME(T1).user.id;
const me = () => ({ ...ME(T1), security: { ...ME(T1).security, sessionDeviceId: DEV } });

const SUB: UnclaimedSubmission = {
  version: 1,
  fetchedAt: '2026-12-08T01:00:00.000Z',
  medical: {
    visits: [
      {
        id: 'hira:1',
        date: '2025-03-10',
        provider: '가나병원',
        providerGrade: 'hospital',
        careType: 'inpatient',
        days: 5,
        kcd: 'K80.2',
        diseaseName: '담석',
        medicine: '',
        totalCost: 3000000,
        coveredSelfPay: 600000,
        nonCoveredSelfPay: null,
        source: 'hira',
      },
    ],
    procedures: [{ date: '2025-03-10', provider: '가나병원', name: '복강경 담낭절제술', level: 'surgery' }],
    dataRange: { from: '2023-12-08', to: '2026-12-08' },
  },
  insurance: {
    policies: [
      {
        policyId: 'credit4u:가나손해보험|12|2020-03-01',
        insurerName: '가나손해보험',
        productName: '테스트건강',
        startDate: '2020-03-01',
        endDate: null,
        silsonGeneration: null,
        riders: [
          { riderId: 'r1', standardCode: 'SIL_03', riderName: '질병입원의료비', amount: 50000000 },
          { riderId: 'r2', standardCode: 'SRG_01', riderName: '질병수술비', amount: 1000000 },
        ],
      },
      {
        policyId: 'credit4u:다라생명|34|2019-01-01',
        insurerName: '다라생명',
        productName: '다라종합',
        startDate: '2019-01-01',
        endDate: null,
        silsonGeneration: null,
        riders: [
          { riderId: 'd1', standardCode: 'SRG_04', riderName: '질병수술비', amount: 300000 },
          // 같은 보장이 분류만 달리 두 줄, 수술비 아닌 CI 가 수술로 분류된 줄 → 판정 전에 뺀다(tidyPolicies)
          { riderId: 'd2', standardCode: 'SRG_09', riderName: '질병수술비', amount: 300000 },
          { riderId: 'd3', standardCode: 'SRG_04', riderName: 'CI보장특약', amount: 10000000 },
          // 복강경 담낭절제술 = 표준 분류표 36항 3종 → 3종 특약만 금액, 2종 특약은 제외
          { riderId: 'd4', standardCode: 'SRG_07', riderName: '1-5종수술특약(3종)', amount: 2000000 },
          { riderId: 'd5', standardCode: 'SRG_06', riderName: '1-5종수술특약(2종)', amount: 1000000 },
        ],
      },
      {
        // 해지된 계약: 해지일을 몰라 따로 모아 확인을 묻는다
        policyId: 'credit4u:마바생명|56|2018-01-01',
        insurerName: '마바생명',
        productName: '마바건강',
        startDate: '2018-01-01',
        endDate: null,
        status: '해지',
        silsonGeneration: null,
        riders: [{ riderId: 'm1', standardCode: 'SRG_04', riderName: '질병수술비', amount: 500000 }],
      },
    ],
    payments: [],
    skipped: { notInsured: 1, unmatchedRiders: 0 },
  },
};

/** 제출본 키를 받은 횟수(탭을 바꿔도 한 번만 여는지) */
let inputKeyGets = 0;
beforeEach(() => {
  // 판정은 오늘 날짜로 시효를 센다. 기대값(2026-12-08)과 맞게 Date 만 고정한다(비동기 대기 타이머는 실제)
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T03:00:00Z') });
  signedIn(me());
  inputKeyGets = 0;
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function setup(
  opts: {
    conflictFirst?: boolean;
    brokenDecisions?: boolean;
    mfaFirst?: boolean;
    noSubmission?: boolean;
    /** 결정 파일이 있고, 그 키만 최근 2단계 인증을 요구한다(제출본은 이미 열림) */
    mfaDecisions?: boolean;
    sub?: UnclaimedSubmission;
    /** 화면마다 더 필요한 길(고객 목록 등) */
    extra?: Record<string, () => [number, unknown]>;
  } = {},
) {
  const { keyPair, publicKey } = await keystore.generate();
  await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
  const recipients = [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }];
  // 고객 브라우저가 한 것처럼 제출본을 설계사 기기 키로 암호화
  const enc = await encryptBytesForRecipients({ tenantId: T1, generation: 1, recipients }, [
    { fieldTypeId: ENC_FIELD_TYPE_IDS.file, bytes: new TextEncoder().encode(JSON.stringify(opts.sub ?? SUB)) },
  ]);
  const files: Record<string, { cipher: Uint8Array; key: object }> = {
    [INPUT]: {
      cipher: envelopeBytes(enc.envelopes[0]!),
      key: { dataKeyId: enc.dataKey.id, ...enc.dataKey.wraps[0]! },
    },
  };
  const DEC = '88888888-8888-4888-8888-888888888888';
  if (opts.mfaDecisions) {
    const d = await encryptBytesForRecipients({ tenantId: T1, generation: 1, recipients }, [
      { fieldTypeId: ENC_FIELD_TYPE_IDS.file, bytes: new TextEncoder().encode(JSON.stringify({ version: 1, decisions: {} })) },
    ]);
    files[DEC] = { cipher: envelopeBytes(d.envelopes[0]!), key: { dataKeyId: d.dataKey.id, ...d.dataKey.wraps[0]! } };
  }
  let decMfa = opts.mfaDecisions ?? false;
  let n = 0;
  let pending: object = {};
  let version = opts.mfaDecisions ? 1 : 0;
  let conflict = opts.conflictFirst ?? false;
  let mfaStale = opts.mfaFirst ?? false;
  const api = fakeApi({
    ...templatesRoute,
    ...opts.extra,
    [`GET /v1/customers/${C1}`]: () => [200, { id: C1, name: '홍길동' }],
    // 계좌 구역은 조직이 계좌 저장을 켰을 때만 보인다
    'GET /v1/me/features': () => [200, { features: { customer_account_storage: true } }],
    [`GET /v1/customers/${C1}/accounts`]: () => [200, { items: [] }],
    // 진료 메모는 열자마자 이 기기에서 푼다(2026-12-09)
    [`GET /v1/customers/${C1}/sensitive`]: () => [200, { rrnEnc: null, medicalNoteEnc: null, wraps: [] }],
    [`GET /v1/customers/${C1}/unclaimed-links`]: () => [
      200,
      {
        items: opts.noSubmission ? [] : [
          {
            id: 'l1',
            status: 'submitted',
            expiresAt: '2026-12-11T01:00:00.000Z',
            openedAt: '2026-12-08T00:30:00.000Z',
            submittedAt: '2026-12-08T01:00:00.000Z',
            inputFileId: INPUT,
          },
        ],
      },
    ],
    // 다른 고객(C2)의 링크 목록은 끝나지 않는다 — 고객을 바꾼 사이를 붙잡아 본다
    [`GET /v1/customers/${C2}/unclaimed-links`]: () => new Promise<[number, unknown]>(() => {}),
    [`GET /v1/customers/${C1}/unclaimed-decisions`]: () => [
      200,
      { fileId: opts.brokenDecisions ? '99999999-9999-4999-8999-999999999999' : opts.mfaDecisions ? DEC : null, version },
    ],
    [`GET /v1/recipient-keys?ownerUserId=${USER}`]: () => [200, { ownerUserId: USER, generation: 1, keys: recipients }],
    'POST /v1/files': (b) => {
      const id = `7777777${++n}-7777-4777-8777-777777777777`;
      const k = (b as { dataKey: { id: string; wraps: object[] } }).dataKey;
      pending = { id, key: { dataKeyId: k.id, ...k.wraps[0] } };
      return [201, { fileId: id, uploadPath: 'x' }];
    },
    'POST /v1/auth/totp/verify': () => ((mfaStale = false), (decMfa = false), [200, { accessToken: 'f1', expiresIn: 900 }]),
    'GET /v1/me': () => [200, { ...me(), security: { ...me().security, totpEnabled: true, mfaAt: Math.floor(Date.now() / 1000) } }],
    [`PUT /v1/customers/${C1}/unclaimed-decisions`]: (b) => {
      const body = b as { version: number };
      if (conflict) {
        conflict = false;
        version = 3; // 다른 탭이 먼저 바꿈
        return [409, { error: { code: 'version_conflict', message: '다른 곳에서 먼저 바뀌었습니다.' } }];
      }
      if (body.version !== version) return [409, { error: { code: 'version_conflict', message: 'x' } }];
      version += 1;
      return [200, { version }];
    },
  });
  // 파일 본문·키(생성 경로는 위 표에 없는 동적 id 라 fetch 를 한 겹 더 감싼다)
  const inner = globalThis.fetch;
  vi.stubGlobal('fetch', async (i: Request | string, o?: RequestInit) => {
    const url = String(i instanceof Request ? i.url : i);
    const method = i instanceof Request ? i.method : (o?.method ?? 'GET');
    const m = /\/v1\/files\/([0-9a-f-]+)\/(content|key)$/.exec(url);
    if (m && method === 'PUT') {
      const p = pending as { id: string; key: object };
      files[m[1]!] = { cipher: new Uint8Array(await (i as Request).clone().arrayBuffer()), key: p.key };
      return new Response(null, { status: 204 });
    }
    if (m && method === 'GET') {
      if (m[1] === INPUT && m[2] === 'key') inputKeyGets += 1;
      if (m[2] === 'key' && (mfaStale || (decMfa && m[1] === DEC)))
        return new Response(JSON.stringify({ error: { code: 'mfa_required', message: '2단계 인증을 다시 확인해 주세요.' } }), {
          status: 403,
        });
      const f = files[m[1]!];
      if (!f) return new Response(JSON.stringify({ error: { code: 'not_found', message: '없음' } }), { status: 404 });
      return m[2] === 'content'
        ? new Response(f.cipher.slice().buffer)
        : new Response(JSON.stringify(f.key), { status: 200 });
    }
    return inner(i as Request, o);
  });
  return api;
}

describe('/customers/:id/unclaimed', () => {
  it('키를 열 때 최근 2단계 인증을 요구하면(mfa_required) 본인 확인 창을 띄우고 다시 연다', async () => {
    signedIn({ ...me(), security: { ...me().security, totpEnabled: true, mfaAt: Math.floor(Date.now() / 1000) - 600 } });
    await setup({ mfaFirst: true });
    renderApp(`/customers/${C1}/unclaimed`);
    await screen.findByRole('dialog', { name: '본인 확인' });
    fireEvent.change(screen.getByLabelText('인증 코드'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect(await screen.findByRole('heading', { name: /^실손 · 청구 가능/ })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('고객이 아직 조회 결과를 보내지 않았으면 안내만 보인다', async () => {
    await setup({ noSubmission: true });
    renderApp(`/customers/${C1}/unclaimed`);
    expect(await screen.findByText('고객이 조회 결과를 보내면 여기에 두 목록이 나옵니다.')).toBeTruthy();
  });

  it('제출본을 풀어 두 목록 제목·버튼을 보이고, 피보험자 아닌 계약 수를 접어 둔다', async () => {
    const expected = findUnclaimed({
      today: '2026-12-08',
      visits: SUB.medical.visits,
      procedures: SUB.medical.procedures,
      policies: tidyPolicies(SUB.insurance.policies),
      payments: [],
      priorClaims: [],
      dismissedKeys: [],
    });
    expect(expected.candidates.some((c) => c.tier === 'claimable')).toBe(true); // 고정값이 실손 후보를 만든다
    await setup();
    renderApp(`/customers/${C1}/unclaimed`);
    expect(await screen.findByRole('heading', { name: /^실손 · 청구 가능/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /^정액 · 확인 필요/ })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: '청구' }).length).toBe(expected.candidates.length);
    expect(screen.getAllByRole('button', { name: '해당 없음' }).length).toBe(expected.candidates.length);
    expect(screen.getByText('본인이 피보험자가 아닌 계약 1개')).toBeTruthy();
  });

  it('실손 담보별 기간이 없는 예전 제출본이면 다시 조회를 안내한다(지금 제출본은 안내 없음)', async () => {
    const [first, ...rest] = SUB.insurance.policies;
    const legacy: UnclaimedSubmission = {
      ...SUB,
      insurance: {
        ...SUB.insurance,
        policies: [
          {
            ...first!,
            riders: [...first!.riders, { riderId: 'r3', standardCode: 'SIL_01', riderName: '상해입원의료비', amount: 50000000 }],
          },
          ...rest,
        ],
      },
    };
    await setup({ sub: legacy });
    renderApp(`/customers/${C1}/unclaimed`);
    expect(await screen.findByText(/예전 조회 결과라 실손 담보별 보장 기간 없이/)).toBeTruthy();
  });

  it('예전 제출본의 실손 담보가 이름·금액이 같아 정리에서 하나로 합쳐져도 다시 조회를 안내한다', async () => {
    const [first, ...rest] = SUB.insurance.policies;
    const legacy: UnclaimedSubmission = {
      ...SUB,
      insurance: {
        ...SUB.insurance,
        policies: [{ ...first!, riders: [...first!.riders, { ...first!.riders[0]!, riderId: 'r3' }] }, ...rest],
      },
    };
    await setup({ sub: legacy });
    renderApp(`/customers/${C1}/unclaimed`);
    expect(await screen.findByText(/예전 조회 결과라 실손 담보별 보장 기간 없이/)).toBeTruthy();
  });

  it('지금 제출본(실손 담보 하나)에는 예전 조회 안내가 없다', async () => {
    await setup();
    renderApp(`/customers/${C1}/unclaimed`);
    expect(await screen.findByRole('heading', { name: /^실손 · 청구 가능/ })).toBeTruthy();
    expect(screen.queryByText(/예전 조회 결과라/)).toBeNull();
  });

  it('같은 진료의 정액 특약은 진료 하나로 묶고, 특약마다 보험사·금액·버튼을 둔다(겹친 줄·수술 아닌 CI 는 빠진다)', async () => {
    await setup();
    renderApp(`/customers/${C1}/unclaimed`);
    const list = (await screen.findByRole('heading', { name: /^정액 · 확인 필요/ })).parentElement!;
    // 진료 카드(li)마다 특약은 접힌 영역(details) 안에 있다
    const groups = within(list)
      .getAllByRole('group')
      .filter((g) => g.tagName === 'LI');
    expect(groups).toHaveLength(1);
    expect(groups[0]!.getAttribute('aria-label')).toBe('2025-03-10 가나병원');
    const fold = groups[0]!.querySelector('details')!;
    expect(fold.hasAttribute('open')).toBe(false);
    expect(within(fold.querySelector('summary')!).getByText(/특약 3개 · 예상 합계/)).toBeTruthy();
    const rows = within(groups[0]!).getAllByRole('listitem').filter((li) => within(li).queryByRole('button', { name: '청구' }));
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(['다라생명 1-5종수술특약(3종)', '가나손해보험 질병수술비', '다라생명 질병수술비']);
    expect(within(list).queryByText(/CI보장특약/)).toBeNull();
    expect(within(rows[0]!).getByText(/^3종 수술비 · 예상 2,000,000원/)).toBeTruthy();
    expect(within(list).queryByText(/1-5종수술특약(2종)/)).toBeNull();
  });

  it('해지·실효 계약은 접어 두고 해지일을 묻는다: 사고 전 해지일이면 빠지고, 사고 뒤면 정액 목록으로 옮긴다', async () => {
    const api = await setup();
    renderApp(`/customers/${C1}/unclaimed`);
    const lapsed = await screen.findByRole('group', { name: '해지·실효 계약' });
    expect(lapsed.hasAttribute('open')).toBe(false);
    expect(within(lapsed).getByText(/해지·실효 계약·소멸 특약 1개 · 해지일 확인 필요 진료 1건/)).toBeTruthy();
    expect(within(lapsed).getByRole('listitem', { name: '마바생명 질병수술비' })).toBeTruthy();
    const active = screen.getByRole('heading', { name: /^정액 · 확인 필요/ }).parentElement!;
    expect(within(active).queryByText(/마바생명/)).toBeNull();

    // 사고(2025-03-10) 뒤에 해지 → 살아 있던 때 사고라 정액 목록으로
    const input = within(lapsed).getByLabelText('마바생명 마바건강 해지·실효일');
    fireEvent.change(input, { target: { value: '20251231' } });
    await waitFor(() => expect(within(active).getByText(/마바생명/)).toBeTruthy());
    expect(within(lapsed).queryByRole('listitem', { name: '마바생명 질병수술비' })).toBeNull();
    expect(api.calls.filter((c) => c.key === `PUT /v1/customers/${C1}/unclaimed-decisions`)).toHaveLength(1);

    // 사고 전에 해지 → 계약 기간 밖이라 어디에도 후보로 남지 않는다
    fireEvent.change(within(lapsed).getByLabelText('마바생명 마바건강 해지·실효일'), { target: { value: '20250101' } });
    await waitFor(() => expect(within(active).queryByText(/마바생명/)).toBeNull());
    expect(within(lapsed).queryByRole('listitem', { name: '마바생명 질병수술비' })).toBeNull();
    // 해지일을 넣은 계약은 고칠 수 있게 계속 보인다
    expect((within(lapsed).getByLabelText('마바생명 마바건강 해지·실효일') as HTMLInputElement).value).toBe('2025-01-01');
  });

  it('[해당 없음]: 카드가 목록에서 빠지고 PUT 한 번, 되돌리기로 다시 나온다', async () => {
    const api = await setup();
    renderApp(`/customers/${C1}/unclaimed`);
    const list = (await screen.findByRole('heading', { name: /^실손 · 청구 가능/ })).parentElement!;
    const before = within(list).getAllByRole('button', { name: '해당 없음' }).length;
    fireEvent.click(within(list).getAllByRole('button', { name: '해당 없음' })[0]!);
    await waitFor(() => expect(within(list).queryAllByRole('button', { name: '해당 없음' }).length).toBe(before - 1));
    const puts = api.calls.filter((c) => c.key === `PUT /v1/customers/${C1}/unclaimed-decisions`);
    expect(puts).toHaveLength(1);
    expect(api.calls.find((c) => c.key === 'POST /v1/files')!.body).toMatchObject({ purpose: 'unclaimed_decisions' });
    expect(screen.getByText('해당 없음 1건')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    await waitFor(() => expect(within(list).getAllByRole('button', { name: '해당 없음' }).length).toBe(before));
  });

  it('다른 탭이 먼저 바꿨으면(409) 다시 읽어 한 번 더 저장한다', async () => {
    const api = await setup({ conflictFirst: true });
    renderApp(`/customers/${C1}/unclaimed`);
    const list = (await screen.findByRole('heading', { name: /^실손 · 청구 가능/ })).parentElement!;
    fireEvent.click(within(list).getAllByRole('button', { name: '해당 없음' })[0]!);
    await waitFor(() => expect(screen.getByText('해당 없음 1건')).toBeTruthy());
    const versions = api.calls
      .filter((c) => c.key === `PUT /v1/customers/${C1}/unclaimed-decisions`)
      .map((c) => (c.body as { version: number }).version);
    expect(versions).toEqual([0, 3]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('결정 파일 키가 최근 2단계 인증을 요구하면 본인 확인 뒤 다시 열어 결정을 바꿀 수 있다', async () => {
    signedIn({ ...me(), security: { ...me().security, totpEnabled: true, mfaAt: Math.floor(Date.now() / 1000) - 600 } });
    await setup({ mfaDecisions: true });
    renderApp(`/customers/${C1}/unclaimed`);
    await screen.findByRole('dialog', { name: '본인 확인' });
    fireEvent.change(screen.getByLabelText('인증 코드'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    const list = (await screen.findByRole('heading', { name: /^실손 · 청구 가능/ })).parentElement!;
    await waitFor(() =>
      expect((within(list).getAllByRole('button', { name: '해당 없음' })[0] as HTMLButtonElement).disabled).toBe(false),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('결정 묶음을 이 기기에서 못 풀어도 결과 목록은 보이고 오류를 알린다', async () => {
    await setup({ brokenDecisions: true });
    renderApp(`/customers/${C1}/unclaimed`);
    expect(await screen.findByRole('heading', { name: /^실손 · 청구 가능/ })).toBeTruthy();
    expect((await screen.findByRole('alert')).textContent).toContain('결정');
  });

  it('[청구]: 결정을 저장하고 보험사·사고일을 채운 청구 작성으로 간다', async () => {
    const api = await setup();
    renderApp(`/customers/${C1}/unclaimed`);
    const list = (await screen.findByRole('heading', { name: /^실손 · 청구 가능/ })).parentElement!;
    fireEvent.click(within(list).getAllByRole('button', { name: '청구' })[0]!);
    expect(await screen.findByRole('heading', { name: '청구 작성' })).toBeTruthy();
    expect((screen.getByLabelText(/^사고일/) as HTMLInputElement).value).toBe('2025-03-10');
    expect((screen.getByLabelText(/^보험 종류/) as HTMLSelectElement).value).toBe('non_life');
    expect(api.calls.filter((c) => c.key === `PUT /v1/customers/${C1}/unclaimed-decisions`)).toHaveLength(1);
  });
});

describe('/customers/:id 조회 결과', () => {
  const card = (name: RegExp | string) => screen.findByRole('region', { name });
  const decisionGets = (api: { calls: { key: string }[] }) =>
    api.calls.filter((c) => c.key === `GET /v1/customers/${C1}/unclaimed-decisions`).length;

  it('세 화면으로 나누고 기본 [조회 결과]는 요약과 카드 넷(가입내역·부족한 보장·알릴의무·미청구 보험금), 예전 안쪽 탭은 없다', async () => {
    await setup();
    renderApp(`/customers/${C1}`);
    // 시안 08 고객 상세-01: 세 화면으로 나누고 기본은 [조회 결과]
    const views = await screen.findByRole('tablist', { name: '고객 화면' });
    expect(within(views).getAllByRole('tab').map((t) => t.textContent)).toEqual(['조회 결과', '상담·청구 이력', '기본 정보']);
    expect(within(views).getByRole('tab', { selected: true }).textContent).toBe('조회 결과');
    expect(await card(/^가입내역/)).toBeTruthy();
    expect(await card(/^부족한 보장/)).toBeTruthy();
    expect(await card(/^알릴의무/)).toBeTruthy();
    expect(await card('미청구 보험금')).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: '고객 조회 결과' })).toBeNull();
  });

  it('맨 위 요약: 결과가 온 때, 가입내역·알릴의무 건수와 미청구 예상 금액. 칸을 누르면 그 카드로 내려간다(옛 제출본은 판정 불가)', async () => {
    const scroll = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
    });
    await setup();
    renderApp(`/customers/${C1}`);
    const summary = await screen.findByRole('region', { name: '조회 결과 요약' });
    expect(await within(summary).findByRole('heading', { name: '조회 결과가 도착했어요' })).toBeTruthy();
    // 지금(가짜 시계) = 2026-12-08 12:00 한국 시간, 받은 때 = 같은 날 10:00
    expect(within(summary).getByText('오늘 10:00 · 고객이 직접 보냈어요')).toBeTruthy();
    expect(within(summary).getByRole('button', { name: /^가입내역\s*0건/ })).toBeTruthy();
    expect(within(summary).getByRole('button', { name: /^알릴의무\s*판정 불가/ })).toBeTruthy();
    // 미청구 금액은 결정 파일을 풀어 판정한 뒤 나온다(브라우저에서 계산)
    const unclaimed = await within(summary).findByRole('button', { name: /^미청구 보험금\s*[\d,]+(만)?원/ });
    fireEvent.click(unclaimed);
    const target = scroll.mock.contexts.at(-1) as HTMLElement;
    expect(within(target).getByRole('region', { name: '미청구 보험금' })).toBeTruthy();
  });

  it('요약: 제출본이 없으면 링크를 보내라고 안내하고 칸은 없다', async () => {
    await setup({ noSubmission: true });
    renderApp(`/customers/${C1}`);
    const summary = await screen.findByRole('region', { name: '조회 결과 요약' });
    expect(await within(summary).findByRole('heading', { name: '아직 조회 결과가 없어요' })).toBeTruthy();
    expect(within(summary).getByText('조회 링크를 보내면 고객이 직접 보험·진료 내역을 보내요.')).toBeTruthy();
    expect(within(summary).queryAllByRole('button')).toHaveLength(0);
  });

  it('가입내역 카드의 [증권 추가]는 가입내역 전체 화면(조회한 보험 + 직접 등록한 증권)을 열고, [조회 결과]로 돌아온다', async () => {
    await setup();
    renderApp(`/customers/${C1}`);
    fireEvent.click(within(await card(/^가입내역/)).getByRole('button', { name: '증권 추가' }));
    const box = await card('가입내역');
    expect(await within(box).findByText('다시 조회하면 가진 보험이 보입니다.')).toBeTruthy();
    expect(within(box).getByRole('button', { name: '증권 추가' })).toBeTruthy();
    expect(within(box).getByRole('link', { name: '바인더 속지 만들기' })).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '조회 결과' }));
    expect(await screen.findByRole('region', { name: '조회 결과 요약' })).toBeTruthy();
  });

  it('?tab=disclosure·[전체 질문 보기]는 알릴의무 전체 화면(옛 제출본이면 PDF·직접 입력 안내)', async () => {
    await setup();
    renderApp(`/customers/${C1}?tab=disclosure`);
    const box = await card('알릴의무');
    expect(await within(box).findByText(/예전 형식\(3년, 처방 없음\) 조회 결과라 고지의무에 쓸 수 없습니다/)).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '조회 결과' }));
    fireEvent.click(within(await card(/^알릴의무/)).getByRole('button', { name: '전체 질문 보기' }));
    expect(await card('알릴의무')).toBeTruthy();
  });

  it('?open=car 는 자동차보험 화면(옛 제출본이면 다시 조회 안내)', async () => {
    await setup();
    renderApp(`/customers/${C1}?open=car`);
    expect(await screen.findByText('다시 조회하면 자동차보험이 보입니다.')).toBeTruthy();
  });

  it('[보장분석 전체 보기]·옛 ?tab=coverage 는 보장분석 화면', async () => {
    await setup();
    renderApp(`/customers/${C1}?tab=coverage`);
    const box = await card('보장분석');
    expect(
      await within(box).findByText(
        '고객 링크로 조회하거나 [증권 글 붙여 넣기]로 증권 카드를 저장하면 보장분석이 여기에 나옵니다.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '조회 결과' }));
    fireEvent.click(within(await card(/^부족한 보장/)).getByRole('button', { name: '보장분석 전체 보기' }));
    expect(await card('보장분석')).toBeTruthy();
  });

  it('옛 미청구 주소는 미청구 전체 화면으로 가고, 카드 화면을 다녀와도 제출본·결정은 한 번만 연다', async () => {
    const api = await setup();
    renderApp(`/customers/${C1}/unclaimed`);
    expect(await screen.findByRole('heading', { name: /^실손 · 청구 가능/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '조회 결과' }));
    const box = await card('미청구 보험금');
    fireEvent.click(within(box).getByRole('button', { name: /더 확인할 진료 \d+건|전체 결과 보기/ }));
    expect(await screen.findByRole('heading', { name: /^실손 · 청구 가능/ })).toBeTruthy();
    expect(inputKeyGets).toBe(1);
    expect(decisionGets(api)).toBe(1);
  });

  it('미청구 카드: 예상 금액과 기한이 가장 급한 진료·청구 기한, [청구서 작성하기]는 결정을 저장하고 청구 작성으로 간다', async () => {
    const api = await setup();
    renderApp(`/customers/${C1}`);
    const box = await card('미청구 보험금');
    expect(await within(box).findByText('예상 금액')).toBeTruthy();
    expect(within(box).getByText('입원 5일 · 2025.03.10')).toBeTruthy();
    expect(within(box).getByText('2028.03.10')).toBeTruthy();
    expect(within(box).getByRole('img', { name: /^청구 기한까지 [\d,]+일 남음$/ })).toBeTruthy();
    fireEvent.click(within(box).getByRole('button', { name: '청구서 작성하기' }));
    expect(await screen.findByRole('heading', { name: '청구 작성' })).toBeTruthy();
    expect((screen.getByLabelText(/^사고일/) as HTMLInputElement).value).toBe('2025-03-10');
    expect(api.calls.filter((c) => c.key === `PUT /v1/customers/${C1}/unclaimed-decisions`)).toHaveLength(1);
  });

  it('옛 미청구 주소로 오면 미청구 전체 화면을 열고 그 자리로 화면을 옮긴다', async () => {
    const scroll = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
    });
    await setup();
    renderApp(`/customers/${C1}/unclaimed`);
    expect(await screen.findByRole('heading', { name: /^실손 · 청구 가능/ })).toBeTruthy();
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
  });

  it('머리줄 오른쪽에는 [조회 링크 다시 보내기]만 두고([수정]은 기본 정보), 바인더 속지는 가입내역 전체 화면에서 연다(고객 이름이 채워진다)', async () => {
    await setup();
    renderApp(`/customers/${C1}`);
    const header = (await screen.findByRole('heading', { level: 1, name: '홍길동' })).parentElement!.parentElement!;
    expect(within(header).queryAllByRole('button')).toHaveLength(0);
    expect(await screen.findByRole('button', { name: '조회 링크 다시 보내기' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '수정' })).toBeNull();
    fireEvent.click(within(await card(/^가입내역/)).getByRole('button', { name: '증권 추가' }));
    fireEvent.click(await screen.findByRole('link', { name: '바인더 속지 만들기' }));
    await waitFor(() => {
      const dl = document.querySelector('dl[aria-label="속지에 들어가는 내용"]')!;
      expect(within(dl as HTMLElement).getByText('고객', { selector: 'dt' }).nextElementSibling!.textContent).toBe('홍길동');
    });
    expect(screen.getByRole('button', { name: '인쇄' })).toBeTruthy();
  });

  it('진료 메모·계좌는 [기본 정보] 구역 안에 둔다(따로 떨어진 구역이 아니다)', async () => {
    await setup();
    renderApp(`/customers/${C1}?view=info`);
    const info = await screen.findByRole('region', { name: '기본 정보' });
    // 기본 정보 구역이 먼저 그려지고 안의 구역은 늦게 나올 수 있어 기다린다(CI에서 간헐 실패).
    expect(await within(info).findByRole('heading', { name: '진료 메모' })).toBeTruthy();
    // 계좌는 따로 된 칸이 아니라 기본 정보 목록의 한 줄이다
    expect(await within(info).findByText('계좌', { selector: 'dt' })).toBeTruthy();
  });
});

describe('고객 목록 할 일 — 브라우저에서 푼 요약', () => {
  // 요약은 탭 메모리에 남는다: 테스트끼리 섞이지 않게 비운다
  beforeEach(clearSummaries);
  const row = {
    id: C1,
    name: '홍길동',
    phone: null,
    birthDate: null,
    gender: null,
    lookup: { state: 'arrived', expiresAt: null, submittedAt: '2026-12-08T01:00:00.000Z' },
    nextConsultAt: null,
    openClaim: null,
  };
  const extra = {
    'GET /v1/customers/overview?sort=next&limit=20&offset=0': (): [number, unknown] => [200, { items: [row], total: 1 }],
    'GET /v1/customers/overview?next=today&limit=50': (): [number, unknown] => [200, { items: [], total: 0 }],
    'GET /v1/consultations?from=2026-12-08&to=2026-12-08': (): [number, unknown] => [200, { items: [] }],
  };

  it('결과가 도착한 고객은 이 기기 키로 제출본·결정을 풀어 미청구 예상 금액을 보인다(서버에는 내용을 묻지 않는다)', async () => {
    const api = await setup({ extra });
    renderApp('/customers');
    const table = await screen.findByRole('table', { name: '고객 목록' });
    expect(await within(table).findByText(/^미청구 [\d,]+(만)?원$/)).toBeTruthy();
    expect(inputKeyGets).toBe(1);
    // 개요 응답에는 금액이 없다 — 금액은 브라우저가 계산했다
    expect(JSON.stringify(api.calls.filter((c) => c.key.includes('overview')))).not.toContain('미청구');
  });

  it('2단계 인증이 필요하면(mfa_required) 목록에서는 본인 확인을 묻지 않고 기본 문구를 둔다', async () => {
    await setup({ extra, mfaFirst: true });
    renderApp('/customers');
    const table = await screen.findByRole('table', { name: '고객 목록' });
    expect(within(table).getByText('조회 결과를 확인해 주세요')).toBeTruthy();
    await waitFor(() => expect(inputKeyGets).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(table).getByText('조회 결과를 확인해 주세요')).toBeTruthy();
  });
});

describe('useCustomerSubmission', () => {
  it('다른 고객으로 바꾸면 그 고객 링크 목록이 올 때까지 이전 고객 제출본을 내주지 않는다', async () => {
    await setup();
    store.dispatch(baseApi.util.resetApiState());
    const wrapper = ({ children }: { children: ReactNode }) => (
      <Provider store={store}>
        <ToastProvider>
          <StepUpProvider>{children}</StepUpProvider>
        </ToastProvider>
      </Provider>
    );
    const { result, rerender } = renderHook(({ id }) => useCustomerSubmission(id), { wrapper, initialProps: { id: C1 } });
    await waitFor(() => expect(result.current.kind).toBe('ok'));
    rerender({ id: C2 });
    expect(result.current.kind).toBe('loading');
    await new Promise((r) => setTimeout(r, 50));
    expect(result.current.kind).toBe('loading');
  });
});
