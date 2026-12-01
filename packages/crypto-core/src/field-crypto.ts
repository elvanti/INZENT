// TASK-032: @bozone/shared FieldCryptoPort 구현과 인메모리 키스토어.
// 포트 타입은 shared 에 있고(경계 R2 때문에 shared 는 이 패키지를 import 하지 못한다) 구현은 여기 있다.
// 기기 키를 어디에 두는지만 DeviceKeystore 로 분리했다: 테스트·PoC 는 createMemoryKeystore, 실서비스는 TASK-031 의
// IndexedDB 키스토어가 같은 인터페이스를 구현한다. createFieldCrypto 와 그 호출부는 둘 다 그대로다.
import {
  ENC_FIELD_TYPE_IDS,
  type DataKeyWrapRow,
  type DecryptFieldInput,
  type DeviceRecipient,
  type EncFieldType,
  type EncryptedFields,
  type EncryptFieldsInput,
  type FieldCryptoPort,
  type RewrapDekInput,
} from '@bozone/shared';
import { randomBytes } from './bytes.js';
import {
  MAX_ENCRYPTIONS_PER_DEK,
  createDataKey,
  disposeDataKey,
  rewrapDek,
  unwrapDek,
  wrapDek,
  type UnwrapDevice,
} from './data-key.js';
import { exportDevicePublicKey, generateDeviceKeyPair } from './device-key.js';
import { decryptField, encryptField, readEnvelopeHeader } from './envelope.js';
import { CryptoCoreError } from './errors.js';
import { WRAP_ALG_P256 } from './hpke.js';

/** 이 기기의 키를 내주는 곳. 개인키는 extractable:false CryptoKey 핸들로만 다룬다. */
export interface DeviceKeystore {
  /** 이 기기의 app.device_key.id 와 키쌍. 키를 잃었으면 구현이 던진다(TASK-031 유실 감지). */
  loadDevice(): Promise<UnwrapDevice>;
}

export interface FieldCryptoOptions {
  /** 새 app.data_key.id 생성기. 기본은 UUIDv7(schema §1: 시간 정렬 PK). 테스트에서 고정값을 넣을 때만 바꾼다. */
  readonly newDataKeyId?: () => string;
}

/** 테스트·PoC 용 키스토어: 새 기기 키쌍(extractable:false)을 만들어 메모리에만 둔다. 새로고침하면 사라진다. */
export async function createMemoryKeystore(deviceKeyId: string, alg: string = WRAP_ALG_P256): Promise<DeviceKeystore> {
  const device: UnwrapDevice = Object.freeze({
    deviceKeyId: deviceKeyId.toLowerCase(),
    keyPair: await generateDeviceKeyPair(alg),
  });
  return { loadDevice: async () => device };
}

/** UUIDv7(RFC 9562): 48비트 밀리초 시각 + 버전 7 + 변형 10 + 랜덤. */
export function uuidV7(now: number = Date.now()): string {
  const b = randomBytes(16);
  let t = now;
  for (let i = 5; i >= 0; i--) {
    b[i] = t % 256;
    t = Math.floor(t / 256);
  }
  b[6] = 0x70 | (b[6]! & 0x0f);
  b[8] = 0x80 | (b[8]! & 0x3f);
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function fieldTypeId(t: EncFieldType): number {
  if (typeof t !== 'string' || !Object.hasOwn(ENC_FIELD_TYPE_IDS, t)) throw new CryptoCoreError('INVALID_INPUT');
  return ENC_FIELD_TYPE_IDS[t];
}

/** 이 기기 앞으로 래핑된 행인지. 남의 기기 행을 받으면 언래핑을 시도하지 않고 CONTEXT_MISMATCH. */
function assertMine(wrap: DataKeyWrapRow, device: UnwrapDevice): void {
  if (typeof wrap.deviceKeyId !== 'string' || wrap.deviceKeyId.toLowerCase() !== device.deviceKeyId.toLowerCase()) {
    throw new CryptoCoreError('CONTEXT_MISMATCH');
  }
}

export function createFieldCrypto(keystore: DeviceKeystore, options: FieldCryptoOptions = {}): FieldCryptoPort {
  const newId = options.newDataKeyId ?? (() => uuidV7());

  return {
    async device(): Promise<DeviceRecipient> {
      const d = await keystore.loadDevice();
      return { deviceKeyId: d.deviceKeyId, alg: d.keyPair.alg, publicKey: await exportDevicePublicKey(d.keyPair) };
    },

    async encryptFields({ tenantId, recipients, fields }: EncryptFieldsInput): Promise<EncryptedFields> {
      if (recipients.length === 0 || fields.length === 0) throw new CryptoCoreError('INVALID_INPUT');
      if (fields.length > MAX_ENCRYPTIONS_PER_DEK) throw new CryptoCoreError('DEK_USAGE_LIMIT');
      const ids = recipients.map((r) => String(r.deviceKeyId).toLowerCase());
      if (new Set(ids).size !== ids.length) throw new CryptoCoreError('INVALID_INPUT'); // data_key_wrap PK 중복
      const typeIds = fields.map((f) => fieldTypeId(f.fieldType)); // 암호화 전에 전부 검사(부분 결과 없음)

      const dek = await createDataKey(newId());
      try {
        const wraps: DataKeyWrapRow[] = [];
        for (const r of recipients) {
          const w = await wrapDek(dek, r, { tenantId });
          wraps.push({ dataKeyId: dek.id, deviceKeyId: r.deviceKeyId.toLowerCase(), ...w });
        }
        const envelopes: Uint8Array[] = [];
        for (let i = 0; i < fields.length; i++) {
          envelopes.push(await encryptField(dek, { tenantId, fieldTypeId: typeIds[i]! }, fields[i]!.plaintext));
        }
        return { dataKeyId: dek.id, wraps, envelopes };
      } finally {
        disposeDataKey(dek);
      }
    },

    async decryptField({ tenantId, fieldType, envelope, wrap }: DecryptFieldInput): Promise<Uint8Array> {
      const typeId = fieldTypeId(fieldType);
      const device = await keystore.loadDevice();
      assertMine(wrap, device);
      // 봉투가 가리키는 DEK 와 래핑 행의 DEK 가 다르면 풀기 전에 거부(헤더만 읽음).
      if (readEnvelopeHeader(envelope).dekId !== String(wrap.dataKeyId).toLowerCase()) {
        throw new CryptoCoreError('CONTEXT_MISMATCH');
      }
      const dek = await unwrapDek(wrap, device, { tenantId, dataKeyId: wrap.dataKeyId });
      try {
        return await decryptField(dek, { tenantId, fieldTypeId: typeId }, envelope);
      } finally {
        disposeDataKey(dek);
      }
    },

    async rewrapDek({ tenantId, wrap, recipient }: RewrapDekInput): Promise<DataKeyWrapRow> {
      const device = await keystore.loadDevice();
      assertMine(wrap, device);
      const w = await rewrapDek(wrap, device, { tenantId, dataKeyId: wrap.dataKeyId }, recipient);
      return { dataKeyId: wrap.dataKeyId.toLowerCase(), deviceKeyId: recipient.deviceKeyId.toLowerCase(), ...w };
    },
  };
}
