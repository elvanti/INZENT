// 조직도 그래프(React Flow). 배치는 model/graphLayout(d3-hierarchy), 끌어 옮기기·연결은 끈다(구조 변경은 [배치]로만).
// base.css 는 빌드 때 정적 CSS 로 묶인다(실행 중 <style> 주입 없음 → CSP style-src 'self' 통과).
import '@xyflow/react/dist/base.css';
import { useMemo } from 'react';
import {
  Controls,
  Handle,
  Position,
  ReactFlow,
  type AriaLabelConfig,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { Badge, Button } from '@inzent/ui';
import { ROLE_LABELS } from '../../auth';
import { layoutGraph, NODE_H, NODE_W } from '../model/graphLayout';
import type { ChartMember, ChartNode } from '../model/orgChart';
import styles from './OrgGraph.module.css';

type MemberData = {
  node: ChartNode;
  open: boolean;
  onToggle: (id: string) => void;
  onPlace: ((m: ChartMember) => void) | null;
};
type MemberNode = Node<MemberData, 'member'>;

function MemberCard({ data }: NodeProps<MemberNode>) {
  const { node, open, onToggle, onPlace } = data;
  const m = node.member;
  return (
    <div className={styles.card} data-role={m.role}>
      <Handle type="target" position={Position.Top} isConnectable={false} className={styles.handle} />
      <div className={styles.head}>
        <strong className={styles.name}>{m.name}</strong>
        <Badge tone={m.role === 'owner' || m.role === 'team_lead' ? 'info' : 'neutral'}>{ROLE_LABELS[m.role]}</Badge>
      </div>
      <div className={styles.foot}>
        <span className={styles.team}>{node.teamName ?? '팀 없음'}</span>
        {node.children.length ? (
          <button
            type="button"
            className={`${styles.toggle} nodrag`}
            aria-expanded={open}
            aria-label={`${m.name} 아래 ${node.children.length}명 ${open ? '접기' : '펼치기'}`}
            onClick={() => onToggle(m.userId)}
          >
            {open ? '−' : `+${node.children.length}`}
          </button>
        ) : null}
        {onPlace ? (
          <Button variant="ghost" className="nodrag" aria-label={`${m.name} 배치 바꾸기`} onClick={() => onPlace(m)}>
            배치
          </Button>
        ) : null}
      </div>
      <Handle type="source" position={Position.Bottom} isConnectable={false} className={styles.handle} />
    </div>
  );
}

const nodeTypes = { member: MemberCard };

// 라이브러리 기본 접근성 문구는 영어다. 끌기·선택을 끈 화면이라 노드·간선 안내는 조직도 설명으로 바꾼다
const ARIA_LABELS: Partial<AriaLabelConfig> = {
  'node.a11yDescription.default': '조직도의 사람 카드입니다. 카드 안 버튼으로 하위를 접거나 배치를 바꿉니다.',
  'node.a11yDescription.keyboardDisabled': '조직도의 사람 카드입니다.',
  'edge.a11yDescription.default': '상위자에서 하위 구성원으로 이어지는 선입니다.',
  'controls.ariaLabel': '조직도 확대·축소',
  'controls.zoomIn.ariaLabel': '확대',
  'controls.zoomOut.ariaLabel': '축소',
  'controls.fitView.ariaLabel': '화면에 맞추기',
};

export function OrgGraph({
  roots,
  collapsed,
  onToggle,
  placeable,
  onPlace,
}: {
  roots: readonly ChartNode[];
  collapsed: ReadonlySet<string>;
  onToggle: (id: string) => void;
  placeable: (m: ChartMember) => boolean;
  onPlace: (m: ChartMember) => void;
}) {
  const { nodes, edges } = useMemo(() => {
    const g = layoutGraph(roots, collapsed);
    const nodes: MemberNode[] = g.nodes.map((n) => ({
      id: n.id,
      type: 'member',
      position: { x: n.x, y: n.y },
      width: NODE_W,
      height: NODE_H,
      draggable: false,
      connectable: false,
      data: {
        node: n.node,
        open: !collapsed.has(n.id),
        onToggle,
        onPlace: placeable(n.node.member) ? onPlace : null,
      },
    }));
    const edges: Edge[] = g.edges.map((e) => ({ ...e, type: 'smoothstep', selectable: false }));
    return { nodes, edges };
  }, [roots, collapsed, onToggle, placeable, onPlace]);

  return (
    <div className={styles.canvas}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        fitView
        // 여백은 단위를 붙인다(숫자만 주면 이 버전에서는 여백이 생기지 않았다)
        fitViewOptions={{ padding: '8%', maxZoom: 1 }}
        minZoom={0.1}
        maxZoom={1.5}
        // 바깥 사이트로 가는 링크를 두지 않는다(외부 URL 금지)
        proOptions={{ hideAttribution: true }}
        ariaLabelConfig={ARIA_LABELS}
        aria-label="조직도 그래프"
      >
        {/* 왼쪽 아래 기본 자리는 맨 아래 왼쪽 사람 카드와 겹친다 */}
        <Controls position="top-right" showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
