// 시드 고정값. 테넌트 A: 설계사 UA1(고객 2)·UA2(고객 1), 보조 UASST(UA1에 배정). 테넌트 B: UB1(고객 1).
export const TA = '00000000-0000-4000-8000-00000000000a';
export const TB = '00000000-0000-4000-8000-00000000000b';
export const UA1 = '00000000-0000-4000-8000-0000000000a1';
export const UA2 = '00000000-0000-4000-8000-0000000000a2';
export const UASST = '00000000-0000-4000-8000-0000000000a3';
export const UB1 = '00000000-0000-4000-8000-0000000000b1';

export const SEED_SQL = `
INSERT INTO app.assistant_assignment (tenant_id, assistant_user_id, planner_user_id)
  VALUES ('${TA}', '${UASST}', '${UA1}');
INSERT INTO app.customer (tenant_id, owner_user_id, name) VALUES
  ('${TA}', '${UA1}', 'A-고객1'),
  ('${TA}', '${UA1}', 'A-고객2'),
  ('${TA}', '${UA2}', 'A-고객3'),
  ('${TB}', '${UB1}', 'B-고객1');
`;
