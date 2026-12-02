-- 원본 양식 등록부·태그(2026-12-03, docs/form-editor-plan.md 2단계).
--  · 원본 양식 PDF 는 양식 전용 R2 버킷(키 pdf/<sha256 hex>)에 있다. 버킷에 무엇이 있는지·어떻게 분류하는지는 DB 가 안다.
--    아직 배치가 없는 PDF(미사용)도 행으로 둔다.
--  · 태그는 배치가 아니라 원본 PDF 에 단다: 배치 게시본은 고정(freeze_published)이라 거기 달면 분류를 고칠 수 없다.
--  · 내용(해시)이 바뀐 PDF 는 새 행이다. 배치는 base_pdf_sha256 → 이 표를 참조한다(등록되지 않은 PDF 를 쓰는 배치 금지).
--  · 쓰기는 시드(소유자 연결, data/claim-forms/documents.json)만. 내부 작업자 도구 API(bz_operator)는 읽기만(쓰기는 5단계에서 연다).
CREATE TABLE ref.form_tag (
  id smallint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  grp text NOT NULL CHECK (grp ~ '^[a-z][a-z0-9_]*$'),   -- 묶음: line·doc·insurer_kind·state 등
  key text NOT NULL CHECK (key ~ '^[a-z0-9][a-z0-9_]*$'),
  label text NOT NULL CHECK (label <> ''),
  UNIQUE (grp, key)
);
CREATE TABLE ref.form_document (
  sha256 bytea PRIMARY KEY CHECK (length(sha256) = 32),
  title text NOT NULL CHECK (title <> ''),
  insurer_id smallint REFERENCES ref.insurer(id),           -- NULL = 공통 서식
  byte_size int CHECK (byte_size > 0),                       -- 모르면 NULL(이 마이그레이션의 채우기)
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ref.form_document_tag (
  sha256 bytea NOT NULL REFERENCES ref.form_document(sha256) ON DELETE CASCADE,
  tag_id smallint NOT NULL REFERENCES ref.form_tag(id) ON DELETE CASCADE,
  PRIMARY KEY (sha256, tag_id)
);
CREATE INDEX form_document_tag_tag ON ref.form_document_tag(tag_id);
ALTER TABLE ref.form_tag OWNER TO bz_owner;
ALTER TABLE ref.form_document OWNER TO bz_owner;
ALTER TABLE ref.form_document_tag OWNER TO bz_owner;

-- 이미 있는 배치의 원본 PDF 를 등록부로 채운다(제목·용량은 다음 seed:import 가 documents.json 으로 채움). 같은 PDF 를 여러 배치가 쓰면 최신 버전 것
INSERT INTO ref.form_document (sha256, title, insurer_id)
SELECT DISTINCT ON (base_pdf_sha256) base_pdf_sha256, base_pdf_key, insurer_id
  FROM ref.claim_form_layout
 WHERE base_pdf_sha256 IS NOT NULL
 ORDER BY base_pdf_sha256, version DESC;

ALTER TABLE ref.claim_form_layout
  ADD CONSTRAINT claim_form_layout_base_pdf_fk FOREIGN KEY (base_pdf_sha256) REFERENCES ref.form_document(sha256);

GRANT SELECT ON ref.form_tag, ref.form_document, ref.form_document_tag TO bz_operator;
