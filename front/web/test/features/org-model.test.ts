import { describe, expect, it } from 'vitest';
import { layoutGraph, NODE_H } from '../../src/features/org/model/graphLayout';
import { chartTree, chunk, grantableRoles, parentCandidates, type Chart } from '../../src/features/org/model/orgChart';

// 조직 관리 화면의 순수 로직: 트리(직책·이름 순), 상위자 후보(순환 제외), 승인으로 줄 역할, 일괄 묶음, 그래프 배치
const chart: Chart = {
  teams: [{ id: 't1', name: '1팀', description: null, leaderUserId: 'L' }],
  members: [
    { userId: 'P2', name: '하설계', role: 'planner', teamId: 't1', parentUserId: 'L' },
    { userId: 'O', name: '대표', role: 'owner', teamId: null, parentUserId: null },
    { userId: 'L', name: '팀장', role: 'team_lead', teamId: 't1', parentUserId: 'O' },
    { userId: 'P1', name: '가설계', role: 'planner', teamId: 't1', parentUserId: 'L' },
    { userId: 'A', name: '보조', role: 'assistant', teamId: 't1', parentUserId: 'P1' },
  ],
};

describe('org model', () => {
  it('chartTree: 상위자 기준, 형제는 직책 → 이름 순, 팀 이름을 붙인다', () => {
    const [root] = chartTree(chart);
    expect(root!.member.userId).toBe('O');
    const lead = root!.children[0]!;
    expect(lead.teamName).toBe('1팀');
    expect(lead.children.map((c) => c.member.name)).toEqual(['가설계', '하설계']);
    expect(lead.children[0]!.children[0]!.member.userId).toBe('A');
  });

  it('parentCandidates: 본인과 본인 아래(순환)는 뺀다', () => {
    expect(parentCandidates(chart, 'L').map((m) => m.userId)).toEqual(['O']);
    expect(parentCandidates(chart, 'A').map((m) => m.userId)).toEqual(['O', 'L', 'P1', 'P2']);
  });

  it('grantableRoles: 대표자는 관리자까지, 관리자·팀장은 설계사·보조자만, 팀장은 이끄는 팀이 있어야', () => {
    expect(grantableRoles({ userId: 'O', role: 'owner', ledTeamId: null })).toEqual(['admin', 'planner', 'assistant']);
    expect(grantableRoles({ userId: 'X', role: 'admin', ledTeamId: null })).toEqual(['planner', 'assistant']);
    expect(grantableRoles({ userId: 'L', role: 'team_lead', ledTeamId: 't1' })).toEqual(['planner', 'assistant']);
    expect(grantableRoles({ userId: 'L', role: 'team_lead', ledTeamId: null })).toEqual([]);
    expect(grantableRoles({ userId: 'P1', role: 'planner', ledTeamId: null })).toEqual([]);
  });

  it('chunk: 서버 한도(100)로 나눈다', () => {
    const ids = Array.from({ length: 250 }, (_, i) => i);
    expect(chunk(ids).map((c) => c.length)).toEqual([100, 100, 50]);
    expect(chunk([])).toEqual([]);
  });

  it('layoutGraph: 깊이마다 한 단씩 내려가고 간선은 상위자→하위, 접은 사람 아래는 그리지 않는다', () => {
    const tree = chartTree(chart);
    const g = layoutGraph(tree, new Set());
    expect(g.nodes).toHaveLength(5);
    const y = Object.fromEntries(g.nodes.map((n) => [n.id, n.y]));
    expect(y.O).toBe(0);
    expect(y.L).toBeGreaterThan(NODE_H);
    expect(y.A).toBeGreaterThan(y.P1!);
    expect(g.edges.map((e) => e.id).sort()).toEqual(['L>P1', 'L>P2', 'O>L', 'P1>A']);
    const folded = layoutGraph(tree, new Set(['L']));
    expect(folded.nodes.map((n) => n.id)).toEqual(['O', 'L']);
    expect(folded.edges.map((e) => e.id)).toEqual(['O>L']);
  });

  it('layoutGraph: 뿌리가 여럿이면(대표자 여러 명) 같은 높이에 겹치지 않게 놓는다', () => {
    const two: Chart = {
      teams: [],
      members: [
        { userId: 'O1', name: '가', role: 'owner', teamId: null, parentUserId: null },
        { userId: 'O2', name: '나', role: 'owner', teamId: null, parentUserId: null },
      ],
    };
    const g = layoutGraph(chartTree(two), new Set());
    expect(g.nodes.map((n) => n.y)).toEqual([0, 0]);
    expect(g.nodes[0]!.x).not.toBe(g.nodes[1]!.x);
    expect(g.edges).toEqual([]);
  });
});
