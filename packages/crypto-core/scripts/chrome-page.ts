// headless Chrome 안에서 실행되는 교차 복호화 페이지(scripts/chrome-cross-decrypt.mjs 가 번들해 띄운다).
// window.__INPUT__ 의 골든·Node 생성 봉투를 복호화하고, 브라우저에서 새 봉투를 만들어 결과를 POST /result 로 돌려준다.
import {
  createDataKey,
  createFieldCrypto,
  createMemoryKeystore,
  decryptField,
  encryptField,
  generateDeviceKeyPair,
  unwrapDek,
  wrapDek,
  type WrappedDek,
} from '../src/index.js';
import { deriveTestDevice, fromHex, toHex } from '../test/helpers.js';

interface Case {
  tenantId: string;
  dataKeyId: string;
  fieldTypeId: number;
  wrap: { alg: string; enc: string; wrappedDek: string };
  envelope: string;
}
interface Input {
  recipientIkm: string;
  recipientPublicKey: string;
  deviceKeyId: string;
  cases: Record<string, Case>;
  browserPlaintext: string;
}

async function run(input: Input) {
  const keyPair = await deriveTestDevice(input.recipientIkm);
  const device = { deviceKeyId: input.deviceKeyId, keyPair };
  const decrypted: Record<string, string> = {};
  for (const [name, c] of Object.entries(input.cases)) {
    const wrap: WrappedDek = { alg: c.wrap.alg, enc: fromHex(c.wrap.enc), wrappedDek: fromHex(c.wrap.wrappedDek) };
    const dek = await unwrapDek(wrap, device, { tenantId: c.tenantId, dataKeyId: c.dataKeyId });
    decrypted[name] = toHex(await decryptField(dek, c, fromHex(c.envelope)));
  }

  const tenantId = crypto.randomUUID();
  const dek = await createDataKey(crypto.randomUUID());
  const envelope = await encryptField(dek, { tenantId, fieldTypeId: 1 }, fromHex(input.browserPlaintext));
  const wrap = await wrapDek(
    dek,
    { deviceKeyId: input.deviceKeyId, alg: keyPair.alg, publicKey: fromHex(input.recipientPublicKey) },
    { tenantId },
  );

  const own = await generateDeviceKeyPair();
  let privateExport = 'allowed';
  try {
    await crypto.subtle.exportKey('pkcs8', own.privateKey);
  } catch (e) {
    privateExport = `rejected:${(e as Error).name}`;
  }

  // TASK-032 포트: 브라우저 인메모리 키스토어로 쓰기 배치(이 기기 + Node 테스트 기기에 래핑) → 스스로 복호화
  const port = createFieldCrypto(await createMemoryKeystore(crypto.randomUUID()));
  const me = await port.device();
  const nodeRecipient = {
    deviceKeyId: input.deviceKeyId,
    alg: keyPair.alg,
    publicKey: fromHex(input.recipientPublicKey),
  };
  const batch = await port.encryptFields({
    tenantId,
    recipients: [me, nodeRecipient],
    fields: [{ fieldType: 'rrn', plaintext: fromHex(input.browserPlaintext) }],
  });
  const portSelf = toHex(
    await port.decryptField({ tenantId, fieldType: 'rrn', envelope: batch.envelopes[0]!, wrap: batch.wraps[0]! }),
  );
  const nodeWrapRow = batch.wraps[1]!;

  return {
    userAgent: navigator.userAgent,
    decrypted,
    browserCase: {
      tenantId,
      dataKeyId: dek.id,
      fieldTypeId: 1,
      wrap: { alg: wrap.alg, enc: toHex(wrap.enc), wrappedDek: toHex(wrap.wrappedDek) },
      envelope: toHex(envelope),
    },
    portSelf,
    portCase: {
      tenantId,
      envelope: toHex(batch.envelopes[0]!),
      wrap: {
        dataKeyId: nodeWrapRow.dataKeyId,
        deviceKeyId: nodeWrapRow.deviceKeyId,
        alg: nodeWrapRow.alg,
        enc: toHex(nodeWrapRow.enc),
        wrappedDek: toHex(nodeWrapRow.wrappedDek),
      },
    },
    privateKeyExtractable: own.privateKey.extractable,
    privateExport,
  };
}

const input = (globalThis as unknown as { __INPUT__: Input }).__INPUT__;
run(input)
  .then((r) => ({ ok: true, ...r }))
  .catch((e: unknown) => ({ ok: false, error: String((e as { code?: string }).code ?? (e as Error).name) }))
  .then((body) => fetch('/result', { method: 'POST', body: JSON.stringify(body) }));
