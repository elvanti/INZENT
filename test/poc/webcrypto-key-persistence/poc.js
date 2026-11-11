// 기기 보관 키 영속성 PoC. 의존성 없음.
// 흐름: IndexedDB에서 키 레코드 로드 → 없으면 생성·저장 → 봉투 복호화 → export 거부 확인 → 저장소 상태 → JSON 출력.
(() => {
  'use strict';

  const SCHEMA = 'bozone-poc-webcrypto-key-persistence/1';
  const DB_NAME = 'bozone-poc-key-persistence';
  const STORE = 'kv';
  const RECORD_ID = 'device-key';
  const MARKER = 'bozone-poc-key-marker'; // localStorage. IndexedDB만 지워졌는지 구분하는 용도.
  const PERSIST_LOG = 'bozone-poc-persist-request';
  const HKDF_INFO = new TextEncoder().encode('bozone-poc-envelope-v1');
  const MAX_VISITS = 50;

  const subtle = globalThis.crypto && crypto.subtle;
  const $ = (id) => document.getElementById(id);

  // ---------- 작은 도구 ----------
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const errInfo = (e) => ({ name: e && e.name, message: e && e.message });
  const sha256Hex = async (bytes) => hex(await subtle.digest('SHA-256', bytes));

  function readLocal(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  function writeLocal(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  }

  // ---------- IndexedDB ----------
  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('IndexedDB open blocked'));
    });
  }
  async function idb(mode, fn) {
    const db = await openDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
      });
    } finally {
      db.close();
    }
  }
  const loadRecord = () => idb('readonly', (s) => s.get(RECORD_ID));
  const saveRecord = (rec) => idb('readwrite', (s) => s.put(rec, RECORD_ID));
  function deleteDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
  }

  // ---------- 암호 (ECDH P-256 → HKDF-SHA256 → AES-GCM KEK → DEK 래핑) ----------
  async function deriveKek(privateKey, publicKey, salt) {
    const shared = await subtle.deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256);
    const ikm = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
    return subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt, info: HKDF_INFO },
      ikm, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey'],
    );
  }

  // 공개키만 가진 쪽(서버·다른 기기)이 암호화하는 상황을 흉내 낸다. 기기 개인키는 쓰지 않는다.
  async function sealEnvelope(recipientPublicKey, plaintextBytes) {
    const eph = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const wrapIv = crypto.getRandomValues(new Uint8Array(12));
    const dataIv = crypto.getRandomValues(new Uint8Array(12));
    const kek = await deriveKek(eph.privateKey, recipientPublicKey, salt);
    const dek = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
    return {
      ephemeralPublicRaw: await subtle.exportKey('raw', eph.publicKey),
      salt, wrapIv, dataIv,
      wrappedDek: await subtle.wrapKey('raw', dek, kek, { name: 'AES-GCM', iv: wrapIv }),
      ciphertext: await subtle.encrypt({ name: 'AES-GCM', iv: dataIv }, dek, plaintextBytes),
    };
  }

  async function openEnvelope(privateKey, env) {
    const ephPub = await subtle.importKey('raw', env.ephemeralPublicRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const kek = await deriveKek(privateKey, ephPub, env.salt);
    const dek = await subtle.unwrapKey('raw', env.wrappedDek, kek, { name: 'AES-GCM', iv: env.wrapIv },
      { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    return subtle.decrypt({ name: 'AES-GCM', iv: env.dataIv }, dek, env.ciphertext);
  }

  async function createRecord() {
    const pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const publicKeyRaw = await subtle.exportKey('raw', pair.publicKey); // 공개키는 항상 내보낼 수 있다
    const createdAt = new Date().toISOString();
    const plaintext = new TextEncoder().encode(`bozone-poc:${createdAt}:${hex(crypto.getRandomValues(new Uint8Array(16)))}`);
    return {
      version: 1,
      keyId: (await sha256Hex(publicKeyRaw)).slice(0, 16),
      createdAt,
      privateKey: pair.privateKey, // non-extractable CryptoKey를 structured clone으로 그대로 저장
      publicKeyRaw,
      envelope: await sealEnvelope(pair.publicKey, plaintext),
      plaintextSha256: await sha256Hex(plaintext),
      lastSuccessAt: null,
      successCount: 0,
      visits: [],
    };
  }

  async function tryExport(privateKey) {
    const out = {};
    for (const format of ['pkcs8', 'jwk']) {
      try {
        await subtle.exportKey(format, privateKey);
        out[format] = { rejected: false };
      } catch (e) {
        out[format] = { rejected: true, error: e.name };
      }
    }
    return out;
  }

  // 설계 문서의 X25519를 이 브라우저가 지원하는지 참고용으로만 확인한다.
  async function probeX25519() {
    try {
      await subtle.generateKey({ name: 'X25519' }, false, ['deriveBits']);
      return true;
    } catch (e) {
      return false;
    }
  }

  // ---------- 환경·저장소 ----------
  function readEnv() {
    const modes = ['standalone', 'fullscreen', 'minimal-ui', 'browser'];
    const displayMode = modes.find((m) => matchMedia(`(display-mode: ${m})`).matches) || 'unknown';
    return {
      userAgent: navigator.userAgent,
      origin: location.origin,
      isSecureContext: globalThis.isSecureContext === true,
      standalone: displayMode === 'standalone' || navigator.standalone === true,
      displayMode,
      iosNavigatorStandalone: 'standalone' in navigator ? navigator.standalone : null,
      reactNativeWebView: typeof globalThis.ReactNativeWebView !== 'undefined',
      cookieEnabled: navigator.cookieEnabled,
      language: navigator.language,
    };
  }

  async function readStorage() {
    const sm = navigator.storage;
    const out = { storageManager: !!sm, persisted: null, estimate: null, lastPersistRequest: readLocal(PERSIST_LOG) };
    if (!sm) return out;
    try { if (sm.persisted) out.persisted = await sm.persisted(); } catch (e) { out.persistedError = errInfo(e); }
    try {
      if (sm.estimate) {
        const { usage, quota } = await sm.estimate();
        out.estimate = { usage, quota };
      }
    } catch (e) { out.estimateError = errInfo(e); }
    return out;
  }

  async function requestPersist() {
    const entry = { at: new Date().toISOString(), supported: !!(navigator.storage && navigator.storage.persist), granted: null };
    if (entry.supported) {
      try { entry.granted = await navigator.storage.persist(); } catch (e) { entry.error = errInfo(e); }
    }
    writeLocal(PERSIST_LOG, entry);
    return entry;
  }

  // ---------- 본 검사 ----------
  async function run({ overwrite = false } = {}) {
    const result = {
      schema: SCHEMA,
      ranAt: new Date().toISOString(),
      env: readEnv(),
      support: { subtle: !!subtle, indexedDB: typeof indexedDB !== 'undefined', x25519: null },
      key: { state: 'error' },
      lossDetected: null,
      decrypt: { ok: false },
      exportAttempt: null,
      timeline: null,
      storage: null,
      errors: [],
    };
    const step = async (name, fn) => {
      try { return await fn(); } catch (e) { result.errors.push({ step: name, ...errInfo(e) }); return undefined; }
    };

    if (!result.support.subtle || !result.support.indexedDB) {
      result.errors.push({ step: 'support', name: 'Unsupported', message: 'crypto.subtle 또는 indexedDB 없음 (secure context가 아니면 crypto.subtle이 없다)' });
      result.storage = await readStorage();
      return result;
    }
    result.support.x25519 = await probeX25519();

    let record = overwrite ? undefined : await step('load', loadRecord);
    const loadFailed = result.errors.some((e) => e.step === 'load');
    const marker = readLocal(MARKER);

    if (record) {
      result.key.state = 'loaded';
    } else if (!loadFailed) {
      if (marker && !overwrite) result.lossDetected = { previousKeyId: marker.keyId, previousCreatedAt: marker.createdAt };
      record = await step('create', createRecord);
      if (record) {
        const saved = await step('save', () => saveRecord(record).then(() => true));
        // 저장한 것을 다시 읽어, 이후 단계가 "IndexedDB를 거친" 키로 돌게 한다.
        record = saved ? await step('reload', loadRecord) : undefined;
        if (record) {
          result.key.state = overwrite ? 'overwritten' : 'created';
          writeLocal(MARKER, { keyId: record.keyId, createdAt: record.createdAt });
        }
      }
    }

    if (record) {
      const k = record.privateKey;
      Object.assign(result.key, {
        keyId: record.keyId,
        algorithm: k.algorithm,
        type: k.type,
        extractable: k.extractable,
        usages: k.usages,
        createdAt: record.createdAt,
      });

      const t0 = performance.now();
      const plain = await step('decrypt', () => openEnvelope(k, record.envelope));
      result.decrypt.ms = +(performance.now() - t0).toFixed(1);
      result.decrypt.ok = !!plain && (await sha256Hex(plain)) === record.plaintextSha256;

      result.exportAttempt = await tryExport(k);

      // 시작 시각(ranAt)이 아니라 복호화가 끝난 시각을 쓴다. 첫 방문에서 생성 시각보다 앞서지 않게 하기 위함.
      const now = new Date().toISOString();
      result.key.ageDays = +((Date.parse(now) - Date.parse(record.createdAt)) / 86400000).toFixed(3);
      const previousSuccessAt = record.lastSuccessAt;
      if (result.decrypt.ok) {
        record.lastSuccessAt = now;
        record.successCount += 1;
      }
      record.visits = [...record.visits, {
        at: now, ok: result.decrypt.ok, state: result.key.state, standalone: result.env.standalone,
      }].slice(-MAX_VISITS);
      await step('update', () => saveRecord(record));

      result.timeline = {
        firstCreatedAt: record.createdAt,
        previousSuccessAt,
        lastSuccessAt: record.lastSuccessAt,
        daysSincePreviousSuccess: previousSuccessAt ? +((Date.parse(now) - Date.parse(previousSuccessAt)) / 86400000).toFixed(3) : null,
        successCount: record.successCount,
        visitCount: record.visits.length,
        recentVisits: record.visits.slice(-10),
      };
    }

    result.storage = await readStorage();
    return result;
  }

  // ---------- 화면 ----------
  let lastJson = '';

  function render(r) {
    const exp = r.exportAttempt;
    const exportBlocked = !!exp && exp.pkcs8.rejected && exp.jwk.rejected;
    const good = r.decrypt.ok && exportBlocked && r.key.extractable === false;

    const verdict = $('verdict');
    if (!good) {
      verdict.className = 'fail';
      verdict.textContent = `실패: ${r.errors.map((e) => `${e.step} ${e.name}`).join(', ') || '복호화 또는 export 거부 확인 실패'}`;
    } else if (r.lossDetected) {
      verdict.className = 'warn';
      verdict.textContent = `키 유실 감지: 이전 키(${r.lossDetected.previousKeyId}, ${r.lossDetected.previousCreatedAt})가 사라져 새로 만들었습니다.`;
    } else if (r.key.state === 'loaded') {
      verdict.className = 'ok';
      verdict.textContent = `키 유지됨: 기존 키로 복호화 성공 (${r.timeline.successCount}번째, 생성 후 ${r.key.ageDays}일)`;
    } else {
      verdict.className = 'ok';
      verdict.textContent = r.key.state === 'overwritten' ? '새 키로 덮어썼습니다.' : '첫 방문: 키를 새로 만들어 저장했습니다. 다시 방문해 유지되는지 확인하세요.';
    }

    const mark = (v) => (v === true ? '✅' : v === false ? '❌' : '–');
    const st = r.storage || {};
    const rows = [
      ['키 상태 / ID', `${r.key.state} / ${r.key.keyId || '–'}`],
      ['(a) non-extractable', `${mark(r.key.extractable === false)} extractable=${r.key.extractable}`],
      ['(b) 봉투 복호화', `${mark(r.decrypt.ok)} ${r.decrypt.ms ?? '–'}ms`],
      ['(c) exportKey 거부', exp ? `${mark(exportBlocked)} pkcs8=${exp.pkcs8.error || '허용됨'}, jwk=${exp.jwk.error || '허용됨'}` : '–'],
      ['(d) persisted()', `${st.persisted}`],
      ['(d) persist() 마지막 요청', st.lastPersistRequest ? `granted=${st.lastPersistRequest.granted} (${st.lastPersistRequest.at})` : '요청한 적 없음'],
      ['(d) estimate()', st.estimate ? `usage=${st.estimate.usage}, quota=${st.estimate.quota}` : '–'],
      ['(e) 최초 생성 시각', r.timeline ? r.timeline.firstCreatedAt : '–'],
      ['(e) 직전 성공 시각', r.timeline ? (r.timeline.previousSuccessAt || '없음(첫 성공)') : '–'],
      ['(e) 이번 성공 시각', r.timeline ? (r.timeline.lastSuccessAt || '–') : '–'],
      ['(e) standalone(PWA)', `${r.env.standalone} (display-mode: ${r.env.displayMode})`],
      ['(e) RN WebView', `${r.env.reactNativeWebView}`],
      ['(e) secure context', `${r.env.isSecureContext}`],
      ['(e) UA', r.env.userAgent],
    ];
    const table = $('summary');
    table.textContent = '';
    for (const [k, v] of rows) {
      const tr = table.insertRow();
      tr.appendChild(document.createElement('th')).textContent = k;
      tr.insertCell().textContent = v;
    }

    lastJson = JSON.stringify(r, null, 2);
    $('json').textContent = lastJson;
    document.documentElement.dataset.pocDone = '1';
  }

  async function runAndRender(opts) {
    try {
      render(await run(opts));
    } catch (e) {
      render({ schema: SCHEMA, ranAt: new Date().toISOString(), env: readEnv(), key: { state: 'error' }, decrypt: { ok: false }, exportAttempt: null, timeline: null, storage: null, errors: [{ step: 'run', ...errInfo(e) }] });
    }
  }

  async function copyJson() {
    const btn = $('btn-copy');
    let ok = false;
    try {
      await navigator.clipboard.writeText(lastJson);
      ok = true;
    } catch {
      // 웹뷰 등 clipboard API가 막힌 환경: 선택 후 execCommand로 대체
      const range = document.createRange();
      range.selectNodeContents($('json'));
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      try { ok = document.execCommand('copy'); } catch { ok = false; }
    }
    btn.textContent = ok ? '복사됨' : '복사 실패: 아래 JSON을 길게 눌러 직접 복사';
    setTimeout(() => { btn.textContent = '결과 JSON 복사'; }, 2500);
  }

  $('btn-copy').addEventListener('click', copyJson);
  $('btn-rerun').addEventListener('click', () => runAndRender());
  $('btn-persist').addEventListener('click', async () => { await requestPersist(); await runAndRender(); });
  $('btn-overwrite').addEventListener('click', () => {
    if (confirm('기존 키를 버리고 새 키로 덮어씁니다. 계속할까요?')) runAndRender({ overwrite: true });
  });
  $('btn-wipe').addEventListener('click', async () => {
    if (!confirm('이 PoC의 IndexedDB와 localStorage 기록을 모두 지웁니다. 계속할까요?')) return;
    await deleteDb();
    try { localStorage.removeItem(MARKER); localStorage.removeItem(PERSIST_LOG); } catch { /* 저장소 차단 환경 */ }
    location.reload();
  });

  // 버튼을 누를 수 없는 자동 실행(헤드리스 등)용: ?persist=1 이면 persist()를 먼저 요청한다.
  (async () => {
    if (new URLSearchParams(location.search).get('persist') === '1') await requestPersist();
    await runAndRender();
  })();
})();
