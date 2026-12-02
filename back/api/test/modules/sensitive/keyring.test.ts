// SE-03 TenantKeyring: 생성·래핑 저장, 캐시(TTL·0 채움·축출·evict·close), 사용 중 축출 지연·0 키 거부(리뷰 M1),
// AAD(봉투 dek_id) 기반 선택과 테넌트 불일치 거부,
// 래핑본을 다른 테넌트 행에 옮겨 넣으면 KEK 문맥 검사로 실패.
import type { KekContext, KekProvider, TenantKeyPurpose } from '@bozone/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalKekProvider } from '../../../src/adapters/kms';
// keyring 은 sensitive 공개 면에 없다(평문 경로 비공개, SE-06 리뷰 M1). 단위 테스트만 내부를 직접 읽는다
// eslint-disable-next-line no-restricted-imports -- 경계 R9 예외: keyring 단위 테스트
import { KeyringError, TenantKeyring, type TenantKeyRecord, type TenantKeyStore } from '../../../src/modules/sensitive/keyring';

const T1 = '0190a000-0000-7000-8000-000000000001';
const T2 = '0190a000-0000-7000-8000-000000000002';

class MemoryStore implements TenantKeyStore {
  readonly rows = new Map<string, TenantKeyRecord>();
  async findActive(tenantId: string, purpose: TenantKeyPurpose) {
    return [...this.rows.values()].find((r) => r.tenantId === tenantId && r.purpose === purpose) ?? null;
  }
  async findById(_tenantId: string, id: string) {
    return this.rows.get(id) ?? null;
  }
  async ensureActive(rec: TenantKeyRecord) {
    const cur = await this.findActive(rec.tenantId, rec.purpose);
    if (cur) return cur;
    this.rows.set(rec.id, rec);
    return rec;
  }
}

/** 로컬 KEK 를 감싸 unwrap 호출 수를 센다 */
function counting(kek: KekProvider) {
  const calls = { unwrap: 0, generate: 0 };
  const p: KekProvider = {
    kind: kek.kind,
    generateDataKey: (c: KekContext) => (calls.generate++, kek.generateDataKey(c)),
    unwrap: (c: KekContext, w: Uint8Array) => (calls.unwrap++, kek.unwrap(c, w)),
  };
  return { calls, p };
}

/** 봉투 헤더만 있는 최소 봉투(schema §1-1): "BZ"|fmt 1|alg 1|field type|dek_id(16)|nonce(12)|tag(16) */
function envelopeFor(dekId: string): Uint8Array {
  return Buffer.concat([
    Buffer.from([0x42, 0x5a, 1, 1, 1]),
    Buffer.from(dekId.replaceAll('-', ''), 'hex'),
    Buffer.alloc(12),
    Buffer.alloc(16),
  ]);
}

let rings: TenantKeyring[] = [];
function setup(o: { maxEntries?: number } = {}) {
  let t = 1_000_000;
  const store = new MemoryStore();
  const { calls, p } = counting(new LocalKekProvider(Buffer.alloc(32, 7)));
  const ring = new TenantKeyring(p, store, { now: () => t, ...o });
  rings.push(ring);
  return { store, calls, ring, advance: (ms: number) => (t += ms) };
}
afterEach(() => {
  for (const r of rings) r.close();
  rings = [];
});

/** 콜백 밖으로 키 버퍼 참조를 꺼낸다(테스트 전용: 0 채움 확인용) */
const grab = (k: { id: string; key: Buffer }) => ({ id: k.id, key: k.key, copy: Buffer.from(k.key) });
const zero = (b: Buffer) => b.every((x) => x === 0);

describe('TenantKeyring', () => {
  it('withActiveKey: 없으면 만들어 래핑본만 저장하고, 다음 호출은 같은 키(캐시)', async () => {
    const { store, calls, ring } = setup();
    const a = await ring.withActiveKey(T1, 'tenant_dek', grab);
    expect(a.key).toHaveLength(32);
    const row = store.rows.get(a.id)!;
    expect(row).toMatchObject({ tenantId: T1, purpose: 'tenant_dek' });
    expect(Buffer.from(row.wrapped).includes(a.copy)).toBe(false);
    const b = await ring.withActiveKey(T1, 'tenant_dek', grab);
    expect(b.id).toBe(a.id);
    expect(b.copy).toEqual(a.copy);
    expect(calls).toEqual({ generate: 1, unwrap: 0 });
    // 색인 키는 용도가 달라 별도 키
    const idx = await ring.withActiveKey(T1, 'tenant_index', grab);
    expect(idx.id).not.toBe(a.id);
  });

  it('생성 경합에서 지면 내 키를 버리고 이긴 쪽 키를 푼다', async () => {
    const { store, ring } = setup();
    const other = setup();
    const winner = await other.ring.withActiveKey(T1, 'tenant_dek', grab);
    const winnerRow = other.store.rows.get(winner.id)!;
    store.findActive = async () => null;
    store.ensureActive = async () => winnerRow;
    store.findById = async (_t, id) => (id === winner.id ? winnerRow : null);
    const got = await ring.withActiveKey(T1, 'tenant_dek', grab);
    expect(got.id).toBe(winner.id);
    expect(got.copy).toEqual(winner.copy);
  });

  it('ensureActive 가 실패하면 만든 평문을 0으로 채운다(L3)', async () => {
    const plain = new Uint8Array(32).fill(5);
    const kek: KekProvider = {
      kind: 'local',
      generateDataKey: async () => ({ plaintext: plain, wrapped: Uint8Array.of(1) }),
      unwrap: async () => new Uint8Array(32),
    };
    const store = new MemoryStore();
    store.ensureActive = async () => {
      throw new Error('db down');
    };
    const ring = new TenantKeyring(kek, store);
    rings.push(ring);
    await expect(ring.withActiveKey(T1, 'tenant_dek', grab)).rejects.toThrow('db down');
    expect(plain.every((x) => x === 0)).toBe(true);
  });

  it('캐시 TTL 5분: 만료되면 버퍼를 0으로 채우고 다시 KEK 로 푼다', async () => {
    const { calls, ring, advance } = setup();
    const a = await ring.withActiveKey(T1, 'tenant_dek', grab);
    advance(5 * 60_000 - 1);
    await ring.withKeyById(T1, a.id, 'tenant_dek', grab);
    expect(calls.unwrap).toBe(0);
    advance(1);
    const again = await ring.withKeyById(T1, a.id, 'tenant_dek', grab);
    expect(zero(a.key)).toBe(true);
    expect(again.copy).toEqual(a.copy);
    expect(calls.unwrap).toBe(1);
  });

  it('M1 재현: 콜백이 await 하는 동안 만료·evict·축출이 와도 키는 살아 있고, 끝난 뒤에 0으로 채운다', async () => {
    const { ring, advance } = setup({ maxEntries: 1 });
    const a = await ring.withActiveKey(T1, 'tenant_dek', grab);
    let seen: Buffer | undefined;
    const inUse = ring.withKeyById(T1, a.id, 'tenant_dek', async (k) => {
      seen = k.key;
      await new Promise((r) => setTimeout(r, 1));
      advance(10 * 60_000);
      ring.evict(T1.toUpperCase()); // L6: 대문자 테넌트 id 로도 축출된다
      await ring.withActiveKey(T2, 'tenant_dek', () => undefined); // maxEntries 축출 경로도 함께
      await new Promise((r) => setTimeout(r, 1));
      expect(zero(k.key)).toBe(false);
      return Buffer.from(k.key);
    });
    expect(await inUse).toEqual(a.copy);
    expect(zero(seen!)).toBe(true);
  });

  it('0 키(전부 0)는 빌려주지 않는다: KEY_ZEROED, 콜백 미호출', async () => {
    const kek: KekProvider = {
      kind: 'local',
      generateDataKey: async () => ({ plaintext: new Uint8Array(32), wrapped: Uint8Array.of(1) }),
      unwrap: async () => new Uint8Array(32),
    };
    const ring = new TenantKeyring(kek, new MemoryStore());
    rings.push(ring);
    let called = false;
    await expect(
      ring.withActiveKey(T1, 'tenant_dek', () => {
        called = true;
      }),
    ).rejects.toMatchObject({ code: 'KEY_ZEROED' });
    expect(called).toBe(false);
  });

  it('최대 개수 초과 시 가장 오래된 항목을 0으로 채워 축출한다', async () => {
    const { ring } = setup({ maxEntries: 2 });
    const k1 = await ring.withActiveKey(T1, 'tenant_dek', grab);
    await ring.withActiveKey(T1, 'tenant_index', grab);
    await ring.withActiveKey(T2, 'tenant_dek', grab);
    expect(zero(k1.key)).toBe(true);
  });

  it('evict(테넌트)는 그 테넌트만(대소문자 무관), close 는 전부 0으로 채운다', async () => {
    const { ring } = setup();
    const a = (await ring.withActiveKey(T1, 'tenant_dek', grab)).key;
    const b = (await ring.withActiveKey(T2, 'tenant_dek', grab)).key;
    ring.evict(T1.toUpperCase());
    expect(zero(a)).toBe(true);
    expect(zero(b)).toBe(false);
    ring.close();
    expect(zero(b)).toBe(true);
  });

  it('withKeyForEnvelope: 봉투 dek_id 로 고르고, 행 테넌트 ≠ 세션 테넌트면 KEK 호출 전에 TENANT_MISMATCH', async () => {
    const { calls, ring, store } = setup();
    const a = await ring.withActiveKey(T1, 'tenant_dek', grab);
    ring.evict();
    expect((await ring.withKeyForEnvelope(T1, envelopeFor(a.id), grab)).id).toBe(a.id);
    expect(calls.unwrap).toBe(1);
    await expect(ring.withKeyForEnvelope(T2, envelopeFor(a.id), grab)).rejects.toMatchObject({ code: 'TENANT_MISMATCH' });
    ring.evict();
    await expect(ring.withKeyForEnvelope(T2, envelopeFor(a.id), grab)).rejects.toMatchObject({ code: 'TENANT_MISMATCH' });
    expect(calls.unwrap).toBe(1);
    const idx = await ring.withActiveKey(T1, 'tenant_index', grab);
    await expect(ring.withKeyForEnvelope(T1, envelopeFor(idx.id), grab)).rejects.toMatchObject({
      code: 'PURPOSE_MISMATCH',
    });
    const unknown = '0190a000-0000-7000-8000-00000000ffff';
    const err = await ring.withKeyForEnvelope(T1, envelopeFor(unknown), grab).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KeyringError);
    expect(err).toMatchObject({ code: 'KEY_NOT_FOUND' });
    expect(String(err)).not.toContain(unknown);
    expect(store.rows.size).toBe(2);
  });

  it('래핑본을 다른 테넌트 행에 옮겨 넣으면 KEK 문맥 불일치로 실패한다', async () => {
    const { ring, store } = setup();
    const a = await ring.withActiveKey(T1, 'tenant_dek', grab);
    const b = await ring.withActiveKey(T2, 'tenant_dek', grab);
    ring.evict();
    store.rows.set(b.id, { ...store.rows.get(b.id)!, wrapped: store.rows.get(a.id)!.wrapped });
    await expect(ring.withKeyById(T2, b.id, 'tenant_dek', grab)).rejects.toMatchObject({ code: 'KEK_UNWRAP_FAILED' });
  });

  it('키링·로컬 KEK 객체를 직렬화해도 키가 나오지 않는다(L1)', async () => {
    const { ring } = setup();
    const a = await ring.withActiveKey(T1, 'tenant_dek', grab);
    expect(JSON.stringify(new LocalKekProvider(Buffer.alloc(32, 7)))).toBe('{"kind":"local"}');
    expect(JSON.stringify(ring)).not.toContain([...a.copy].join(','));
  });
});

describe('TenantKeyring: 해제 중 닫힘·만료', () => {
  /** unwrap 을 붙잡아 두는 KEK: release() 를 부를 때까지 끝나지 않는다 */
  function gated() {
    const local = new LocalKekProvider(Buffer.alloc(32, 7));
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const p: KekProvider = {
      kind: local.kind,
      generateDataKey: (c: KekContext) => local.generateDataKey(c),
      unwrap: async (c: KekContext, w: Uint8Array) => {
        await gate;
        return local.unwrap(c, w);
      },
    };
    return { p, release: () => open() };
  }

  it('close() 뒤 끝난 해제는 이번 사용에만 빌려주고 캐시에 남기지 않는다(돌려받으면 0 채움)', async () => {
    const { store, ring: first } = setup();
    const id = (await first.withActiveKey(T1, 'tenant_dek', grab)).id;
    const { p, release } = gated();
    const ring = new TenantKeyring(p, store, { now: () => 1_000_000 });
    const pending = ring.withKeyById(T1, id, 'tenant_dek', grab);
    ring.close();
    release();
    const k = await pending;
    expect(zero(k.copy)).toBe(false);
    expect(zero(k.key)).toBe(true);
  });

  it('같은 키의 늦은 해제가 만료된 항목을 다시 빌려주지 않는다', async () => {
    const { store, ring: first } = setup();
    const id = (await first.withActiveKey(T1, 'tenant_dek', grab)).id;
    let t = 1_000_000;
    const local = new LocalKekProvider(Buffer.alloc(32, 7));
    const gates: (() => void)[] = [];
    const p: KekProvider = {
      kind: local.kind,
      generateDataKey: (c: KekContext) => local.generateDataKey(c),
      unwrap: async (c: KekContext, w: Uint8Array) => {
        await new Promise<void>((r) => gates.push(r));
        return local.unwrap(c, w);
      },
    };
    const ring = new TenantKeyring(p, store, { now: () => t, ttlMs: 1000 });
    rings.push(ring);
    let held!: Buffer;
    const one = ring.withKeyById(T1, id, 'tenant_dek', (k) => (held = k.key)); // 첫 해제
    const two = ring.withKeyById(T1, id, 'tenant_dek', grab); // 같은 키 두 번째 해제(캐시 없음)
    await new Promise((r) => setTimeout(r, 0));
    gates[0]!();
    await one; // 캐시 채움(만료 t+1000)
    t += 2000; // 만료 — 청소 전
    gates[1]!();
    await two;
    expect(zero(held)).toBe(true); // 만료된 항목은 두 번째 해제가 빌려 쓰지 않고 버린다(0 채움)
  });
});
