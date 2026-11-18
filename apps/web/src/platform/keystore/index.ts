// 암호 모듈 경계(TASK-031). 키 생성·보관·암복호화는 전부 이 진입점 뒤에 둔다.
// 앱의 다른 코드는 이 파일만 import 하고, WebCrypto(crypto.subtle) 등을 직접 쓰지 않는다(eslint 로 강제).
// - 기기 키쌍은 extractable:false CryptoKey로 만들어 IndexedDB에 CryptoKey 그대로(structured clone) 보관한다. 개인키 바이트는 어디에도 없다.
// - 한 브라우저에 여러 계정이 로그인할 수 있으므로 사용자 id별로 한 행.
// - 저장소 영속 요청(navigator.storage.persist)을 해 두되, 브라우저가 지우면 이 기기 키는 잃는다(복구는 N29·N31 결정 후 기기 승인·분실 선언).
import {
  createDataKey,
  createFieldCrypto,
  decryptField,
  disposeDataKey,
  encryptField,
  exportDevicePublicKey,
  generateDeviceKeyPair,
  readEnvelopeHeader,
  unwrapDek,
  uuidV7,
  wrapDek,
  WRAP_ALG_P256,
  type DeviceKeyPair,
  type DeviceKeystore,
} from '@bozone/crypto-core';

export { WRAP_ALG_P256 };
const DB_NAME = 'bozone-keystore';
const STORE = 'device';

export interface StoredDevice {
  userId: string;
  deviceId: string;
  alg: string;
  keyPair: DeviceKeyPair;
  createdAt: string;
}

function idb(): IDBFactory {
  if (typeof indexedDB === 'undefined')
    throw new Error('이 브라우저는 IndexedDB를 쓸 수 없어 기기 키를 보관할 수 없습니다.');
  return indexedDB;
}
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = idb().open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'userId' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export const keystore = {
  async load(userId: string): Promise<StoredDevice | null> {
    const row = (await tx('readonly', (s) => s.get(userId))) as StoredDevice | undefined;
    if (!row) return null;
    // 저장본이 실수로 extractable이면 쓰지 않는다(crypto-core도 거부하지만 여기서 먼저 막는다)
    if (row.keyPair.privateKey.extractable !== false) throw new Error('저장된 기기 키 형식이 올바르지 않습니다.');
    return row;
  },
  /** 새 키쌍(아직 저장 안 함)과 서버 등록용 공개키(base64url) */
  async generate(): Promise<{ keyPair: DeviceKeyPair; publicKey: string }> {
    const keyPair = await generateDeviceKeyPair(WRAP_ALG_P256);
    return { keyPair, publicKey: b64url(await exportDevicePublicKey(keyPair)) };
  },
  async save(d: Omit<StoredDevice, 'createdAt'>): Promise<void> {
    await tx('readwrite', (s) => s.put({ ...d, createdAt: new Date().toISOString() }));
    // 영속 저장 요청(거절돼도 진행 — 결과는 화면에서 안내)
    await navigator.storage?.persist?.().catch(() => false);
  },
  async forget(userId: string): Promise<void> {
    await tx('readwrite', (s) => s.delete(userId));
  },
  async persisted(): Promise<boolean> {
    return (await navigator.storage?.persisted?.().catch(() => false)) ?? false;
  },
  /** crypto-core FieldCrypto에 넘길 키스토어 어댑터 */
  forUser(userId: string): DeviceKeystore {
    return {
      loadDevice: async () => {
        const d = await keystore.load(userId);
        if (!d) throw new Error('이 기기에 키가 없습니다.');
        return { deviceKeyId: d.deviceId, keyPair: d.keyPair };
      },
    };
  },
};

// ───────── 민감 값 암복호화(서버 API 모양에 맞춘 얇은 도우미) ─────────
export interface RecipientKey {
  deviceKeyId: string;
  alg: string;
  publicKey: string;
}
export interface DataKeyBundle {
  id: string;
  generation: number;
  wraps: { deviceKeyId: string; alg: string; enc: string; wrappedDek: string }[];
}
export interface WrapForDevice {
  dataKeyId: string;
  alg: string;
  enc: string;
  wrappedDek: string;
}

/** 새 DEK로 여러 필드를 암호화하고, 받는 쪽 기기 전부에 DEK를 래핑한다(평문은 이 함수 밖으로 나가지 않는다) */
export async function encryptFieldsForRecipients(
  ctx: { tenantId: string; generation: number; recipients: RecipientKey[] },
  fields: { fieldTypeId: number; plaintext: string }[],
): Promise<{ dataKey: DataKeyBundle; envelopes: string[] }> {
  const dek = await createDataKey(uuidV7());
  try {
    const wraps = [];
    for (const r of ctx.recipients) {
      const w = await wrapDek(
        dek,
        { deviceKeyId: r.deviceKeyId, alg: r.alg, publicKey: fromB64url(r.publicKey) },
        { tenantId: ctx.tenantId },
      );
      wraps.push({ deviceKeyId: r.deviceKeyId, alg: w.alg, enc: b64url(w.enc), wrappedDek: b64url(w.wrappedDek) });
    }
    const envelopes = [];
    for (const f of fields)
      envelopes.push(
        b64url(
          await encryptField(
            dek,
            { tenantId: ctx.tenantId, fieldTypeId: f.fieldTypeId },
            new TextEncoder().encode(f.plaintext),
          ),
        ),
      );
    return { dataKey: { id: dek.id, generation: ctx.generation, wraps }, envelopes };
  } finally {
    disposeDataKey(dek);
  }
}

/** 바이트(서명 이미지 등)용: 새 DEK로 각 항목을 암호화하고 받는 기기 전부에 래핑. 고객 비대면 서명처럼 기기 키 없는 쪽도 쓴다 */
export async function encryptBytesForRecipients(
  ctx: { tenantId: string; generation: number; recipients: RecipientKey[] },
  items: { fieldTypeId: number; bytes: Uint8Array }[],
): Promise<{ dataKey: DataKeyBundle; envelopes: string[] }> {
  const dek = await createDataKey(uuidV7());
  try {
    const wraps = [];
    for (const r of ctx.recipients) {
      const w = await wrapDek(
        dek,
        { deviceKeyId: r.deviceKeyId, alg: r.alg, publicKey: fromB64url(r.publicKey) },
        { tenantId: ctx.tenantId },
      );
      wraps.push({ deviceKeyId: r.deviceKeyId, alg: w.alg, enc: b64url(w.enc), wrappedDek: b64url(w.wrappedDek) });
    }
    const envelopes = [];
    for (const it of items)
      envelopes.push(
        b64url(await encryptField(dek, { tenantId: ctx.tenantId, fieldTypeId: it.fieldTypeId }, it.bytes)),
      );
    return { dataKey: { id: dek.id, generation: ctx.generation, wraps }, envelopes };
  } finally {
    disposeDataKey(dek);
  }
}

/** 증빙용 해시(서명 때 보여 준 미리보기 문서의 sha256 hex) */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice().buffer));
  return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** 이 기기 앞 래핑본으로 DEK를 풀어 봉투를 복호화. 평문은 호출자가 메모리에서만 다룬다 */
export async function decryptWithDevice(
  userId: string,
  tenantId: string,
  wrap: WrapForDevice,
  envelopes: { fieldTypeId: number; envelope: string }[],
): Promise<string[]> {
  const d = await keystore.forUser(userId).loadDevice();
  const dek = await unwrapDek(
    { alg: wrap.alg, enc: fromB64url(wrap.enc), wrappedDek: fromB64url(wrap.wrappedDek) },
    d,
    { tenantId, dataKeyId: wrap.dataKeyId },
  );
  try {
    const out = [];
    for (const e of envelopes)
      out.push(
        new TextDecoder().decode(
          await decryptField(dek, { tenantId, fieldTypeId: e.fieldTypeId }, fromB64url(e.envelope)),
        ),
      );
    return out;
  } finally {
    disposeDataKey(dek);
  }
}

/** 여러 래핑본 중 봉투 헤더의 DEK id에 맞는 것으로 각각 복호화(한 행의 여러 필드가 같은 DEK를 쓰는 게 보통) */
export async function decryptEnvelopes(
  userId: string,
  tenantId: string,
  wraps: WrapForDevice[],
  items: { fieldTypeId: number; envelope: string }[],
): Promise<string[]> {
  const out: string[] = [];
  for (const it of items) {
    const dekId = readEnvelopeHeader(fromB64url(it.envelope)).dekId;
    const w = wraps.find((x) => x.dataKeyId.toLowerCase() === dekId);
    if (!w) throw new Error('이 기기로 풀 수 있는 키가 없습니다.');
    out.push((await decryptWithDevice(userId, tenantId, w, [it]))[0]!);
  }
  return out;
}

/** base64url 봉투 → 바이트(암호문 업로드용) */
export const envelopeBytes = (b64: string): Uint8Array => fromB64url(b64);

export { createFieldCrypto };

function b64url(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
