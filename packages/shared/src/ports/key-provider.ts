// 근거: stack-proposal §6 KMS 행·decisions N38. D-024로 사용자 키 래핑에는 쓰지 않으므로 용도를
// TOTP 비밀(`totp_secret`)·백업 암호화(`backup_symmetric`)로 한정한다. Fake 는 이 TASK 범위가 아니다(미구현).
export const KEY_PURPOSES = ['totp_secret', 'backup_symmetric', 'fax_credential'] as const;
export type KeyPurpose = (typeof KEY_PURPOSES)[number];

export interface KeyProvider {
  encrypt(purpose: KeyPurpose, plaintext: Uint8Array): Promise<Uint8Array>;
  decrypt(purpose: KeyPurpose, ciphertext: Uint8Array): Promise<Uint8Array>;
}
