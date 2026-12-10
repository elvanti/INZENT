// 조직도 그래프 배치(순수): 트리를 d3-hierarchy 로 위→아래 배치해 React Flow 노드·간선으로 바꾼다.
import { hierarchy, tree } from 'd3-hierarchy';
import type { ChartNode } from './orgChart';

export const NODE_W = 208;
export const NODE_H = 76;
const GAP_X = 24;
const GAP_Y = 56;

export interface GraphNode {
  id: string;
  node: ChartNode;
  x: number;
  y: number;
}
export interface GraphEdge {
  id: string;
  source: string;
  target: string;
}

/** collapsed 에 든 사람의 아래는 그리지 않는다. 뿌리가 여럿이면(대표 여러 명 등) 보이지 않는 가상 뿌리 아래에 나란히 둔다 */
export function layoutGraph(roots: readonly ChartNode[], collapsed: ReadonlySet<string>) {
  type V = { node: ChartNode | null; children: V[] };
  const toV = (n: ChartNode): V => ({
    node: n,
    children: collapsed.has(n.member.userId) ? [] : n.children.map(toV),
  });
  const root = hierarchy<V>({ node: null, children: roots.map(toV) });
  tree<V>().nodeSize([NODE_W + GAP_X, NODE_H + GAP_Y])(root);

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  for (const d of root.descendants()) {
    if (!d.data.node) continue;
    const id = d.data.node.member.userId;
    // d3 좌표는 노드 가운데, React Flow 는 왼쪽 위. 가상 뿌리 한 단을 빼서 맨 위를 0 으로 둔다
    nodes.push({ id, node: d.data.node, x: d.x! - NODE_W / 2, y: (d.depth - 1) * (NODE_H + GAP_Y) });
    const parent = d.parent?.data.node;
    if (parent) edges.push({ id: `${parent.member.userId}>${id}`, source: parent.member.userId, target: id });
  }
  return { nodes, edges };
}
