// 암호 모듈 경계(TASK-031). 키 생성·보관·암복호화는 전부 이 진입점 뒤에 둔다.
// 앱의 다른 코드는 이 파일만 import 하고, WebCrypto(crypto.subtle) 등을 직접 쓰지 않는다(eslint 로 강제).
// - 기기 키쌍은 extractable:false CryptoKey로 만들어 IndexedDB에 CryptoKey 그대로(structured clone) 보관한다. 개인키 바이트는 어디에도 없다.
// - 한 브라우저에 여러 계정이 로그인할 수 있으므로 사용자 id별로 한 행(사용 중 키 슬롯).
// - 기기 추가 요청(D-053 T1-3) 중인 새 키는 별도 행(`pending:<userId>`)에 둔다. 사용 중 키 슬롯은 서버가 활성화를 확인한 뒤
//   promotePending(비교 후 교체, 한 트랜잭션)으로만 바뀌고, 요청·취소·만료는 대기 행만 건드린다(검토 M1). 로그인 때 기기 연결(load)은
//   사용 중 키 슬롯만 보므로 대기 키로 /use를 부르지 않는다(검토 L3).
// - 승인 기기가 지문을 확인한 등록은 `approval:<userId>:<enrollmentId>` 행에 공개값(새 기기 id·지문)만 남긴다(재개 때 자동 대조, 검토 M2).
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

export { WRAP_ALG_P256, uuidV7 };
const DB_NAME = 'bozone-keystore';
const STORE = 'device';

export interface StoredDevice {
  userId: string;
  deviceId: string;
  alg: string;
  keyPair: DeviceKeyPair;
  createdAt: string;
}

/** 기기 추가 요청 중인 새 키(아직 서버 pending). 사용 중 키 슬롯과 다른 행 */
export interface PendingDevice {
  userId: string;
  deviceId: string;
  enrollmentId: string;
  alg: string;
  keyPair: DeviceKeyPair;
  /** 등록 코드 만료(코드 대조 전까지만 의미가 있다) */
  expiresAt: string;
  createdAt: string;
}
interface PendingRow extends Omit<PendingDevice, 'userId'> {
  userId: string; // 행 키 pending:<userId>
  ownerUserId: string;
}
/** 승인 기기가 사람 대조로 확인한 새 기기(공개값만) */
export interface ApprovalRecord {
  enrollmentId: string;
  newDeviceId: string;
  fingerprint: string;
  createdAt: string;
}
const pendingKey = (userId: string) => `pending:${userId}`;
const approvalPrefix = (userId: string) => `approval:${userId}:`;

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

/** 한 readwrite 트랜잭션 안에서 여러 요청(비교 후 쓰기). fn이 fail(msg)를 부르면 트랜잭션을 되돌리고 그 오류로 거부한다 */
async function rw(fn: (s: IDBObjectStore, fail: (msg: string) => void) => void): Promise<void> {
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(STORE, 'readwrite');
      let err: Error | null = null;
      t.oncomplete = () => resolve();
      t.onabort = () => reject(err ?? t.error);
      t.onerror = () => reject(err ?? t.error);
      fn(t.objectStore(STORE), (msg) => {
        err = new Error(msg);
        t.abort();
      });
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
  /** 기기 추가 요청 중인 새 키(대기 행). 사용 중 키 슬롯은 건드리지 않는다 */
  async savePending(d: Omit<PendingDevice, 'createdAt'>): Promise<void> {
    const row: PendingRow = {
      ...d,
      userId: pendingKey(d.userId),
      ownerUserId: d.userId,
      createdAt: new Date().toISOString(),
    };
    await tx('readwrite', (s) => s.put(row));
    await navigator.storage?.persist?.().catch(() => false);
  },
  async loadPending(userId: string): Promise<PendingDevice | null> {
    const row = (await tx('readonly', (s) => s.get(pendingKey(userId)))) as PendingRow | undefined;
    if (!row) return null;
    if (row.keyPair.privateKey.extractable !== false) throw new Error('저장된 기기 키 형식이 올바르지 않습니다.');
    const { ownerUserId, ...rest } = row;
    return { ...rest, userId: ownerUserId };
  },
  /** 대기 행 정리(취소·만료·잠김). deviceId를 주면 그 키일 때만 지운다(그 사이 새로 요청한 키를 지우지 않게) */
  async forgetPending(userId: string, deviceId?: string): Promise<void> {
    await rw((s) => {
      const g = s.get(pendingKey(userId));
      g.onsuccess = () => {
        const p = g.result as PendingRow | undefined;
        if (p && (deviceId === undefined || p.deviceId === deviceId)) s.delete(pendingKey(userId));
      };
    });
  },
  /**
   * 서버가 활성화를 확인한 대기 키를 사용 중 키 슬롯으로 올린다(한 트랜잭션). 사용 중 키 슬롯이 호출자가 확인한 값
   * (expectedMainDeviceId: 서버에서 사용 중이 아님을 확인한 옛 키 id, 없으면 null)과 다르면 거부한다 — 살아 있는 키는 덮지 않는다.
   */
  async promotePending(userId: string, deviceId: string, expectedMainDeviceId: string | null): Promise<void> {
    await rw((s, fail) => {
      const gm = s.get(userId);
      gm.onsuccess = () => {
        const main = gm.result as StoredDevice | undefined;
        if ((main?.deviceId ?? null) !== expectedMainDeviceId)
          return fail('이 브라우저의 기기 키가 그 사이 바뀌어 새 키로 바꾸지 않았습니다. 화면을 다시 열어 주세요.');
        const gp = s.get(pendingKey(userId));
        gp.onsuccess = () => {
          const p = gp.result as PendingRow | undefined;
          if (!p || p.deviceId !== deviceId)
            return fail('승인 대기 중인 키를 찾지 못했습니다. 새 기기에서 다시 요청해 주세요.');
          const next: StoredDevice = {
            userId,
            deviceId: p.deviceId,
            alg: p.alg,
            keyPair: p.keyPair,
            createdAt: new Date().toISOString(),
          };
          s.put(next);
          s.delete(pendingKey(userId));
        };
      };
    });
  },
  /** 승인 기기: 사람이 대조한 새 기기 지문(공개값)을 등록별로 남긴다 */
  async saveApproval(userId: string, r: Omit<ApprovalRecord, 'createdAt'>): Promise<void> {
    await tx('readwrite', (s) =>
      s.put({ ...r, userId: `${approvalPrefix(userId)}${r.enrollmentId}`, createdAt: new Date().toISOString() }),
    );
  },
  async loadApproval(userId: string, enrollmentId: string): Promise<ApprovalRecord | null> {
    const row = (await tx('readonly', (s) => s.get(`${approvalPrefix(userId)}${enrollmentId}`))) as
      (ApprovalRecord & { userId: string }) | undefined;
    if (!row) return null;
    return {
      enrollmentId: row.enrollmentId,
      newDeviceId: row.newDeviceId,
      fingerprint: row.fingerprint,
      createdAt: row.createdAt,
    };
  },
  async listApprovals(userId: string): Promise<ApprovalRecord[]> {
    const p = approvalPrefix(userId);
    const rows = (await tx('readonly', (s) => s.getAll(IDBKeyRange.bound(p, `${p}\uffff`)))) as ApprovalRecord[];
    return rows.map((r) => ({
      enrollmentId: r.enrollmentId,
      newDeviceId: r.newDeviceId,
      fingerprint: r.fingerprint,
      createdAt: r.createdAt,
    }));
  },
  async forgetApproval(userId: string, enrollmentId: string): Promise<void> {
    await tx('readwrite', (s) => s.delete(`${approvalPrefix(userId)}${enrollmentId}`));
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

/** base64url 봉투 헤더의 DEK id(소문자). 형식이 틀리면 throw */
export const envelopeDekId = (b64: string): string => readEnvelopeHeader(fromB64url(b64)).dekId;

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
