-- 조직·팀 1일 실적 통계(2026-12-09, docs/superpowers/specs/2026-12-09-org-signup-design.md §3 0054).
--  · 지표는 칼럼이 아니라 행이다: ref.stat_metric 에 한 줄 넣고 배치 계산만 더하면 새 지표가 생긴다(스키마 변경 없음).
--  · 비율 지표는 분자(value)와 분모(base)를 따로 둔다. 기간 합산·팀 → 조직 재집계에서 평균의 평균이 되지 않게.
--  · 날마다 그날의 팀 소속으로 기록한다. 구성원이 팀을 옮겨도 지난 기록은 그대로다.
--  · 구성원(bz_app)은 읽기만, 쓰기는 배치(bz_jobs)만. 같은 날을 다시 계산하면 덮어쓴다.
--  · 팀을 지우면 그 팀의 기록도 지운다(ON DELETE CASCADE). 조직 기록은 남는다.
-- 0000–0053 은 고치지 않는다.

CREATE TABLE ref.stat_metric (
  key          text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  label        text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 40),
  unit         text NOT NULL CHECK (unit IN ('count','ratio','krw')),
  tenant_scope boolean NOT NULL DEFAULT true,
  team_scope   boolean NOT NULL DEFAULT true,
  active       boolean NOT NULL DEFAULT true,
  sort         smallint NOT NULL DEFAULT 0
);
-- 유지율은 계약의 해지·실효 상태와 기준(몇 회차)이 정해질 때까지 끈다(app.policy 에 그 정보가 없다)
INSERT INTO ref.stat_metric (key, label, unit, active, sort) VALUES
  ('customer_count', '고객 수', 'count', true, 10),
  ('insured_count', '보험 가입자 수', 'count', true, 20),
  ('retention_rate', '보험 유지율', 'ratio', false, 30);

CREATE TABLE app.tenant_daily_stat (
  tenant_id   uuid NOT NULL REFERENCES app.tenant(id),
  day         date NOT NULL,
  metric      text NOT NULL REFERENCES ref.stat_metric(key),
  value       numeric NOT NULL,
  base        numeric CHECK (base IS NULL OR base >= 0),
  computed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, metric, day)
);

CREATE TABLE app.team_daily_stat (
  tenant_id   uuid NOT NULL,
  team_id     uuid NOT NULL,
  day         date NOT NULL,
  metric      text NOT NULL REFERENCES ref.stat_metric(key),
  value       numeric NOT NULL,
  base        numeric CHECK (base IS NULL OR base >= 0),
  computed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, metric, day),
  FOREIGN KEY (tenant_id, team_id) REFERENCES app.team(tenant_id, id) ON DELETE CASCADE
);
-- 같은 날 팀끼리 비교(조직 화면)
CREATE INDEX team_daily_stat_tenant_day ON app.team_daily_stat(tenant_id, metric, day);

ALTER TABLE ref.stat_metric OWNER TO bz_owner;
ALTER TABLE app.tenant_daily_stat OWNER TO bz_owner;
ALTER TABLE app.team_daily_stat OWNER TO bz_owner;

ALTER TABLE app.tenant_daily_stat ENABLE ROW LEVEL SECURITY; ALTER TABLE app.tenant_daily_stat FORCE ROW LEVEL SECURITY;
ALTER TABLE app.team_daily_stat   ENABLE ROW LEVEL SECURITY; ALTER TABLE app.team_daily_stat   FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.tenant_daily_stat
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.team_daily_stat
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());

GRANT SELECT ON ref.stat_metric TO bz_app, bz_jobs, bz_operator;
GRANT SELECT ON app.tenant_daily_stat, app.team_daily_stat TO bz_app;
GRANT SELECT, INSERT, UPDATE ON app.tenant_daily_stat, app.team_daily_stat TO bz_jobs;
