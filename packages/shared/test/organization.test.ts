import { describe, expect, it } from 'vitest';
import {
  JOIN_CODE_ALPHABET,
  buildOrgChart,
  canApprove,
  canPlace,
  defaultParent,
  parentIndex,
  formatJoinCode,
  generateJoinCode,
  joinLinkPath,
  normalizeJoinCode,
  wouldCreateCycle,
  type Actor,
} from '../src/index.js';

describe('조직 코드', () => {
  it('헷갈리는 글자·구분자·소문자를 받아 저장 형식으로', () => {
    expect(normalizeJoinCode('k7q2-m9ab')).toBe('K7Q2M9AB');
    expect(normalizeJoinCode(' O1IL abcd ')).toBe('0111ABCD');
  });

  it('길이가 틀리거나 쓰지 않는 글자(U)가 있으면 null', () => {
    expect(normalizeJoinCode('K7Q2-M9A')).toBeNull();
    expect(normalizeJoinCode('K7Q2-M9AU')).toBeNull();
    expect(normalizeJoinCode('K7Q2M9AB1')).toBeNull();
  });

  it('생성: 주입한 난수의 하위 5비트로 8자, 알파벳 안에서만', () => {
    const code = generateJoinCode(() => Uint8Array.from([0, 31, 32, 255, 1, 2, 3, 4]));
    expect(code).toBe('0Z0Z1234');
    expect([...code].every((c) => JOIN_CODE_ALPHABET.includes(c))).toBe(true);
    expect(normalizeJoinCode(formatJoinCode(code))).toBe(code);
  });

  it('난수가 모자라면 거절', () => {
    expect(() => generateJoinCode(() => new Uint8Array(3))).toThrow();
  });

  it('가입 링크: 보이는 형식 코드, 팀은 선택', () => {
    expect(joinLinkPath('K7Q2M9AB')).toBe('/join?code=K7Q2-M9AB');
    expect(joinLinkPath('K7Q2M9AB', 't1')).toBe('/join?code=K7Q2-M9AB&team=t1');
  });
});

describe('조직도', () => {
  const members = [
    { userId: 'own', parentUserId: null },
    { userId: 'lead', parentUserId: 'own' },
    { userId: 'p1', parentUserId: 'lead' },
    { userId: 'p2', parentUserId: 'p1' },
  ];

  it('순환: 자기 자신이나 자기 아래를 상위자로 두면 순환', () => {
    expect(wouldCreateCycle(members, 'lead', 'lead')).toBe(true);
    expect(wouldCreateCycle(members, 'lead', 'p2')).toBe(true);
    expect(wouldCreateCycle(members, 'p2', 'own')).toBe(false);
    expect(wouldCreateCycle(members, 'p1', null)).toBe(false);
  });

  it('트리: 상위자를 따라 묶고, 상위자가 없거나 목록 밖이면 뿌리', () => {
    const tree = buildOrgChart([...members, { userId: 'orphan', parentUserId: 'gone' }]);
    expect(tree.map((n) => n.userId)).toEqual(['own', 'orphan']);
    expect(tree[0]!.children[0]!.children[0]!.children[0]!.userId).toBe('p2');
  });

  it('트리: 이미 깨진 순환 자료도 멈추고 뿌리로 올린다', () => {
    const tree = buildOrgChart([
      { userId: 'a', parentUserId: 'b' },
      { userId: 'b', parentUserId: 'a' },
    ]);
    expect(tree.map((n) => n.userId).sort()).toEqual(['a', 'b']);
  });

  it('기본 상위자: 팀장. 팀이 없으면 대표가 1명일 때만 그 대표, 여럿이면 없음', () => {
    const teams = [{ id: 't1', leaderUserId: 'lead' }];
    expect(defaultParent({ userId: 'p1', teamId: 't1' }, teams)).toBe('lead');
    expect(defaultParent({ userId: 'p1', teamId: null }, teams)).toBeNull();
    expect(defaultParent({ userId: 'p1', teamId: null }, teams, ['own'])).toBe('own');
    expect(defaultParent({ userId: 'p1', teamId: null }, teams, ['own', 'own2'])).toBeNull();
    expect(wouldCreateCycle(parentIndex(members), 'lead', 'p2')).toBe(true); // 색인을 미리 만들어 넘겨도 같다
    expect(defaultParent({ userId: 'lead', teamId: 't1' }, teams)).toBeNull();
    expect(defaultParent({ userId: 'p1', teamId: 't9' }, teams)).toBeNull();
  });
});

describe('참여 승인·배치', () => {
  const owner: Actor = { userId: 'own', role: 'owner', ledTeamId: null };
  const admin: Actor = { userId: 'adm', role: 'admin', ledTeamId: null };
  const lead: Actor = { userId: 'lead', role: 'team_lead', ledTeamId: 't1' };
  const planner: Actor = { userId: 'pl', role: 'planner', ledTeamId: null };
  const req = { userId: 'new', teamId: 't1' };

  it('대표는 관리자까지, 관리자는 플래너·보조까지 준다', () => {
    expect(canApprove(owner, req, { role: 'admin', teamId: null })).toEqual({ allowed: true });
    expect(canApprove(admin, req, { role: 'admin', teamId: null })).toMatchObject({ reason: 'role_not_grantable' });
    expect(canApprove(admin, req, { role: 'assistant', teamId: 't2' })).toEqual({ allowed: true });
  });

  it('대표·팀장 역할은 승인으로 줄 수 없다', () => {
    expect(canApprove(owner, req, { role: 'owner', teamId: null })).toMatchObject({ reason: 'role_not_grantable' });
    expect(canApprove(owner, req, { role: 'team_lead', teamId: 't1' })).toMatchObject({
      reason: 'role_not_grantable',
    });
  });

  it('팀장은 자기 팀으로 신청한 사람만 자기 팀으로', () => {
    expect(canApprove(lead, req, { role: 'planner', teamId: 't1' })).toEqual({ allowed: true });
    expect(canApprove(lead, { userId: 'new', teamId: 't2' }, { role: 'planner', teamId: 't1' })).toMatchObject({
      reason: 'other_team',
    });
    expect(canApprove(lead, req, { role: 'planner', teamId: 't2' })).toMatchObject({ reason: 'other_team' });
    expect(canApprove({ ...lead, ledTeamId: null }, req, { role: 'planner', teamId: 't1' })).toMatchObject({
      reason: 'other_team',
    });
  });

  it('플래너는 승인하지 못하고, 누구도 자기 자신은 승인하지 못한다', () => {
    expect(canApprove(planner, req, { role: 'planner', teamId: 't1' })).toMatchObject({ reason: 'not_permitted' });
    expect(canApprove(owner, { userId: 'own', teamId: null }, { role: 'planner', teamId: null })).toMatchObject({
      reason: 'self',
    });
  });

  it('배치: 관리자는 대표를 옮기지 못하고, 팀장은 자기 팀 안에서만', () => {
    const p = { userId: 'p1', role: 'planner' as const, teamId: 't1' };
    expect(canPlace(owner, p, 't2')).toEqual({ allowed: true });
    expect(canPlace(admin, { userId: 'own', role: 'owner', teamId: null }, null)).toMatchObject({
      reason: 'not_permitted',
    });
    expect(canPlace(lead, p, 't1')).toEqual({ allowed: true });
    expect(canPlace(lead, p, 't2')).toMatchObject({ reason: 'other_team' });
    expect(canPlace(lead, { ...p, teamId: 't2' }, 't1')).toMatchObject({ reason: 'other_team' });
    expect(canPlace(lead, { userId: 'lead', role: 'team_lead', teamId: 't1' }, 't1')).toMatchObject({
      reason: 'self',
    });
    expect(canPlace(planner, p, 't1')).toMatchObject({ reason: 'not_permitted' });
  });

  it('배치: 팀장의 팀은 임명으로만 바뀐다(같은 팀 안 상위자 변경은 된다)', () => {
    const l = { userId: 'lead', role: 'team_lead' as const, teamId: 't1' };
    expect(canPlace(owner, l, 't2')).toMatchObject({ reason: 'lead_moves_by_appointment' });
    expect(canPlace(owner, l, null)).toMatchObject({ reason: 'lead_moves_by_appointment' });
    expect(canPlace(owner, l, 't1')).toEqual({ allowed: true });
  });
});
