// @vitest-environment jsdom
// 지급 계좌 채우기(2026-12-20 리뷰 재확인): 피보험자를 바꾸면 이전 계좌를 비우고, 늦게 온 응답이 마지막 선택을 덮지 않는다. 가짜 고객·기기 키만 쓴다.
import 'fake-indexeddb/auto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,configure,fireEvent,screen,waitFor} from '@testing-library/react';
import {decryptWithDevice,keystore,encryptFieldsForRecipients,WRAP_ALG_P256} from '../src/platform/keystore';
import {ENC_FIELD_TYPE_IDS} from '@inzent/shared';
import { ME,T1,fakeApi,renderApp,signedIn } from './app-harness';
import { latestTemplateOf } from '../src/features/claims';
configure({asyncUtilTimeout:15000});vi.setConfig({testTimeout:60000});
const a='0190c0de-0000-7000-8000-000000000001', b='0190c0de-0000-7000-8000-000000000002';
const userId=ME(T1).user.id; const deviceId='44444444-4444-4444-8444-444444444444';
let publicKey:string;
const accountA={id:'a1',bankName:'가상가은행',number:'011-010-1111',holderName:'가고객',version:1,encrypted:false};
const accountB={...accountA,id:'a2',bankName:'가상나은행',number:'022-020-2222',holderName:'나고객'};
const keys=()=>[{deviceKeyId:deviceId,alg:WRAP_ALG_P256,publicKey}];
beforeEach(async()=>{const key=await keystore.generate();publicKey=key.publicKey;await keystore.save({userId,deviceId,alg:WRAP_ALG_P256,keyPair:key.keyPair});signedIn({...ME(T1),security:{totpEnabled:true,keySetupDoneAt:'x',sessionDeviceId:deviceId,mfaAt:Math.floor(Date.now()/1000)}})});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()});
function routes(extra:Parameters<typeof fakeApi>[0]={}){return fakeApi({
'GET /v1/claim-templates':()=>[200,{items:['non_life','life','dental'].map(line=>{const schema=latestTemplateOf(line)!.template;return {line,version:schema.version,schema};})}],
'GET /v1/me/features':()=>[200,{features:{customer_account_storage:true}}],
['GET /v1/customers/'+a]:()=>[200,{id:a,name:'가고객'}],
['GET /v1/customers/'+a+'/accounts']:()=>[200,{items:[accountA]}],
['GET /v1/customers/'+b+'/accounts']:()=>[200,{items:[accountB]}],
['GET /v1/customers?q='+encodeURIComponent('나고객')+'&sort=name&limit=5&offset=0']:()=>[200,{items:[{id:b,name:'나고객',rrnMasked:''}],total:1}],
['GET /v1/recipient-keys?ownerUserId='+userId]:()=>[200,{ownerUserId:userId,generation:1,keys:keys()}],
['GET /v1/customers/'+a+'/accounts/a1/sensitive']:()=>[404,{error:{code:'not_found',message:'저장된 구형 계좌 없음'}}],
['GET /v1/customers/'+a+'/accounts/a2/sensitive']:()=>[404,{error:{code:'not_found',message:'저장된 구형 계좌 없음'}}],
'POST /v1/claims':()=>[409,{error:{code:'stop',message:'요청 확인 완료'}}], ...extra})}
async function pickB(){fireEvent.change(await screen.findByLabelText(/^피보험자 이름/),{target:{value:'나고객'}});fireEvent.click(await screen.findByRole('button',{name:'나고객'}));await screen.findByText('등록된 고객과 연결됨');}
async function start(){renderApp('/claims/new?customerId='+a);await screen.findByDisplayValue('가고객');fireEvent.click(await screen.findByText('계좌번호 직접 기재'));fireEvent.click(await screen.findByRole('button',{name:accountA.bankName}));}
interface SavedBody {
  insuredCustomerId: string;
  insuredName: string;
  values: Record<string, unknown>;
  valuesEnc: string;
  dataKey: { id: string; wraps: { deviceKeyId: string; alg: string; enc: string; wrappedDek: string }[] };
}
async function save(api:ReturnType<typeof fakeApi>){fireEvent.click(screen.getByRole('button',{name:'작성 중으로 저장'}));await waitFor(()=>expect(api.calls.some(x=>x.key==='POST /v1/claims')).toBe(true));return api.calls.find(x=>x.key==='POST /v1/claims')!.body as SavedBody;}

it('계좌를 채운 뒤 피보험자를 바꾸면 이전 고객의 계좌를 비우고 저장한다', async () => {
  const api = routes();
  await start();
  await screen.findByDisplayValue(accountA.bankName);
  await pickB();
  await screen.findByRole('button', { name: accountB.bankName });
  await waitFor(() => expect(screen.queryByDisplayValue(accountA.bankName)).toBeNull());
  expect(screen.queryByDisplayValue(accountA.holderName)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: accountB.bankName }));
  await screen.findByDisplayValue(accountB.bankName);
  const body = await save(api);
  expect(body.insuredCustomerId).toBe(b);
  expect(body.values).toMatchObject({ payout_bank: accountB.bankName, payout_account_holder: accountB.holderName });
  const [json] = await decryptWithDevice(userId, T1, { dataKeyId: body.dataKey.id, ...body.dataKey.wraps[0]! }, [
    { fieldTypeId: ENC_FIELD_TYPE_IDS.claim_values, envelope: body.valuesEnc },
  ]);
  expect(JSON.parse(json!).payout_account_number).toBe(accountB.number);
});

it('처음 지정한 고객 응답이 늦게 와도 그사이 고른 고객의 이름을 덮어쓰지 않는다', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const api = routes({
    ['GET /v1/customers/' + a]: async () => {
      await gate;
      return [200, { id: a, name: '가고객' }];
    },
  });
  renderApp('/claims/new?customerId=' + a);
  await pickB();
  await waitFor(() => expect(api.calls.some((x) => x.key === 'GET /v1/customers/' + a)).toBe(true));
  release();
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByDisplayValue('가고객')).toBeNull();
  const body = await save(api);
  expect(body.insuredCustomerId).toBe(b);
  expect(body.insuredName).toBe('나고객');
});

it('같은 고객의 두 계좌를 차례로 누르면 마지막에 누른 계좌가 남는다', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const sealed = await encryptFieldsForRecipients({ tenantId: T1, generation: 1, recipients: keys() }, [
    {
      fieldTypeId: ENC_FIELD_TYPE_IDS.bank_account,
      plaintext: JSON.stringify({ number: accountA.number, holderName: accountA.holderName }),
    },
  ]);
  const api = routes({
    ['GET /v1/customers/' + a + '/accounts']: () => [
      200,
      { items: [{ ...accountA, encrypted: true, number: null, holderName: null }, accountB] },
    ],
    ['GET /v1/customers/' + a + '/accounts/a1/sensitive']: async () => {
      await gate;
      return [
        200,
        { accountEnc: sealed.envelopes[0], wraps: sealed.dataKey.wraps.map((w) => ({ ...w, dataKeyId: sealed.dataKey.id })) },
      ];
    },
  });
  await start();
  await waitFor(() => expect(api.calls.some((x) => x.key.endsWith('a1/sensitive'))).toBe(true));
  fireEvent.click(await screen.findByRole('button', { name: accountB.bankName }));
  await screen.findByDisplayValue(accountB.bankName);
  release();
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByDisplayValue(accountA.bankName)).toBeNull();
  const body = await save(api);
  expect(body.values.payout_bank).toBe(accountB.bankName);
});
