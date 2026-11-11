// WebCrypto만으로 만든 최소 HPKE base 모드(RFC 9180). 외부 라이브러리 없음. PoC 전용이며 프로덕션 코드가 아니다.
// 지원: DHKEM(P-256, HKDF-SHA256) + HKDF-SHA256 + AES-128-GCM(aead_id=1) / AES-256-GCM(aead_id=2).
(() => {
  'use strict';
  const subtle = globalThis.crypto && crypto.subtle;
  const enc = new TextEncoder();
  const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
  const i2osp = (n, len) => { const o = new Uint8Array(len); for (let i = len - 1; i >= 0; i--) { o[i] = n & 255; n = Math.floor(n / 256); } return o; };
  const fromHex = (h) => new Uint8Array((h.match(/../g) || []).map((b) => parseInt(b, 16)));
  const toHex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const b64u = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  const KEM_ID = 0x0010, KDF_ID = 0x0001, NH = 32, NSECRET = 32, NN = 12;
  const NK = { 1: 16, 2: 32 };
  const P256 = { name: 'ECDH', namedCurve: 'P-256' };

  // HKDF-SHA256. Extract/Expand를 HMAC으로 직접 구현(WebCrypto HKDF는 extract+expand 결합형이라 expand 단독 불가).
  const hmac = async (keyBytes, data) => {
    const k = await subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await subtle.sign('HMAC', k, data));
  };
  const extract = (salt, ikm) => hmac(salt.length ? salt : new Uint8Array(NH), ikm);
  async function expand(prk, info, L) {
    let t = new Uint8Array(0); const out = [];
    for (let i = 1; out.length * NH < L; i++) { t = await hmac(prk, cat(t, info, Uint8Array.of(i))); out.push(t); }
    return cat(...out).slice(0, L);
  }
  const labeledExtract = (suite, salt, label, ikm) => extract(salt, cat(enc.encode('HPKE-v1'), suite, enc.encode(label), ikm));
  const labeledExpand = (suite, prk, label, info, L) => expand(prk, cat(i2osp(L, 2), enc.encode('HPKE-v1'), suite, enc.encode(label), info), L);

  const kemSuite = cat(enc.encode('KEM'), i2osp(KEM_ID, 2));
  const hpkeSuite = (aeadId) => cat(enc.encode('HPKE'), i2osp(KEM_ID, 2), i2osp(KDF_ID, 2), i2osp(aeadId, 2));

  async function extractAndExpandKem(dh, kemContext) {
    const prk = await labeledExtract(kemSuite, new Uint8Array(0), 'eae_prk', dh);
    return labeledExpand(kemSuite, prk, 'shared_secret', kemContext, NSECRET);
  }
  const dh = async (priv, pubRaw) => new Uint8Array(await subtle.deriveBits(
    { name: 'ECDH', public: await subtle.importKey('raw', pubRaw, P256, false, []) }, priv, 256));

  async function keySchedule(aeadId, sharedSecret, info) {
    const suite = hpkeSuite(aeadId);
    const none = new Uint8Array(0);
    const pskIdHash = await labeledExtract(suite, none, 'psk_id_hash', none);
    const infoHash = await labeledExtract(suite, none, 'info_hash', info);
    const ctx = cat(Uint8Array.of(0), pskIdHash, infoHash); // mode 0 (base)
    const secret = await labeledExtract(suite, sharedSecret, 'secret', none);
    return {
      key: await labeledExpand(suite, secret, 'key', ctx, NK[aeadId]),
      baseNonce: await labeledExpand(suite, secret, 'base_nonce', ctx, NN),
      sharedSecret, ctx, secret,
    };
  }
  const seqNonce = (baseNonce, seq) => { const n = baseNonce.slice(); const s = i2osp(seq, NN); for (let i = 0; i < NN; i++) n[i] ^= s[i]; return n; };
  const aesKey = (raw, usage) => subtle.importKey('raw', raw, 'AES-GCM', false, [usage]);

  // 수신 측. recipientPrivateKey는 non-extractable ECDH(deriveBits) 키여도 된다.
  async function open({ recipientPrivateKey, recipientPublicRaw, enc: encap, info, aad, ct, aeadId, seq = 0, _trace }) {
    const sharedSecret = await extractAndExpandKem(await dh(recipientPrivateKey, encap), cat(encap, recipientPublicRaw));
    const ks = await keySchedule(aeadId, sharedSecret, info);
    if (_trace) Object.assign(_trace, { sharedSecret: toHex(ks.sharedSecret), key: toHex(ks.key), baseNonce: toHex(ks.baseNonce), secret: toHex(ks.secret), keyScheduleContext: toHex(ks.ctx) });
    return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: seqNonce(ks.baseNonce, seq), additionalData: aad }, await aesKey(ks.key, 'decrypt'), ct));
  }

  // 송신 측(자체 왕복 시험용). 임시 키쌍은 non-extractable.
  async function seal({ recipientPublicRaw, info, aad, pt, aeadId, seq = 0 }) {
    const eph = await subtle.generateKey(P256, false, ['deriveBits']);
    const encap = new Uint8Array(await subtle.exportKey('raw', eph.publicKey));
    const sharedSecret = await extractAndExpandKem(await dh(eph.privateKey, recipientPublicRaw), cat(encap, recipientPublicRaw));
    const ks = await keySchedule(aeadId, sharedSecret, info);
    const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: seqNonce(ks.baseNonce, seq), additionalData: aad }, await aesKey(ks.key, 'encrypt'), pt));
    return { enc: encap, ct };
  }

  // RFC 벡터 자체 검증. 벡터 개인키는 공개 시험값이므로 JWK로 import(여기서는 extractable=false로도 import되는지 함께 기록).
  async function verifyRfcVector(V) {
    const out = { vector: 'RFC 9180 A.3.1 (P-256/HKDF-SHA256/AES-128-GCM, base)', ok: false, checks: {} };
    const pk = fromHex(V.pkRm);
    const jwk = { kty: 'EC', crv: 'P-256', x: b64u(pk.slice(1, 33)), y: b64u(pk.slice(33, 65)), d: b64u(fromHex(V.skRm)) };
    let priv;
    try { priv = await subtle.importKey('jwk', jwk, P256, false, ['deriveBits']); out.vectorKeyImportExtractable = priv.extractable; }
    catch (e) { out.vectorKeyImportError = e.name; priv = await subtle.importKey('jwk', jwk, P256, true, ['deriveBits']); out.vectorKeyImportExtractable = true; }
    const trace = {};
    const info = fromHex(V.info), encap = fromHex(V.enc);
    out.checks.decap = false;
    for (const e of V.encryptions) {
      const pt = await open({ recipientPrivateKey: priv, recipientPublicRaw: pk, enc: encap, info, aad: fromHex(e.aad), ct: fromHex(e.ct), aeadId: V.aeadId, seq: e.seq, _trace: trace });
      out.checks[`seq${e.seq}_plaintext`] = toHex(pt) === e.pt;
    }
    out.checks.sharedSecret = trace.sharedSecret === V.shared_secret;
    out.checks.keyScheduleContext = trace.keyScheduleContext === V.key_schedule_context;
    out.checks.secret = trace.secret === V.secret;
    out.checks.key = trace.key === V.key;
    out.checks.baseNonce = trace.baseNonce === V.base_nonce;
    out.checks.decap = out.checks.sharedSecret;
    out.ok = Object.values(out.checks).every((v) => v === true);
    return out;
  }

  window.BozoneHpke = { open, seal, verifyRfcVector, fromHex, toHex };
})();
