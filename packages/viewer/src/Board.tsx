/**
 * React Flow 카드 보드(10단계, design.md 7절).
 *
 * - toFlow로 만든 그룹을 elkjs로 자동 배치한다(비동기). 저장된 드래그 위치가
 *   있으면 elk 결과보다 우선한다. 배치 적용·측정 완료 후 fitView(드래그 직후 제외).
 * - 컨테이너 실측 후 React Flow 렌더. 선택 시 해당 그룹으로 카메라 이동·하이라이트.
 *   "배치 초기화"는 보드 하단 우측. groupTier3Links 토글은 toFlow로 넘긴다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  Controls,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import type { ScanResult } from '@ai-env/schema';
import { GroupCard, type GroupCardNode } from './graph/GroupCard';
import { gridFallback, layoutGroups, type NodePosition } from './graph/layout';
import { clearPositions, loadPositions, savePositions } from './graph/positions';
import { SelectionProvider } from './graph/selection';
import { useContainerReady } from './graph/useContainerReady';
import { toFlow, type AggregatedEdge, type FlowGroup } from './graph/toFlow';

const nodeTypes = { groupCard: GroupCard };

type BoardNode = Node<FlowGroup, 'groupCard'>;
type BoardEdge = Edge<{ count: number; dashed: boolean }>;

function toNodes(groups: readonly FlowGroup[], positions: Record<string, NodePosition>): BoardNode[] {
  return groups.map((g) => ({
    id: g.id,
    type: 'groupCard',
    position: positions[g.id] ?? { x: 0, y: 0 },
    data: g,
  }));
}

function toEdge(e: AggregatedEdge): BoardEdge {
  return { id: e.id, source: e.source, target: e.target, label: `${e.count}개`, className: e.dashed ? 'edge-dashed' : 'edge-solid' };
}

function BoardInner({ result, selectedNodeId, onSelect, groupTier3Links }: { result: ScanResult; selectedNodeId: string | null; onSelect: (nodeId: string) => void; groupTier3Links: boolean }) {
  const flow = useMemo(() => toFlow(result, { groupTier3Links }), [result, groupTier3Links]);
  const [nodes, setNodes, onNodesChange] = useNodesState<BoardNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<BoardEdge>([]);
  const [layoutTick, setLayoutTick] = useState(0);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const containerReady = useContainerReady(containerRef);
  const { fitView, setCenter, getZoom, getNode } = useReactFlow();
  const nodesInitialized = useNodesInitialized();

  // 선택 하이라이트는 렌더 시점에 붙여, 선택 변화가 elk 재배치를 유발하지 않게 한다.
  const displayNodes = useMemo(() => nodes.map((n) => ({ ...n, selected: n.id === selectedNodeId })), [nodes, selectedNodeId]);

  useEffect(() => {
    setEdges(flow.edges.map(toEdge));
  }, [flow, setEdges]);

  useEffect(() => {
    let alive = true;
    const apply = (positions: Record<string, NodePosition>) => {
      if (!alive) return;
      setNodes(toNodes(flow.groups, positions));
      setLayoutVersion((v) => v + 1);
    };
    layoutGroups(flow.groups, flow.edges)
      .then((elkPositions) => {
        // 저장된 드래그 위치가 elk 결과보다 우선한다.
        apply({ ...elkPositions, ...loadPositions() });
      })
      .catch(() => apply(gridFallback(flow.groups)));
    return () => {
      alive = false;
    };
  }, [flow, layoutTick, setNodes]);

  // 배치 결과가 적용되고 노드 측정이 끝나면 카메라를 화면에 맞춘다(드래그에는 미적용).
  useEffect(() => {
    if (containerReady && nodesInitialized && layoutVersion > 0) {
      void fitView({ padding: 0.15, maxZoom: 1.2 });
    }
  }, [containerReady, nodesInitialized, layoutVersion, fitView]);

  // 선택 변경 시 소유 그룹으로 카메라를 옮긴다. 위치는 getNode로 읽어 드래그 중 재중심을 피한다.
  useEffect(() => {
    if (selectedNodeId === null) return;
    const group = flow.groups.find((g) => g.id === selectedNodeId || g.children.some((c) => c.id === selectedNodeId));
    if (group === undefined) return;
    const node = getNode(group.id);
    if (node === undefined) return;
    void setCenter(node.position.x + group.size.width / 2, node.position.y + group.size.height / 2, { zoom: getZoom(), duration: 300 });
  }, [selectedNodeId, flow, getNode, setCenter, getZoom]);

  const onNodeDragStop = useCallback((_event: MouseEvent | TouchEvent, _node: BoardNode, dragged: readonly BoardNode[]) => {
    // 드래그한 노드만 기존 저장값에 병합한다(보이는 노드 전체로 덮지 않는다).
    const stored = loadPositions();
    for (const n of dragged) stored[n.id] = { x: n.position.x, y: n.position.y };
    savePositions(stored);
  }, []);

  const resetLayout = useCallback(() => {
    clearPositions();
    setLayoutTick((t) => t + 1);
  }, []);

  return (
    <div className="board" ref={containerRef}>
      {containerReady && (
        <ReactFlow
          nodes={displayNodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStop={onNodeDragStop}
          onNodeClick={(_, n) => onSelect(n.id)}
          minZoom={0.1}
        >
          <Background />
          <Controls />
          <Panel position="bottom-right">
            <button type="button" onClick={resetLayout}>
              배치 초기화
            </button>
          </Panel>
        </ReactFlow>
      )}
    </div>
  );
}

export function Board({ result, selectedNodeId, onSelect, groupTier3Links }: { result: ScanResult; selectedNodeId: string | null; onSelect: (nodeId: string) => void; groupTier3Links: boolean }) {
  return (
    <ReactFlowProvider>
      <SelectionProvider onSelect={onSelect}>
        <BoardInner result={result} selectedNodeId={selectedNodeId} onSelect={onSelect} groupTier3Links={groupTier3Links} />
      </SelectionProvider>
    </ReactFlowProvider>
  );
}
