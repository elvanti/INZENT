// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { decryptWithDevice, keystore } from '../src/platform/keystore';
import { SignaturePad } from '../src/features/sign/components/SignaturePad';
import { fakeApi, renderApp, signedOut } from './app-harness';

// TASK-075 고객 화면(/sign): 로그인 없이 열람 → 생년월일 확인 → 손글씨 → 이 브라우저에서 설계사 기기 키로 암호화 → 제출
const TOKEN = 'T'.repeat(43);
const TENANT = '11111111-1111-4111-8111-111111111111';
const DEV = '44444444-4444-4444-8444-444444444444';
const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
const opened = (over = {}) => ({ status: 'opened', roles: ['insured'], insuredName: '홍**', insurers: ['가나'], expiresAt: '2026-11-22T00:00:00.000Z', remainingAttempts: 5, verified: false, ...over });

beforeEach(() => {
  signedOut();
  // jsdom에는 캔버스가 없어 그리기·PNG 내보내기만 흉내
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, clearRect() {} } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
    cb(new Blob([PNG], { type: 'image/png' }));
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const draw = (pad: HTMLElement) => {
  fireEvent.pointerDown(pad, { clientX: 5, clientY: 5, pointerId: 1 });
  for (let i = 0; i < 8; i++) fireEvent.pointerMove(pad, { clientX: 10 + i * 5, clientY: 10 + i, pointerId: 1 });
  fireEvent.pointerUp(pad, { pointerId: 1 });
};

describe('/sign', () => {
  it('서명 칸이 사라진 뒤 끝난 PNG 만들기는 넘기지 않는다(다른 링크로 바뀐 경우)', async () => {
    let pending: BlobCallback | undefined;
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb: BlobCallback) => void (pending = cb));
    const onChange = vi.fn();
    const r = render(<SignaturePad label="피보험자" onChange={onChange} />);
    draw(screen.getByRole('img'));
    r.unmount();
    pending!(new Blob([PNG], { type: 'image/png' }));
    await new Promise((res) => setTimeout(res, 20));
    expect(onChange.mock.calls.every(([v]) => v === null)).toBe(true);
  });


  it('토큰은 #fragment에서 읽고 본문으로만 보낸다, 닫힌 링크는 이유 안내', async () => {
    const api = fakeApi({ 'POST /v1/public/sign/open': () => [200, opened({ status: 'revoked' })] });
    renderApp(`/sign#t=${TOKEN}`);
    expect((await screen.findByRole('alert')).textContent).toContain('회수한 링크');
    expect(api.calls[0]!.key).toBe('POST /v1/public/sign/open');
    expect(api.calls[0]!.body).toEqual({ token: TOKEN });
    cleanup();
    renderApp('/sign');
    expect((await screen.findByRole('alert')).textContent).toContain('링크가 올바르지 않습니다');
  });

  it('생년월일 틀리면 남은 기회, 잠기면 안내', async () => {
    let n = 0;
    fakeApi({
      'POST /v1/public/sign/open': () => [200, opened()],
      'POST /v1/public/sign/verify': () => (n++ === 0 ? [200, { ok: false, status: 'opened', remainingAttempts: 4 }] : [200, { ok: false, status: 'locked', remainingAttempts: 0 }]),
    });
    renderApp(`/sign#t=${TOKEN}`);
    fireEvent.change(await screen.findByLabelText(/^생년월일/), { target: { value: '1991-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect((await screen.findByRole('alert')).textContent).toContain('남은 기회 4번');
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect((await screen.findByRole('alert')).textContent).toContain('잠긴 링크');
  });

  // 달력 대신 숫자로 적는다(2026-12-15 사용자 요청): 8자리를 치면 하이픈이 들어가고, 없는 날짜는 확인을 막아 기회를 쓰지 않는다
  it('생년월일은 숫자 8자리로 적는다', async () => {
    const api = fakeApi({
      'POST /v1/public/sign/open': () => [200, opened()],
      'POST /v1/public/sign/verify': () => [200, { ok: false, status: 'opened', remainingAttempts: 4 }],
    });
    renderApp(`/sign#t=${TOKEN}`);
    const input = (await screen.findByLabelText(/^생년월일/)) as HTMLInputElement;
    expect(input.type).toBe('text');
    const ok = screen.getByRole('button', { name: '확인' }) as HTMLButtonElement;
    fireEvent.change(input, { target: { value: '19901345' } });
    expect(input.value).toBe('1990-13-45');
    expect(ok.disabled).toBe(true);
    fireEvent.change(input, { target: { value: '19900704' } });
    expect(input.value).toBe('1990-07-04');
    fireEvent.click(ok);
    await screen.findByRole('alert');
    expect(api.calls.find((c) => c.key === 'POST /v1/public/sign/verify')!.body).toMatchObject({ birthDate: '1990-07-04' });
  });

  it('확인 → 이름·서명 → 설계사 기기 키로 암호화 제출(본문에 PNG 원본 없음) → 설계사 키로 풀면 원본', async () => {
    const { keyPair, publicKey } = await keystore.generate();
    await keystore.save({ userId: 'planner', deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
    const api = fakeApi({
      'POST /v1/public/sign/open': () => [200, opened()],
      'POST /v1/public/sign/verify': () => [200, { ok: true, status: 'opened', remainingAttempts: 5 }],
      'POST /v1/public/sign/keys': () => [200, { tenantId: TENANT, generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }],
      'POST /v1/public/sign/submit': () => [200, { claimStatus: 'signed', signedRoles: ['insured'] }],
    });
    renderApp(`/sign#t=${TOKEN}`);
    fireEvent.change(await screen.findByLabelText(/^생년월일/), { target: { value: '1990-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    const submit = (await screen.findByRole('button', { name: '서명 제출' })) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^피보험자 이름/), { target: { value: '홍길동' } });
    draw(screen.getByRole('img', { name: /피보험자 서명 칸/ }));
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    expect((await screen.findByRole('status')).textContent).toContain('서명을 제출했습니다');
    const body = api.calls.find((c) => c.key === 'POST /v1/public/sign/submit')!.body as {
      token: string;
      dataKey: { id: string; wraps: { alg: string; enc: string; wrappedDek: string }[] };
      signatures: { role: string; signerName: string; previewSha256: string; image: string; sizeBytes: number }[];
    };
    expect(body.token).toBe(TOKEN);
    expect(body.signatures[0]).toMatchObject({ role: 'insured', signerName: '홍길동', sizeBytes: PNG.length });
    expect(body.signatures[0]!.previewSha256).toMatch(/^[0-9a-f]{64}$/);
    const w = body.dataKey.wraps[0]!;
    const [back] = await decryptWithDevice('planner', TENANT, { dataKeyId: body.dataKey.id, ...w }, [{ fieldTypeId: 7, envelope: body.signatures[0]!.image }]);
    expect(back).toBe(new TextDecoder().decode(PNG));
  });
});
