// 기기 추가(D-053 T1-3, FN-056·N29 A)의 암호 부분. 서버 API 모양(base64url 문자열)에 맞춘 얇은 도우미이고 UI·store 비의존이다.
// - 새 기기(요청 측): 키쌍(extractable:false) 생성 → 서버 등록 → 이 기기 키스토어의 **대기 행**에 저장(사용 중 키 슬롯은 건드리지 않는다,
//   검토 M1). 개인키·CryptoKey는 이 모듈 밖으로 나가지 않는다.
// - 승인 기기: 코드 대조 응답(재개는 재봉인 GET)의 소지 증명 challenge를 열어 approverProof를 만들고(연 뒤 DEK 즉시 폐기), 자기 앞
//   래핑본을 풀어 새 기기 공개키로 다시 래핑한다. 평문 DEK는 함수 안에서만 쓰고 disposeDataKey로 폐기한다.
// - 남는 기기: active 기기 폐기 challenge를 열어 proof를 만든다(T1-4 H1, 같은 봉인 방식·다른 문맥).
// - 증인 기기(D-055·D053-M3a): 증인 challenge를 열고, 승인 기기가 열 수 없다고 한 키를 자기 래핑본으로 열어 보고, 열리는 키는 사람이
//   지문을 대조한 새 기기 공개키로 다시 래핑한다(rewrapForNewDevice 재사용).
// 새 암호 원시 함수는 만들지 않는다(crypto-core 공개 API만). 페이지 단위 재래핑 반복·재개는 ./rewrap.ts, 공개 면은 ./index.ts.
import {
  CryptoCoreError,
  decryptField,
  disposeDataKey,
  exportDevicePublicKey,
  unwrapDek,
  wrapDek,
} from '@bozone/crypto-core';
import { keystore, sha256Hex, WRAP_ALG_P256 } from '..';

/** 소지 증명 봉투의 필드 유형 id(서버 APPROVER_CHALLENGE_FIELD_TYPE과 같다. 실제 민감 필드 id 범위 밖) */
export const APPROVER_CHALLENGE_FIELD_TYPE = 255;
/** 폐기 소지 증명 봉투의 필드 유형 id(서버 REVOKE_CHALLENGE_FIELD_TYPE과 같다) */
export const REVOKE_CHALLENGE_FIELD_TYPE = 254;
/** 증인 소지 증명 봉투의 필드 유형 id(서버 WITNESS_CHALLENGE_FIELD_TYPE과 같다. 승인 255와 문맥 분리, D-055 재검토 I1) */
export const WITNESS_CHALLENGE_FIELD_TYPE = 253;
const PROOF_LEN = 32;

/** 공개키(base64url, P-256 비압축 65바이트)의 SHA-256 소문자 hex 64자. 서버 fingerprint와 같은 정의 */
export async function fingerprintOf(publicKey: string): Promise<string> {
  return sha256Hex(fromB64url(publicKey));
}

export interface LocalKeys {
  /** 사용 중 키 슬롯(서버에서 active일 수도, 폐기됐을 수도 있다) */
  main: { deviceId: string } | null;
  /** 기기 추가 요청 중인 대기 키 */
  pending: { deviceId: string; enrollmentId: string; expiresAt: string; fingerprint: string } | null;
}

/** 이 브라우저에 저장된 그 사용자의 키(사용 중 슬롯·대기 행). 대기 키는 지문까지(새로고침 뒤 새 기기 화면이 다시 보여 준다) */
export async function localKeys(userId: string): Promise<LocalKeys> {
  const [m, p] = await Promise.all([keystore.load(userId), keystore.loadPending(userId)]);
  return {
    main: m ? { deviceId: m.deviceId } : null,
    pending: p
      ? {
          deviceId: p.deviceId,
          enrollmentId: p.enrollmentId,
          expiresAt: p.expiresAt,
          fingerprint: await sha256Hex(await exportDevicePublicKey(p.keyPair)),
        }
      : null,
  };
}

export interface EnrollRequestBody {
  publicKey: string;
  alg: typeof WRAP_ALG_P256;
}

/**
 * 새 기기(요청 측): 새 키쌍 생성 → send(공개키)로 서버에 pending 등록 → 응답 지문이 이 키의 지문과 같을 때만 대기 행에 저장.
 * 등록이 실패·취소·만료되면 같은 공개키로는 다시 요청할 수 없으므로(전역 UNIQUE) 다시 요청할 때마다 새 키쌍을 만든다.
 * 이전 대기 키만 바뀐다. 사용 중 키 슬롯은 서버 활성화 확인 뒤 keystore.promotePending으로만 바뀐다.
 */
export async function enrollThisDevice<
  R extends { deviceId: string; enrollmentId: string; fingerprint: string; expiresAt: string },
>(userId: string, send: (body: EnrollRequestBody) => Promise<R>): Promise<R> {
  const { keyPair, publicKey } = await keystore.generate();
  const mine = await fingerprintOf(publicKey);
  const r = await send({ publicKey, alg: WRAP_ALG_P256 });
  if (r.fingerprint.toLowerCase() !== mine)
    throw new Error('서버가 돌려준 지문이 이 기기의 키와 다릅니다. 등록을 중단합니다. 다시 요청해 주세요.');
  await keystore.savePending({
    userId,
    deviceId: r.deviceId,
    enrollmentId: r.enrollmentId,
    alg: WRAP_ALG_P256,
    keyPair,
    expiresAt: r.expiresAt,
  });
  return r;
}

export interface ApproverChallenge {
  dataKeyId: string;
  alg: string;
  enc: string;
  wrappedDek: string;
  envelope: string;
}

/**
 * 승인 기기: 코드 대조 응답(또는 재봉인 GET)의 approverChallenge를 이 기기 개인키로 연다 → approverProof(base64url 43자).
 * 문맥의 tenantId 자리는 enrollmentId(서버 봉인과 같다). 임시 DEK는 연 직후 폐기하고, 연 바이트도 인코딩 뒤 0으로 지운다.
 * 이 기기 키로 열 수 없으면(세션 기기와 다른 키 등) 오류 — 서버는 틀린 증명을 받으면 등록을 끝내므로 보내지 않는다.
 */
export function openApproverChallenge(userId: string, enrollmentId: string, ch: ApproverChallenge): Promise<string> {
  return openSealed(
    userId,
    enrollmentId,
    APPROVER_CHALLENGE_FIELD_TYPE,
    ch,
    '승인',
    '이 기기의 키로 승인 확인 값을 열 수 없습니다. 이 기기가 로그인한 세션의 기기인지 확인해 주세요.',
  );
}

/**
 * 증인 기기(D-055): 증인 확인 GET의 challenge를 이 기기 개인키로 연다 → 증인 proof(base64url 43자).
 * 문맥은 scope = enrollmentId, 필드 유형 253 — 승인 challenge(255)와 문맥이 겹치지 않는다.
 */
export function openWitnessChallenge(userId: string, enrollmentId: string, ch: ApproverChallenge): Promise<string> {
  return openSealed(
    userId,
    enrollmentId,
    WITNESS_CHALLENGE_FIELD_TYPE,
    ch,
    '증인',
    '이 기기의 키로 증인 확인 값을 열 수 없습니다. 이 브라우저의 기기 키가 지금 세션의 기기인지 확인해 주세요.',
  );
}

/**
 * 기기 폐기(T1-4 H1): 남는 기기(이 세션 기기)가 폐기 challenge를 자기 개인키로 연다 → proof(base64url 43자).
 * 문맥의 tenantId 자리는 폐기 대상 기기 id(호출자가 고른 값, 서버 값이 아님), 필드 유형은 254 — 승인 challenge(등록 id, 255)·실제
 * 민감 필드와 문맥이 겹치지 않아 범용 복호화 오라클이 되지 않는다.
 */
export function openRevokeChallenge(userId: string, targetDeviceId: string, ch: ApproverChallenge): Promise<string> {
  return openSealed(
    userId,
    targetDeviceId,
    REVOKE_CHALLENGE_FIELD_TYPE,
    ch,
    '폐기',
    '이 기기의 키로 폐기 확인 값을 열 수 없습니다. 이 브라우저의 기기 키가 지금 세션의 기기인지 확인해 주세요.',
  );
}

/**
 * 서버가 이 기기 공개키로 봉인한 32바이트(임시 DEK 래핑 + 봉투)를 연다. scope = 문맥 tenantId 자리, fieldTypeId = 용도.
 * 실패를 둘로 나눈다(D-055 재검토 Info Ia): 임시 DEK를 이 기기 키로 못 엶(기기 키 불일치 — 경로별 문구) / 연 DEK로 봉투를 못 엶
 * (봉투 문맥·용도 불일치 — 서버 봉투 이상 신호, 기기 키 문제가 아님). 두 문구 끝에 crypto-core 오류 코드를 붙인다(키 재료·입력값 없음).
 */
async function openSealed(
  userId: string,
  scope: string,
  fieldTypeId: number,
  ch: ApproverChallenge,
  purpose: '승인' | '증인' | '폐기',
  unwrapFailed: string,
): Promise<string> {
  const device = await keystore.forUser(userId).loadDevice();
  let dek;
  try {
    dek = await unwrapDek({ alg: ch.alg, enc: fromB64url(ch.enc), wrappedDek: fromB64url(ch.wrappedDek) }, device, {
      tenantId: scope,
      dataKeyId: ch.dataKeyId,
    });
  } catch (e) {
    if (e instanceof CryptoCoreError) throw new Error(`${unwrapFailed} [${e.code}]`, { cause: e });
    throw e;
  }
  try {
    // 봉투 문맥(필드 유형)이 용도와 다르면 여기서 실패한다(D-055 재검토 I1) — 기기 키는 맞았으므로 다른 문구로
    const c = await decryptField(dek, { tenantId: scope, fieldTypeId }, fromB64url(ch.envelope)).catch((e: unknown) => {
      throw e instanceof CryptoCoreError
        ? new Error(
            `서버가 보낸 ${purpose} 확인 값의 봉투가 이 용도와 맞지 않습니다(기기 키 문제가 아닙니다). 진행하지 말고 처음부터 다시 시도해 주세요. [${e.code}]`,
            { cause: e },
          )
        : e;
    });
    try {
      if (c.length !== PROOF_LEN) throw new Error('확인 값의 형식이 올바르지 않습니다.');
      return b64url(c);
    } finally {
      c.fill(0);
    }
  } finally {
    disposeDataKey(dek);
  }
}

export interface NewDeviceKey {
  id: string;
  alg: string;
  publicKey: string;
}
export interface RewrapItem {
  dataKeyId: string;
  tenantId: string;
  approverWrap: { alg: string; enc: string; wrappedDek: string } | null;
}
export interface RewrapOut {
  dataKeyId: string;
  tenantId: string;
  alg: string;
  enc: string;
  wrappedDek: string;
}

/**
 * 승인 기기: 한 페이지의 DEK를 자기 래핑본으로 풀어 새 기기 공개키로 다시 래핑한다.
 * 이 기기 앞 래핑본이 없거나(approverWrap null) 풀리지 않는 DEK는 unrecoverable로 돌려준다(N1: 이 기기로 옮길 수 없는 키 — 사람 확인 뒤
 * 건너뛰기(복구 불가 표식 + 재입력 표시, D-055)로 처리한다).
 * 새 기기 공개키 쪽 오류(형식 등)는 DEK 문제가 아니므로 그대로 던진다.
 */
export async function rewrapForNewDevice(
  userId: string,
  newDevice: NewDeviceKey,
  items: RewrapItem[],
): Promise<{ wraps: RewrapOut[]; unrecoverable: string[] }> {
  const device = await keystore.forUser(userId).loadDevice();
  const recipient = { deviceKeyId: newDevice.id, alg: newDevice.alg, publicKey: fromB64url(newDevice.publicKey) };
  const wraps: RewrapOut[] = [];
  const unrecoverable: string[] = [];
  for (const it of items) {
    if (!it.approverWrap) {
      unrecoverable.push(it.dataKeyId);
      continue;
    }
    const ctx = { tenantId: it.tenantId, dataKeyId: it.dataKeyId };
    let dek;
    try {
      dek = await unwrapDek(
        {
          alg: it.approverWrap.alg,
          enc: fromB64url(it.approverWrap.enc),
          wrappedDek: fromB64url(it.approverWrap.wrappedDek),
        },
        device,
        ctx,
      );
    } catch (e) {
      if (e instanceof CryptoCoreError) {
        unrecoverable.push(it.dataKeyId);
        continue;
      }
      throw e;
    }
    try {
      const w = await wrapDek(dek, recipient, { tenantId: it.tenantId });
      wraps.push({ ...ctx, alg: w.alg, enc: b64url(w.enc), wrappedDek: b64url(w.wrappedDek) });
    } finally {
      disposeDataKey(dek);
    }
  }
  return { wraps, unrecoverable };
}

/**
 * 증인 기기(D-055): 승인 기기가 열 수 없다고 한 DEK를 이 기기 래핑본으로 열어 본다. 열린 DEK는 즉시 폐기하고 id만 나눠 돌려준다.
 * 열 수 있는 키는 알리지 않는다 — 사람이 새 기기 지문을 대조한 뒤 rewrapForNewDevice로 새 기기에 옮긴다(D053-M3a).
 */
export async function checkUnopenable(
  userId: string,
  items: { dataKeyId: string; tenantId: string; wrap: { alg: string; enc: string; wrappedDek: string } }[],
): Promise<{ unopenable: string[]; openable: string[] }> {
  const device = await keystore.forUser(userId).loadDevice();
  const unopenable: string[] = [];
  const openable: string[] = [];
  for (const it of items) {
    try {
      const dek = await unwrapDek(
        { alg: it.wrap.alg, enc: fromB64url(it.wrap.enc), wrappedDek: fromB64url(it.wrap.wrappedDek) },
        device,
        { tenantId: it.tenantId, dataKeyId: it.dataKeyId },
      );
      disposeDataKey(dek);
      openable.push(it.dataKeyId);
    } catch (e) {
      if (!(e instanceof CryptoCoreError)) throw e;
      unopenable.push(it.dataKeyId);
    }
  }
  return { unopenable, openable };
}

function b64url(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
