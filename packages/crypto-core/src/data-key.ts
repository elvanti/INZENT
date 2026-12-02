// DEK(L2, D-013: 쓰기 배치 1회당 1개)와 기기별 래핑(N29 잠정 A: DEK 를 활성 기기 공개키마다 래핑).
// DEK 원문 바이트는 모듈 안 WeakMap 에만 있고 DataKey 객체에는 id 만 있다(로그·직렬화·인스펙터에 안 나옴).
import { ascii, concat, copy, randomBytes, subtle, uuidToBytes, type Bytes } from './bytes.js';
import type { DeviceKeyPair } from './device-key.js';
import { assertNonExtractable, importDevicePublicKey } from './device-key.js';
import { CryptoCoreError } from './errors.js';
import { suiteFor } from './hpke.js';

/** [제안] 쓰기 배치 DEK 하나로 암호화할 수 있는 본문 수 상한. 근거는 README·code/TASK-030.md. */
export const MAX_ENCRYPTIONS_PER_DEK = 4096;

const DEK_LEN = 32;

export interface DataKey {
  /** app.data_key.id (uuid 문자열). */
  readonly id: string;
}

interface DekState {
  readonly raw: Bytes;
  readonly aes: CryptoKey;
  /** createDataKey 로 만든 쓰기 배치 DEK 만 true. 언래핑한 DEK 는 읽기·재래핑 전용. */
  readonly writable: boolean;
  uses: number;
}
const states = new WeakMap<DataKey, DekState>();
const disposed = new WeakSet<DataKey>();

/** 패키지 내부 전용(index 에서 내보내지 않음). */
export function dekState(dek: DataKey): DekState {
  const s = states.get(dek);
  if (!s) throw new CryptoCoreError(disposed.has(dek) ? 'DEK_DISPOSED' : 'INVALID_INPUT');
  return s;
}

/**
 * DEK 폐기(D-024 메모리 DEK 캐시 폐기용). 모듈이 가진 원문 바이트를 0으로 채우고 참조를 지운다.
 * 이후 이 DataKey 로 암호화·복호화·래핑하면 DEK_DISPOSED. 이미 폐기한 DEK 에 다시 불러도 오류 없음.
 * 한계: WebCrypto 내부의 AES CryptoKey 사본과 @hpke/core 가 seal 중 만든 임시 버퍼는 JS 에서 지울 수 없다(참조 해제 → GC).
 */
export function disposeDataKey(dek: DataKey): void {
  const s = states.get(dek);
  if (s) {
    s.raw.fill(0);
    states.delete(dek);
    disposed.add(dek);
  }
}

async function makeDataKey(id: string, raw: Bytes, writable: boolean): Promise<DataKey> {
  uuidToBytes(id);
  const aes = await subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  const dek: DataKey = Object.freeze({ id: id.toLowerCase() });
  states.set(dek, { raw, aes, writable, uses: 0 });
  return dek;
}

/** 쓰기 배치용 새 DEK(AES-256-GCM). id 는 호출자가 정한다(schema: 클라이언트 UUIDv7 가능). */
export function createDataKey(id: string): Promise<DataKey> {
  return makeDataKey(id, randomBytes(DEK_LEN), true);
}

/** data_key_wrap 행의 암호 부분(schema §1-1: alg + enc + wrapped_dek). */
export interface WrappedDek {
  readonly alg: string;
  /** HPKE 캡슐화 값(임시 공개키, P-256 65B). */
  readonly enc: Uint8Array;
  readonly wrappedDek: Uint8Array;
}

export interface WrapRecipient {
  readonly deviceKeyId: string;
  /** device_key.alg */
  readonly alg: string;
  /** device_key.public_key (raw) */
  readonly publicKey: Uint8Array;
}

export interface UnwrapDevice {
  readonly deviceKeyId: string;
  readonly keyPair: DeviceKeyPair;
}

// HPKE info 와 AAD 에 같은 값을 쓴다: "bzw1" | tenant_id | data_key_id | device_key_id (schema §3-2 data_key_wrap 주석 [제안]).
const wrapContext = (tenantId: string, dataKeyId: string, deviceKeyId: string): Bytes =>
  concat(ascii('bzw1'), uuidToBytes(tenantId), uuidToBytes(dataKeyId), uuidToBytes(deviceKeyId));

export async function wrapDek(dek: DataKey, recipient: WrapRecipient, ctx: { tenantId: string }): Promise<WrappedDek> {
  // 기다리는 사이 disposeDataKey 가 원문을 0으로 채워도 0바이트 키를 감싸지 않게 시작할 때 복사해 두고 끝나면 지운다
  const raw = new Uint8Array(dekState(dek).raw);
  try {
    const suite = suiteFor(recipient.alg);
    const recipientPublicKey = await importDevicePublicKey(recipient.alg, recipient.publicKey);
    const info = wrapContext(ctx.tenantId, dek.id, recipient.deviceKeyId);
    const { ct, enc } = await suite.seal({ recipientPublicKey, info }, raw, info);
    return { alg: recipient.alg, enc: new Uint8Array(enc), wrappedDek: new Uint8Array(ct) };
  } finally {
    raw.fill(0);
  }
}

export async function unwrapDek(
  wrapped: WrappedDek,
  device: UnwrapDevice,
  ctx: { tenantId: string; dataKeyId: string },
): Promise<DataKey> {
  const suite = suiteFor(wrapped.alg);
  if (wrapped.alg !== device.keyPair.alg) throw new CryptoCoreError('CONTEXT_MISMATCH');
  assertNonExtractable(device.keyPair);
  const info = wrapContext(ctx.tenantId, ctx.dataKeyId, device.deviceKeyId);
  let raw: Bytes;
  try {
    const pt = await suite.open(
      {
        recipientKey: { privateKey: device.keyPair.privateKey, publicKey: device.keyPair.publicKey },
        enc: copy(wrapped.enc),
        info,
      },
      copy(wrapped.wrappedDek),
      info,
    );
    raw = new Uint8Array(pt);
  } catch {
    throw new CryptoCoreError('UNWRAP_FAILED');
  }
  if (raw.length !== DEK_LEN) throw new CryptoCoreError('UNWRAP_FAILED');
  return makeDataKey(ctx.dataKeyId, raw, false);
}

/** 기기 추가(scope-draft §5 (f)): 내 기기 래핑본을 풀어 새 기기 공개키로 다시 래핑. 본문은 건드리지 않는다. */
export async function rewrapDek(
  wrapped: WrappedDek,
  device: UnwrapDevice,
  ctx: { tenantId: string; dataKeyId: string },
  recipient: WrapRecipient,
): Promise<WrappedDek> {
  const dek = await unwrapDek(wrapped, device, ctx);
  try {
    return await wrapDek(dek, recipient, ctx);
  } finally {
    disposeDataKey(dek);
  }
}
