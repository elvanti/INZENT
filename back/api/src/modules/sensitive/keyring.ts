// 테넌트 DEK·색인 키 서비스(D-060 ②, SE-03). KEK 공급자(adapters/kms)로 래핑한 키를 저장소에 두고, 푼 키는 메모리 캐시에만 둔다.
// - DEK 선택은 요청 테넌트가 아니라 봉투 헤더의 dek_id 로 찾은 키 행의 tenant_id 로 한다. 세션 테넌트와 다르면 KEK 를 부르기 전에
//   TENANT_MISMATCH 로 거부한다(호출자가 감사한다). KEK 문맥 {tenant_id, dek_id, purpose} 검사와 이중이다(반박 M1-2).
// - 캐시: TTL 5분·최대 개수, Buffer 로 두고 만료·축출·evict·close 때 0으로 채운다.
// - 키는 with* 콜백 안에서만 빌려준다(리뷰 M1). 콜백이 도는 동안(await 포함) 참조를 세고, 그동안 만료·축출·evict 되면 캐시에서만 빼고
//   0 채움은 마지막 사용이 끝날 때 한다. 빌려줄 때 키가 전부 0이면 KEY_ZEROED 로 거부한다(0 키 암호화 방어).
// 저장소 DB 구현은 key-store.ts(SE-06), 데이터 경로 연결은 service.ts.
import { randomUUID } from 'node:crypto';
import { readEnvelopeHeader } from '@bozone/crypto-core';
import type { KekContext, KekProvider, TenantKeyPurpose } from '@bozone/shared';

/** data_key 테넌트 키 행(scope='tenant')에서 keyring 이 쓰는 열 */
export interface TenantKeyRecord {
  readonly id: string;
  readonly tenantId: string;
  readonly purpose: TenantKeyPurpose;
  /** data_key.wrapped_kek */
  readonly wrapped: Uint8Array;
}

export interface TenantKeyStore {
  findActive(tenantId: string, purpose: TenantKeyPurpose): Promise<TenantKeyRecord | null>;
  /** sessionTenantId: 저장소가 테넌트 격리(RLS) 아래에서 찾도록 넘긴다. 다른 테넌트 행이면 null 또는 그 행(keyring 이 다시 거부) */
  findById(sessionTenantId: string, id: string): Promise<TenantKeyRecord | null>;
  /** active 가 없을 때만 넣는다. 이미 있으면(동시 생성 경합에서 진 경우 포함) 그 행을 돌려준다(schema §11-1 tenant_key_ensure) */
  ensureActive(rec: TenantKeyRecord): Promise<TenantKeyRecord>;
}

export type KeyringErrorCode = 'KEY_NOT_FOUND' | 'TENANT_MISMATCH' | 'PURPOSE_MISMATCH' | 'KEY_ZEROED';

/** 메시지에는 코드만 둔다(키 id·테넌트 id·키 값 없음) */
export class KeyringError extends Error {
  override name = 'KeyringError';
  constructor(readonly code: KeyringErrorCode) {
    super(code);
  }
}

export interface TenantKey {
  readonly id: string;
  /** 캐시가 가진 버퍼다. with* 콜백이 끝나면(반환·예외) 쓰지 않는다 — 그 뒤 0으로 채워질 수 있다. 보관·복사 금지 */
  readonly key: Buffer;
}

export interface KeyringOptions {
  /** 기본 5분(D-060 ②) */
  ttlMs?: number;
  /** [제안] 기본 1000. 넘치면 가장 오래 넣은 것부터 0으로 채워 버린다 */
  maxEntries?: number;
  /** 만료 항목을 지우는 주기. 기본 60초 */
  sweepMs?: number;
  now?: () => number;
}

interface Entry {
  readonly id: string;
  readonly tenantId: string;
  readonly purpose: TenantKeyPurpose;
  readonly key: Buffer;
  readonly expiresAt: number;
  /** with* 콜백에 빌려준 수 */
  refs: number;
  /** 캐시에서 빠졌다(만료·축출·evict). refs 가 0 이 되면 0으로 채운다 */
  dead: boolean;
}

const lower = (s: string) => s.toLowerCase();

export class TenantKeyring {
  // ES private: 키링 객체가 로그·직렬화에 실려도 캐시가 나오지 않게(리뷰 L1)
  readonly #cache = new Map<string, Entry>();
  readonly #ttlMs: number;
  readonly #maxEntries: number;
  readonly #now: () => number;
  readonly #timer: NodeJS.Timeout;
  /** close() 뒤: 늦게 끝난 해제가 캐시를 다시 채우지 않게(타이머가 멈춰 아무도 지우지 않는다) */
  #closed = false;

  constructor(
    private readonly kek: KekProvider,
    private readonly store: TenantKeyStore,
    o: KeyringOptions = {},
  ) {
    this.#ttlMs = o.ttlMs ?? 5 * 60_000;
    this.#maxEntries = o.maxEntries ?? 1000;
    this.#now = o.now ?? Date.now;
    this.#timer = setInterval(() => this.#sweep(), o.sweepMs ?? 60_000);
    this.#timer.unref();
  }

  /** 테넌트의 현재 쓰기 키를 fn 에 빌려준다. 없으면 만들어 래핑본을 저장한다 */
  withActiveKey<T>(tenantId: string, purpose: TenantKeyPurpose, fn: (k: TenantKey) => T | Promise<T>): Promise<T> {
    return this.#use(this.#active(tenantId, purpose), fn);
  }

  /** 키 id 로 키를 빌려준다. 행의 테넌트가 세션 테넌트와 다르면 KEK 를 부르기 전에 거부한다 */
  withKeyById<T>(
    sessionTenantId: string,
    keyId: string,
    purpose: TenantKeyPurpose,
    fn: (k: TenantKey) => T | Promise<T>,
  ): Promise<T> {
    return this.#use(this.#byId(sessionTenantId, keyId, purpose), fn);
  }

  /** 봉투(app.enc_blob) 헤더의 dek_id 로 DEK 를 고른다(AAD 기반 선택) */
  withKeyForEnvelope<T>(
    sessionTenantId: string,
    envelope: Uint8Array,
    fn: (k: TenantKey) => T | Promise<T>,
  ): Promise<T> {
    return this.withKeyById(sessionTenantId, readEnvelopeHeader(envelope).dekId, 'tenant_dek', fn);
  }

  /** 캐시를 비운다(사용 중인 키는 끝난 뒤 0 채움). tenantId 를 주면 그 테넌트만(키 회전·파기). 없으면 전부(KEK 회전) */
  evict(tenantId?: string): void {
    const t = tenantId && lower(tenantId);
    for (const e of this.#cache.values()) if (!t || e.tenantId === t) this.#drop(e);
  }

  /** 종료: 캐시를 0으로 채우고 타이머를 멈춘다 */
  close(): void {
    this.#closed = true;
    clearInterval(this.#timer);
    this.evict();
  }

  /** 빌려준 항목(refs 가 이미 올라 있음)을 fn 에 넘기고 끝나면 돌려받는다 */
  async #use<T>(acquired: Promise<Entry>, fn: (k: TenantKey) => T | Promise<T>): Promise<T> {
    const e = await acquired;
    try {
      if (e.key.every((x) => x === 0)) throw new KeyringError('KEY_ZEROED');
      return await fn({ id: e.id, key: e.key });
    } finally {
      e.refs--;
      if (e.dead && e.refs === 0) e.key.fill(0);
    }
  }

  async #active(tenantId: string, purpose: TenantKeyPurpose): Promise<Entry> {
    const found = await this.store.findActive(tenantId, purpose);
    if (found) return this.#byId(tenantId, found.id, purpose);
    const ctx: KekContext = { tenantId: lower(tenantId), dekId: randomUUID(), purpose };
    const g = await this.kek.generateDataKey(ctx);
    let saved: TenantKeyRecord;
    try {
      saved = await this.store.ensureActive({ id: ctx.dekId, tenantId: ctx.tenantId, purpose, wrapped: g.wrapped });
    } catch (err) {
      g.plaintext.fill(0); // 리뷰 L3
      throw err;
    }
    if (saved.id !== ctx.dekId) {
      // 경합에서 졌다: 내가 만든 키는 버리고 이긴 쪽을 쓴다
      g.plaintext.fill(0);
      return this.#byId(tenantId, saved.id, purpose);
    }
    return this.#put(ctx, Buffer.from(g.plaintext.buffer, g.plaintext.byteOffset, g.plaintext.byteLength));
  }

  async #byId(sessionTenantId: string, keyId: string, purpose: TenantKeyPurpose): Promise<Entry> {
    this.#sweep();
    const id = lower(keyId);
    const hit = this.#cache.get(id);
    if (hit) {
      this.#check(hit, sessionTenantId, purpose);
      hit.refs++;
      return hit;
    }
    const rec = await this.store.findById(sessionTenantId, id);
    if (!rec) throw new KeyringError('KEY_NOT_FOUND');
    this.#check(rec, sessionTenantId, purpose);
    // 문맥은 행 값으로 만든다: 래핑본을 다른 테넌트·용도 행에 옮겨 넣으면 KEK 가 거부한다
    const ctx: KekContext = { tenantId: lower(rec.tenantId), dekId: id, purpose: rec.purpose };
    const pt = await this.kek.unwrap(ctx, rec.wrapped);
    return this.#put(ctx, Buffer.from(pt.buffer, pt.byteOffset, pt.byteLength));
  }

  #check(e: { tenantId: string; purpose: TenantKeyPurpose }, sessionTenantId: string, purpose: TenantKeyPurpose) {
    if (lower(e.tenantId) !== lower(sessionTenantId)) throw new KeyringError('TENANT_MISMATCH');
    if (e.purpose !== purpose) throw new KeyringError('PURPOSE_MISMATCH');
  }

  /** 넣고 빌려준다(refs 1). 같은 id 가 이미 있으면(동시 해제) 새 것을 0으로 채우고 기존 것을 빌려준다 */
  #put(ctx: KekContext, key: Buffer): Entry {
    const old = this.#cache.get(ctx.dekId);
    // 만료된 기존 항목은 빌려주지 않는다(다음 청소 전이라도) — 새 해제본으로 바꾼다
    if (old && old.expiresAt <= this.#now()) this.#drop(old);
    else if (old) {
      key.fill(0);
      old.refs++;
      return old;
    }
    if (this.#closed) {
      // 닫힌 뒤 끝난 해제: 이번 사용에만 빌려주고 캐시에 넣지 않는다(돌려받으면 0 채움)
      return { id: ctx.dekId, tenantId: ctx.tenantId, purpose: ctx.purpose, key, expiresAt: 0, refs: 1, dead: true };
    }
    while (this.#cache.size >= this.#maxEntries) this.#drop(this.#cache.values().next().value as Entry);
    const e: Entry = {
      id: ctx.dekId,
      tenantId: ctx.tenantId,
      purpose: ctx.purpose,
      key,
      expiresAt: this.#now() + this.#ttlMs,
      refs: 1,
      dead: false,
    };
    this.#cache.set(e.id, e);
    return e;
  }

  #sweep(): void {
    const t = this.#now();
    for (const e of this.#cache.values()) if (e.expiresAt <= t) this.#drop(e);
  }

  #drop(e: Entry): void {
    this.#cache.delete(e.id);
    e.dead = true;
    if (e.refs === 0) e.key.fill(0);
  }
}
