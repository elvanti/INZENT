// 암호 모듈 경계. 키 생성·보관·암복호화는 전부 이 진입점 뒤에 둔다.
// 앱의 다른 코드는 이 파일만 import 하고, WebCrypto(crypto.subtle) 등을 직접 쓰지 않는다(eslint 로 강제).
// 이 인터페이스는 좁게 유지한다: 나중에 격리 오리진(iframe/워커) 구현으로 바꿔도 호출부가 변하지 않도록.
// 구현은 TASK-030/031 몫. 지금은 전부 "미구현" 스텁이다.

export class KeystoreNotImplementedError extends Error {
  constructor(op: string) {
    super(`keystore.${op} 는 아직 구현되지 않았다(TASK-030/031).`);
    this.name = 'KeystoreNotImplementedError';
  }
}

export interface Keystore {
  /** 이 기기에 암호 키가 등록돼 있는가. */
  hasDeviceKey(): Promise<boolean>;
  /** 평문을 이 기기 키로 암호화한다. 결과는 서버에 저장 가능한 불투명 바이트. */
  encryptForDevice(plaintext: Uint8Array): Promise<Uint8Array>;
  /** encryptForDevice 결과를 복호화한다. 평문은 호출자가 메모리에서만 다룬다. */
  decrypt(ciphertext: Uint8Array): Promise<Uint8Array>;
}

export const keystore: Keystore = {
  hasDeviceKey: () => Promise.resolve(false),
  encryptForDevice: () => Promise.reject(new KeystoreNotImplementedError('encryptForDevice')),
  decrypt: () => Promise.reject(new KeystoreNotImplementedError('decrypt')),
};
