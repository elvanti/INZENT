const { runnerImport } = await import('/Users/osqtr/Documents/bozone/packages/crypto-core/node_modules/vite/dist/node/index.js');
const base = { root: '/Users/osqtr/Documents/bozone/packages/crypto-core', configFile: false, logLevel: 'silent' };
const { module: cc } = await runnerImport('/Users/osqtr/Documents/bozone/packages/crypto-core/src/index.ts', base);
const { module: h } = await runnerImport('/Users/osqtr/Documents/bozone/packages/crypto-core/test/helpers.ts', base);
const T = crypto.randomUUID();
const tryc = async (n, f) => { try { const r = await f(); console.log(n, 'OK', r ?? ''); } catch (e) { console.log(n, 'ERR', e.code ?? e.name, e.message); } };
const kp = await cc.generateDeviceKeyPair();
console.log('frozen kp', Object.isFrozen(kp), 'pub extractable', kp.publicKey.extractable, 'priv usages', kp.privateKey.usages);
const td = await h.deriveTestDevice('11'.repeat(32));
console.log('test-helper derived priv extractable', td.privateKey.extractable);
const pub = await cc.exportDevicePublicKey(kp);
const dek = await cc.createDataKey(crypto.randomUUID());
// uppercase id handling
const DU = await cc.createDataKey(crypto.randomUUID().toUpperCase());
console.log('upper id normalized', DU.id === DU.id.toLowerCase());
const env = await cc.encryptField(DU, { tenantId: T, fieldTypeId: 3 }, new Uint8Array([1,2,3]));
const w = await cc.wrapDek(DU, { deviceKeyId: crypto.randomUUID(), alg: kp.alg, publicKey: pub }, { tenantId: T });
// wrap twice same recipient -> different enc
const did = crypto.randomUUID();
const w1 = await cc.wrapDek(dek, { deviceKeyId: did, alg: kp.alg, publicKey: pub }, { tenantId: T });
const w2 = await cc.wrapDek(dek, { deviceKeyId: did, alg: kp.alg, publicKey: pub }, { tenantId: T });
console.log('enc differs per wrap', Buffer.from(w1.enc).toString('hex') !== Buffer.from(w2.enc).toString('hex'));
// unwrap with mismatched keypair public
const kp2 = await cc.generateDeviceKeyPair();
await tryc('unwrap mixed pub', () => cc.unwrapDek(w1, { deviceKeyId: did, keyPair: { alg: kp.alg, privateKey: kp.privateKey, publicKey: kp2.publicKey } }, { tenantId: T, dataKeyId: dek.id }));
// unwrap with uppercase dataKeyId
await tryc('unwrap upper dataKeyId', async () => (await cc.unwrapDek(w1, { deviceKeyId: did, keyPair: kp }, { tenantId: T, dataKeyId: dek.id.toUpperCase() })).id);
// invalid public key point
const bad = new Uint8Array(pub); bad[10] ^= 1;
await tryc('wrap invalid point', () => cc.wrapDek(dek, { deviceKeyId: did, alg: kp.alg, publicKey: bad }, { tenantId: T }));
// read-only dek decrypt allowed, wrap allowed
const ro = await cc.unwrapDek(w1, { deviceKeyId: did, keyPair: kp }, { tenantId: T, dataKeyId: dek.id });
await tryc('ro wrap to arbitrary pub', async () => (await cc.wrapDek(ro, { deviceKeyId: crypto.randomUUID(), alg: kp.alg, publicKey: await cc.exportDevicePublicKey(kp2) }, { tenantId: T })).alg);
// truncated envelope / header with field 0
await tryc('header len 49 empty pt', async () => { const e = await cc.encryptField(dek, { tenantId: T, fieldTypeId: 1 }, new Uint8Array()); return e.length + ' ' + Buffer.from(await cc.decryptField(dek, {tenantId:T, fieldTypeId:1}, e)).length; });
// wrappedDek length 0 / enc wrong length
await tryc('unwrap enc short', () => cc.unwrapDek({ ...w1, enc: w1.enc.subarray(0, 10) }, { deviceKeyId: did, keyPair: kp }, { tenantId: T, dataKeyId: dek.id }));
// cross-type: use a read-only DEK id with createDataKey same id -> new key, decrypt old envelope?
const same = await cc.createDataKey(DU.id);
await tryc('same id new key decrypt old', () => cc.decryptField(same, { tenantId: T, fieldTypeId: 3 }, env));
// mutating input after encrypt
console.log('inspect DataKey', JSON.stringify(dek), Object.getOwnPropertySymbols(dek).length);
