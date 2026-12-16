// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { constants, generateKeyPairSync, privateDecrypt } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { decryptWithDevice, keystore } from '../../../src/platform/keystore';
import { fakeApi, renderApp, signedOut } from '../../app-harness';

// 고객 미청구 조회 화면(/unclaimed#t=…): 생년월일 확인 → 진료 내역(간편인증) → 보험 계약(내보험다보여) → 설계사에게 보내기
const TOKEN = 'U'.repeat(43);
const TENANT = '11111111-1111-4111-8111-111111111111';
const DEV = '44444444-4444-4444-8444-444444444444';
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PUB = rsa.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const rsaOpen = (b64: string) =>
  privateDecrypt({ key: rsa.privateKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(b64, 'base64')).toString();
const opened = (over = {}) => ({
  status: 'opened',
  customerName: '홍*동',
  expiresAt: '2026-12-11T05:00:00.000Z',
  remainingAttempts: 5,
  verified: false,
  codefPublicKey: PUB,
  ...over,
});
const ok = (data: unknown): [number, unknown] => [200, { code: 'CF-00000', message: '성공', extraMessage: '', data }];
const HIRA = {
  resBasicTreatList: [
    {
      resTreatStartDate: '20250310',
      resHospitalName: '가나병원',
      resTreatType: '입원',
      resDiseaseCode: 'K80.2',
      resDiseaseName: '담석',
      resVisitDays: '5',
      resTotalAmount: '3,000,000',
      resPublicCharge: '2400000',
      resDeductibleAmt: '600000',
    },
  ],
  resDetailTreatList: [],
  resPrescribeDrugList: [{ resTreatStartDate: '20250312', resHospitalName: '다라약국', resDrugName: '졸피뎀정' }],
  resSomethingElse: 'x', // 판정에 안 쓰는 키는 제출본에 넣지 않는다
};
const TYPES = ['collect_use', 'unique_id', 'sensitive', 'third_party', 'claim_delegation'] as const;
const DOCS = TYPES.map((consentType, i) => ({
  id: `d000000${i}-0000-4000-8000-000000000000`,
  consentType,
  version: 'v1',
  body: `## 1. 목적\n${consentType} 본문`,
}));
const CREDIT4U = { resFlatRateContractList: [], resActualLossContractList: [], resActualLossPaymentList: [] };

type Route = (body: unknown, init: RequestInit) => [number, unknown] | Promise<[number, unknown]>;
const RELAY = /^POST \/v1\/public\/unclaimed\/(medical|insurance|register|car|carInfo|carFee)(\/2way)?$/;
/**
 * 서버 CODEF 중계는 접수(202) → relay-result 로 결과를 받는다(0060). 테스트 경로는 지금처럼 조회 결과를 돌려주게 쓰고,
 * 여기서 접수·결과 두 단계로 바꾼다
 */
const fakeRelayApi = (routes: Record<string, Route>) => {
  const held = new Map<string, [number, unknown]>();
  const out: Record<string, Route> = {};
  for (const [key, h] of Object.entries(routes)) {
    if (!RELAY.test(key)) {
      out[key] = h;
      continue;
    }
    out[key] = async (body, init) => {
      const { requestId } = body as { requestId: string };
      const r = await h(body, init);
      if (r[0] >= 400 && r[0] < 500) return r; // 접수 거부(링크·동의 등)
      held.set(requestId, r);
      return [202, { requestId, status: 'running' }];
    };
  }
  out['POST /v1/public/unclaimed/relay-result'] = (body) => {
    const r = held.get((body as { requestId: string }).requestId);
    if (!r) return [404, { error: { code: 'relay_not_found', message: '없음' } }];
    return r[0] === 200 ? [200, { status: 'done', result: r[1] }] : r;
  };
  return fakeApi(out);
};

beforeEach(() => signedOut());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('/unclaimed', () => {
  it('#t= 가 없으면 링크가 올바르지 않다고 안내한다', async () => {
    renderApp('/unclaimed');
    expect((await screen.findByRole('alert')).textContent).toContain('링크가 올바르지 않습니다');
  });

  it('확인 전이면 생년월일을 묻고, 토큰은 본문으로만 보낸다', async () => {
    const api = fakeRelayApi({ 'POST /v1/public/unclaimed/open': () => [200, opened()] });
    renderApp(`/unclaimed#t=${TOKEN}`);
    expect(await screen.findByLabelText(/^생년월일/)).toBeTruthy();
    expect(api.calls[0]!.body).toEqual({ token: TOKEN });
    // 무엇을 가져가 어디에 쓰는지 고객에게 알린다(자동차보험 계약도 함께 간다)
    expect(screen.getByText(/보험 계약\(자동차보험 포함\)을 불러와.*보장분석, 미청구 보험금, 계약 전 알릴 의무.*자동차보험 갱신 보험료 비교/)).toBeTruthy();
  });

  it('조회 응답을 기다리는 동안 최대 시간과 새로고침하지 않아도 된다는 안내를 보여 주고, 응답이 오면 거둔다', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    fakeRelayApi({
      'POST /v1/public/unclaimed/open': () => [200, opened({ verified: true })],
      'POST /v1/public/unclaimed/consent-documents': () => [200, { consented: true, documents: DOCS }],
      'POST /v1/public/unclaimed/medical': async () => {
        await held;
        return ok(HIRA);
      },
    });
    renderApp(`/unclaimed#t=${TOKEN}`);
    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '홍길동' } });
    fireEvent.change(screen.getByLabelText(/^주민등록번호/), { target: { value: '9001011234567' } });
    fireEvent.change(screen.getByLabelText(/^휴대폰 번호/), { target: { value: '010-0000-0000' } });
    expect(screen.queryByText(/최대 5분/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '진료 내역 불러오기' }));
    const note = await screen.findByText(/최대 5분까지 걸릴 수 있어요/);
    expect(note.textContent).toContain('새로고침하지 않아도');
    expect(note.getAttribute('role')).toBe('status');
    release();
    expect(await screen.findByLabelText(/^내보험다보여 아이디/)).toBeTruthy();
    expect(screen.queryByText(/최대 5분/)).toBeNull();
  });

  it('접수가 네트워크 오류로 끊기면 같은 요청 번호로 다시 보낸다(서버가 CODEF 를 두 번 부르지 않게)', async () => {
    let first = true;
    const api = fakeRelayApi({
      'POST /v1/public/unclaimed/open': () => [200, opened({ verified: true })],
      'POST /v1/public/unclaimed/consent-documents': () => [200, { consented: true, documents: DOCS }],
      'POST /v1/public/unclaimed/medical': () => {
        if (first) {
          first = false;
          throw new TypeError('Failed to fetch');
        }
        return ok(HIRA);
      },
    });
    renderApp(`/unclaimed#t=${TOKEN}`);
    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '홍길동' } });
    fireEvent.change(screen.getByLabelText(/^주민등록번호/), { target: { value: '9001011234567' } });
    fireEvent.change(screen.getByLabelText(/^휴대폰 번호/), { target: { value: '010-0000-0000' } });
    fireEvent.click(screen.getByRole('button', { name: '진료 내역 불러오기' }));
    expect(await screen.findByLabelText(/^내보험다보여 아이디/, {}, { timeout: 5000 })).toBeTruthy();
    const ids = api.calls
      .filter((c) => c.key === 'POST /v1/public/unclaimed/medical')
      .map((c) => (c.body as { requestId: string }).requestId);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it('CODEF 설정이 없으면(공개키 null) 조회할 수 없다고 안내한다', async () => {
    fakeRelayApi({ 'POST /v1/public/unclaimed/open': () => [200, opened({ verified: true, codefPublicKey: null })] });
    renderApp(`/unclaimed#t=${TOKEN}`);
    expect((await screen.findByRole('alert')).textContent).toContain('지금은 조회할 수 없습니다');
  });

  it('CODEF 공개키가 깨져 비밀번호를 암호화하지 못하면 네트워크 오류가 아니라 조회할 수 없다고 안내하고 보내지 않는다', async () => {
    const api = fakeRelayApi({
      'POST /v1/public/unclaimed/open': () => [200, opened({ verified: true, codefPublicKey: '-----BEGIN PUBLIC KEY-----' })],
      'POST /v1/public/unclaimed/consent-documents': () => [200, { consented: true, documents: DOCS }],
      'POST /v1/public/unclaimed/medical': () => ok(HIRA),
    });
    renderApp(`/unclaimed#t=${TOKEN}`);
    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '홍길동' } });
    fireEvent.change(screen.getByLabelText(/^주민등록번호/), { target: { value: '9001011234567' } });
    fireEvent.change(screen.getByLabelText(/^휴대폰 번호/), { target: { value: '010-0000-0000' } });
    fireEvent.click(screen.getByRole('button', { name: '진료 내역 불러오기' }));
    fireEvent.change(await screen.findByLabelText(/^내보험다보여 아이디/), { target: { value: 'hong01' } });
    fireEvent.change(screen.getByLabelText(/^비밀번호/), { target: { value: 'Test!pass_123' } });
    fireEvent.click(screen.getByRole('button', { name: '보험 계약 불러오기' }));
    expect(await screen.findByText('지금은 조회할 수 없습니다. 담당 설계사에게 알려 주세요.')).toBeTruthy();
    expect(screen.queryByText(/네트워크를 확인해 주세요/)).toBeNull();
    expect(api.calls.some((c) => c.key === 'POST /v1/public/unclaimed/insurance')).toBe(false);
  });

  it('내보험다보여 가입은 비밀번호 확인이 비밀번호와 같아야 보낸다', async () => {
    const api = fakeRelayApi({
      'POST /v1/public/unclaimed/open': () => [200, opened({ verified: true })],
      'POST /v1/public/unclaimed/consent-documents': () => [200, { consented: true, documents: DOCS }],
      'POST /v1/public/unclaimed/medical': () => ok(HIRA),
      'POST /v1/public/unclaimed/register': () => [200, { code: 'CF-03002', message: '', extraMessage: '', data: { continue2Way: true, jobIndex: 0, threadIndex: 0, jti: 'j', twoWayTimestamp: 1, extraInfo: { reqSMSAuthNo: 'true' } } }],
    });
    renderApp(`/unclaimed#t=${TOKEN}`);
    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '홍길동' } });
    fireEvent.change(screen.getByLabelText(/^주민등록번호/), { target: { value: '9001011234567' } });
    fireEvent.change(screen.getByLabelText(/^휴대폰 번호/), { target: { value: '010-0000-0000' } });
    fireEvent.click(screen.getByRole('button', { name: '진료 내역 불러오기' }));
    fireEvent.click(await screen.findByRole('button', { name: '계정이 없어요' }));
    fireEvent.change(screen.getByLabelText(/^내보험다보여 아이디/), { target: { value: 'hong01' } });
    fireEvent.change(screen.getByLabelText(/^비밀번호 \(/), { target: { value: 'Qz7!Wm4#Rp' } });
    fireEvent.change(screen.getByLabelText(/^비밀번호 확인/), { target: { value: 'Qz7!Wm4#Rq' } });
    fireEvent.change(screen.getByLabelText(/^이메일/), { target: { value: 'hong@naver.com' } });
    fireEvent.click(screen.getByRole('button', { name: '가입하기' }));
    expect(await screen.findByText('비밀번호 확인이 비밀번호와 다릅니다.')).toBeTruthy();
    expect(api.calls.some((c) => c.key === 'POST /v1/public/unclaimed/register')).toBe(false);
    fireEvent.change(screen.getByLabelText(/^비밀번호 확인/), { target: { value: 'Qz7!Wm4#Rp' } });
    fireEvent.click(screen.getByRole('button', { name: '가입하기' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === 'POST /v1/public/unclaimed/register')).toBe(true));
  });

  it('진료 내역·보험 계약 조회 → 설계사 기기 키로 암호화 제출 → 완료 문구, 비밀번호·주민번호 뒷자리는 CODEF 공개키 암호문', async () => {
    const { keyPair, publicKey } = await keystore.generate();
    await keystore.save({ userId: 'planner', deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
    let insuranceN = 0;
    const api = fakeRelayApi({
      'POST /v1/public/unclaimed/open': () => [200, opened({ verified: true })],
      'POST /v1/public/unclaimed/consent-documents': () => [200, { consented: true, documents: DOCS }],
      'POST /v1/public/unclaimed/medical': () => ok(HIRA),
      'POST /v1/public/unclaimed/insurance': () =>
        insuranceN++ === 0
          ? [200, { code: 'CF-12831', message: '', extraMessage: '', data: {} }]
          : ok(CREDIT4U),
      'POST /v1/public/unclaimed/keys': () => [
        200,
        { tenantId: TENANT, generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] },
      ],
      'POST /v1/public/unclaimed/submit': () => [200, { status: 'submitted' }],
    });
    renderApp(`/unclaimed#t=${TOKEN}`);
    // 이미 동의한 고객은 다시 묻지 않고 동의 완료로 보여 준다
    expect(await screen.findByText('개인정보 처리 동의 완료')).toBeTruthy();
    expect(api.calls.some((c) => c.key === 'POST /v1/public/unclaimed/consent')).toBe(false);

    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '홍길동' } });
    const rrn = screen.getByLabelText(/^주민등록번호/) as HTMLInputElement;
    fireEvent.change(rrn, { target: { value: '9001011234567' } });
    // 앞 6자리 뒤에 '-'를 넣어 보인다
    expect(rrn.value).toBe('900101-1234567');
    fireEvent.change(screen.getByLabelText(/^휴대폰 번호/), { target: { value: '010-0000-0000' } });
    fireEvent.click(screen.getByRole('button', { name: '진료 내역 불러오기' }));

    fireEvent.change(await screen.findByLabelText(/^내보험다보여 아이디/), { target: { value: 'hong01' } });
    fireEvent.change(screen.getByLabelText(/^비밀번호/), { target: { value: 'Test!pass_123' } });
    fireEvent.click(screen.getByRole('button', { name: '보험 계약 불러오기' }));
    // 자동차보험 비교는 건너뛸 수 있다(건너뛰면 보험다모아를 부르지 않는다)
    fireEvent.click(await screen.findByRole('button', { name: '자동차보험 없음 · 건너뛰기' }));
    // 본인인증 필요(CF-12831) → 고객이 다시 누르지 않아도 앞에서 넣은 본인 정보를 붙여 바로 다시 조회하고,
    // 두 조회가 끝나면 [보내기] 없이 바로 암호화해 보낸다(고객은 인증만, 결과는 설계사만 본다)
    expect(await screen.findByText('조회가 끝났습니다. 담당 설계사가 확인합니다.', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '설계사에게 보내기' })).toBeNull();
    expect(screen.queryByText(/가나병원/)).toBeNull();

    const med = api.calls.find((c) => c.key === 'POST /v1/public/unclaimed/medical')!.body as {
      input: Record<string, unknown>;
    };
    // 기본 인증 방법은 휴대폰 문자(loginType 2·loginTypeLevel 1·authMethod 0)
    expect(med.input).toMatchObject({ loginType: '2', loginTypeLevel: '1', authMethod: '0', userName: '홍길동', identity: '9001011234567', phoneNo: '01000000000' });
    const ins = api.calls.filter((c) => c.key === 'POST /v1/public/unclaimed/insurance').map((c) => (c.body as { input: Record<string, string> }).input);
    expect(ins[0]!.identity).toBeUndefined();
    expect(rsaOpen(ins[0]!.password!)).toBe('Test!pass_123');
    expect(rsaOpen(ins[1]!.identity!)).toBe('1234567');
    expect(ins[1]).toMatchObject({ identityEncYn: 'Y', birthDate: '900101' });

    const sub = api.calls.find((c) => c.key === 'POST /v1/public/unclaimed/submit')!.body as {
      dataKey: { id: string; wraps: { deviceKeyId: string; alg: string; enc: string; wrappedDek: string }[] };
      file: { cipher: string };
    };
    expect(JSON.stringify(sub)).not.toContain('가나병원');
    const w = sub.dataKey.wraps[0]!;
    const [plain] = await decryptWithDevice('planner', TENANT, { ...w, dataKeyId: sub.dataKey.id }, [
      { fieldTypeId: 7, envelope: sub.file.cipher },
    ]);
    const body = JSON.parse(plain!);
    // v3: 심평원 목록 원본(처방 포함, 5년)과 가진 보험 계약을 담아 미청구·고지의무·가입내역이 각자 쓴다
    expect(body.version).toBe(3);
    expect(Array.isArray(body.insurance.contracts)).toBe(true);
    expect(body.medical.lists[0].resPrescribeDrugList[0].resDrugName).toBe('졸피뎀정');
    expect(body.medical.lists[0].resSomethingElse).toBeUndefined();
    expect(body.medical.range.to.slice(0, 4) - body.medical.range.from.slice(0, 4)).toBe(5);
    expect(body.insurance.payments).toEqual([]);
    expect(body.damoa).toBeUndefined();
    expect(api.calls.some((c) => c.key.startsWith('POST /v1/public/unclaimed/car'))).toBe(false);
    await waitFor(() => expect(screen.queryByLabelText(/^비밀번호/)).toBeNull());
  });

  it('자동차보험 비교: 문자 인증 → 소유자동차 → 같은 세션으로 담보·보험료 → 제출본에 보험사별 보험료(세션 키·차대번호는 빼고)', async () => {
    const { keyPair, publicKey } = await keystore.generate();
    await keystore.save({ userId: 'planner', deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
    const twoWay = { continue2Way: true, jobIndex: 0, threadIndex: 0, jti: 'j', twoWayTimestamp: 1, extraInfo: { reqSMSAuthNo: 'true' } };
    const api = fakeRelayApi({
      'POST /v1/public/unclaimed/open': () => [200, opened({ verified: true })],
      'POST /v1/public/unclaimed/consent-documents': () => [200, { consented: true, documents: DOCS }],
      'POST /v1/public/unclaimed/medical': () => ok(HIRA),
      'POST /v1/public/unclaimed/insurance': () => ok(CREDIT4U),
      'POST /v1/public/unclaimed/car': () => [200, { code: 'CF-03002', message: '', extraMessage: '', data: twoWay }],
      'POST /v1/public/unclaimed/car/2way': () =>
        ok({
          resCompanyNm: '다라손해',
          resOrganizationCode: '0108',
          resCarNo: '6*거2**9',
          resCalcAbleYN: '1',
          resAccountEndDate: '20991231',
          resVehicleIdNo: 'VIN-SECRET',
          commDetailParam: 'SESSION-1',
          resCarInfoList: [{ commCarName: '가나세단' }],
        }),
      'POST /v1/public/unclaimed/carInfo': () =>
        ok({ resCarNo: '6*거2**9', reqBasicAgreement1: '가입', reqBasicAgreement2: '5억원', reqDriverRange: '누구나', commDetailParam: 'SESSION-2' }),
      'POST /v1/public/unclaimed/carFee': () =>
        ok([
          { resCompanyNm: '마바화재', resTotalPremium: '700000' },
          { resCompanyNm: '다라손해', resTotalPremium: '750000' },
        ]),
      'POST /v1/public/unclaimed/keys': () => [
        200,
        { tenantId: TENANT, generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] },
      ],
      'POST /v1/public/unclaimed/submit': () => [200, { status: 'submitted' }],
    });
    renderApp(`/unclaimed#t=${TOKEN}`);
    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '홍길동' } });
    fireEvent.change(screen.getByLabelText(/^주민등록번호/), { target: { value: '9001011234567' } });
    fireEvent.change(screen.getByLabelText(/^휴대폰 번호/), { target: { value: '010-0000-0000' } });
    fireEvent.click(screen.getByRole('button', { name: '진료 내역 불러오기' }));
    fireEvent.change(await screen.findByLabelText(/^내보험다보여 아이디/), { target: { value: 'hong01' } });
    fireEvent.change(screen.getByLabelText(/^비밀번호/), { target: { value: 'Test!pass_123' } });
    fireEvent.click(screen.getByRole('button', { name: '보험 계약 불러오기' }));
    fireEvent.click(await screen.findByRole('button', { name: '자동차보험 비교하기' }));
    fireEvent.change(await screen.findByLabelText(/^인증번호/), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect(await screen.findByText('조회가 끝났습니다. 담당 설계사가 확인합니다.', {}, { timeout: 5000 })).toBeTruthy();

    const input = (key: string) => (api.calls.find((c) => c.key === key)!.body as { input: Record<string, string> }).input;
    const car = input('POST /v1/public/unclaimed/car');
    expect(car).toMatchObject({ loginType: '4', birthDate: '900101', identityEncYn: 'Y', phoneNo: '01000000000' });
    expect(rsaOpen(car.identity!)).toBe('1234567');
    expect(input('POST /v1/public/unclaimed/car/2way')).toMatchObject({ smsAuthNo: '123456', is2Way: true });
    expect(input('POST /v1/public/unclaimed/carInfo')).toMatchObject({ detailParam: 'SESSION-1' });
    expect(input('POST /v1/public/unclaimed/carFee')).toMatchObject({ detailParam: 'SESSION-2', carNo: 'VIN-SECRET', startDate: '20991231', driverRange: '3' });

    const sub = api.calls.find((c) => c.key === 'POST /v1/public/unclaimed/submit')!.body as {
      dataKey: { id: string; wraps: { deviceKeyId: string; alg: string; enc: string; wrappedDek: string }[] };
      file: { cipher: string };
    };
    const [plain] = await decryptWithDevice('planner', TENANT, { ...sub.dataKey.wraps[0]!, dataKeyId: sub.dataKey.id }, [
      { fieldTypeId: 7, envelope: sub.file.cipher },
    ]);
    expect(plain).not.toContain('SESSION');
    expect(plain).not.toContain('VIN-SECRET');
    const body = JSON.parse(plain!);
    expect(body.damoa.cars[0]).toMatchObject({ carNo: '6*거2**9', carName: '가나세단', calcAble: true });
    expect(body.damoa.cars[0].quotes.map((q: { insurerName: string }) => q.insurerName)).toEqual(['마바화재', '다라손해']);
  });

  it('키를 받은 뒤 설계사 기기가 바뀌면(409 recipients_changed) 키를 다시 받아 새로 암호화해 한 번 더 보낸다', async () => {
    const { keyPair, publicKey } = await keystore.generate();
    await keystore.save({ userId: 'planner', deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
    let submitN = 0;
    const api = fakeRelayApi({
      'POST /v1/public/unclaimed/open': () => [200, opened({ verified: true })],
      'POST /v1/public/unclaimed/consent-documents': () => [200, { consented: true, documents: DOCS }],
      'POST /v1/public/unclaimed/medical': () => ok(HIRA),
      'POST /v1/public/unclaimed/insurance': () => ok(CREDIT4U),
      'POST /v1/public/unclaimed/keys': () => [
        200,
        { tenantId: TENANT, generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] },
      ],
      'POST /v1/public/unclaimed/submit': () =>
        submitN++ === 0
          ? [409, { error: { code: 'recipients_changed', message: '담당 설계사의 기기가 바뀌었습니다. 다시 보내 주세요.' } }]
          : [200, { status: 'submitted' }],
    });
    renderApp(`/unclaimed#t=${TOKEN}`);
    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '홍길동' } });
    fireEvent.change(screen.getByLabelText(/^주민등록번호/), { target: { value: '9001011234567' } });
    fireEvent.change(screen.getByLabelText(/^휴대폰 번호/), { target: { value: '010-0000-0000' } });
    fireEvent.click(screen.getByRole('button', { name: '진료 내역 불러오기' }));
    fireEvent.change(await screen.findByLabelText(/^내보험다보여 아이디/), { target: { value: 'hong01' } });
    fireEvent.change(screen.getByLabelText(/^비밀번호/), { target: { value: 'Test!pass_123' } });
    fireEvent.click(screen.getByRole('button', { name: '보험 계약 불러오기' }));
    fireEvent.click(await screen.findByRole('button', { name: '자동차보험 없음 · 건너뛰기' }));
    expect(await screen.findByText('조회가 끝났습니다. 담당 설계사가 확인합니다.', {}, { timeout: 5000 })).toBeTruthy();
    expect(api.calls.filter((c) => c.key === 'POST /v1/public/unclaimed/keys').length).toBe(2);
    const subs = api.calls.filter((c) => c.key === 'POST /v1/public/unclaimed/submit').map((c) => c.body as { dataKey: { id: string } });
    expect(subs.length).toBe(2);
    // 다시 보낼 때는 새 데이터 키로 다시 암호화한다
    expect(subs[1]!.dataKey.id).not.toBe(subs[0]!.dataKey.id);
  });

  it('확인하는 사이 링크가 만료되면 생년월일 오류가 아니라 만료 안내로 닫는다', async () => {
    fakeRelayApi({
      'POST /v1/public/unclaimed/open': () => [200, opened()],
      'POST /v1/public/unclaimed/verify': () => [200, { ok: false, status: 'expired', remainingAttempts: 0 }],
    });
    renderApp(`/unclaimed#t=${TOKEN}`);
    fireEvent.change(await screen.findByLabelText(/^생년월일/), { target: { value: '1990-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect(await screen.findByText(/링크 유효 기간이 지났습니다/)).toBeTruthy();
    expect(screen.queryByText(/생년월일이 맞지 않습니다/)).toBeNull();
    expect(screen.queryByLabelText(/^생년월일/)).toBeNull();
  });

  it('생년월일 확인 뒤 동의 5종: 전체 동의 전에는 못 넘어가고, 본문을 펼쳐 볼 수 있고, 동의하면 본 문서 id 를 보내고 조회로', async () => {
    const api = fakeRelayApi({
      'POST /v1/public/unclaimed/open': () => [200, opened()],
      'POST /v1/public/unclaimed/verify': () => [200, { ok: true, status: 'opened', remainingAttempts: 5 }],
      'POST /v1/public/unclaimed/consent-documents': () => [200, { consented: false, documents: DOCS }],
      'POST /v1/public/unclaimed/consent': () => [204, null],
    });
    renderApp(`/unclaimed#t=${TOKEN}`);
    fireEvent.change(await screen.findByLabelText(/^생년월일/), { target: { value: '1990-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    const next = await screen.findByRole('button', { name: '동의하고 계속' });
    expect((next as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByLabelText(/^이름/)).toBeNull(); // 동의 전에는 조회 화면이 없다
    // 항목 하나씩: 4개만 체크하면 아직 못 넘어간다
    const LABELS = ['개인(신용)정보 수집·이용', '고유식별정보 처리', '민감정보 처리', '제3자 제공', '보험금 청구 대리 위임'];
    const items = LABELS.map((l) => screen.getByRole('checkbox', { name: `[필수] ${l} 동의` }));
    for (const c of items.slice(0, 4)) fireEvent.click(c);
    expect((next as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('checkbox', { name: /^전체 동의/ }).getAttribute('aria-checked')).toBe('mixed');
    // 전체 동의 → 모두 체크, 다시 누르면 모두 해제
    fireEvent.click(screen.getByRole('checkbox', { name: /^전체 동의/ }));
    expect(items.every((c) => c.getAttribute('aria-checked') === 'true')).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /^전체 동의/ }));
    expect(items.every((c) => c.getAttribute('aria-checked') === 'false')).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /^전체 동의/ }));
    // 본문(소제목 포함)
    expect(screen.getAllByRole('heading', { name: '1. 목적', hidden: true })).toHaveLength(5);
    expect(screen.getByText('sensitive 본문')).toBeTruthy();
    fireEvent.click(next);
    expect(await screen.findByLabelText(/^이름/)).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/public/unclaimed/consent')!.body).toEqual({
      token: TOKEN,
      documentIds: DOCS.map((d) => d.id),
    });
  });

  it('그사이 동의서가 바뀌면(409) 안내하고 새 본문을 다시 받아 처음부터 체크하게 한다', async () => {
    let n = 0;
    const api = fakeRelayApi({
      'POST /v1/public/unclaimed/open': () => [200, opened({ verified: true })],
      'POST /v1/public/unclaimed/consent-documents': () => [
        200,
        { consented: false, documents: n++ === 0 ? DOCS : DOCS.map((d) => ({ ...d, id: d.id.replace('d', 'e'), version: 'v2' })) },
      ],
      'POST /v1/public/unclaimed/consent': () => [409, { error: { code: 'consent_changed', message: '동의서가 바뀌었습니다. 새로 고친 뒤 다시 동의해 주세요.' } }],
    });
    renderApp(`/unclaimed#t=${TOKEN}`);
    fireEvent.click(await screen.findByRole('checkbox', { name: /^전체 동의/ }));
    fireEvent.click(screen.getByRole('button', { name: '동의하고 계속' }));
    expect((await screen.findByRole('alert')).textContent).toContain('동의서가 바뀌었습니다');
    await waitFor(() => expect(api.calls.filter((c) => c.key === 'POST /v1/public/unclaimed/consent-documents').length).toBe(2));
    expect(screen.getByRole('checkbox', { name: /^전체 동의/ }).getAttribute('aria-checked')).toBe('false');
  });

  it('서버가 동의 필요(409 consent_required)로 조회를 거절하면 동의 화면으로 돌아가 안내한다', async () => {
    let n = 0;
    fakeRelayApi({
      'POST /v1/public/unclaimed/open': () => [200, opened({ verified: true })],
      'POST /v1/public/unclaimed/consent-documents': () => [200, { consented: n++ === 0, documents: DOCS }],
      'POST /v1/public/unclaimed/medical': () => [
        409,
        { error: { code: 'consent_required', message: '개인정보 처리 동의가 필요합니다. 동의한 뒤 다시 시도해 주세요.' } },
      ],
    });
    renderApp(`/unclaimed#t=${TOKEN}`);
    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '홍길동' } });
    fireEvent.change(screen.getByLabelText(/^주민등록번호/), { target: { value: '9001011234567' } });
    fireEvent.change(screen.getByLabelText(/^휴대폰 번호/), { target: { value: '010-0000-0000' } });
    fireEvent.click(screen.getByRole('button', { name: '진료 내역 불러오기' }));
    expect(await screen.findByRole('checkbox', { name: /^전체 동의/ })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('동의가 필요합니다');
  });
});
