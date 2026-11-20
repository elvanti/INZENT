-- M1 key_infra: 사용자 비의존 키 관리 기반 (schema.md §3-1)
CREATE TABLE ref.kms_key_version (            -- KMS 키 버전(HMAC 페퍼는 자동 회전 미지원 → 수동 버전)
  id           smallint PRIMARY KEY,
  purpose      text NOT NULL CHECK (purpose IN ('pepper_hmac','backup_symmetric','totp_secret')),
  kms_key_arn  text NOT NULL,                 -- 키 ARN(비밀 아님)
  status       text NOT NULL CHECK (status IN ('active','retiring','retired')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX kms_one_active ON ref.kms_key_version(purpose) WHERE status = 'active';

CREATE TABLE ref.enc_field_type (             -- 봉투 field_type_id, AAD 구성요소
  id smallint PRIMARY KEY, code text UNIQUE NOT NULL, description text
);
INSERT INTO ref.enc_field_type (id, code, description) VALUES
  (1, 'rrn',              '주민등록번호'),
  (2, 'bank_account',     '계좌번호'),
  (3, 'id_card',          '신분증 사본'),
  (4, 'medical_note',     '진료 메모'),
  (5, 'claim_values',     '청구서 입력값'),
  (6, 'signature_stroke', '서명 획'),
  (7, 'file',             '파일 본문');

-- ref는 테넌트 무관 마스터: 앱 역할은 읽기만. 쓰기는 마이그레이션(소유자)만.
GRANT SELECT ON ref.kms_key_version, ref.enc_field_type TO bz_app, bz_crypto, bz_jobs, bz_operator;
