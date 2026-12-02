/**
 * React Flow 카드 보드(9b 단계, design.md 7절).
 *
 * - toFlow로 만든 그룹을 elkjs로 자동 배치한다(비동기).
 * - 저장된 드래그 위치가 있으면 elk 결과보다 우선한다.
 * - 드래그가 끝나면 위치를 localStorage에 저장하고, "배치 초기화"로 지운다.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
} from '@xyflow/react';
import type { ScanResult } from '@ai-env/schema';
import { GroupCard, type GroupCardNode } from './graph/GroupCard';
import { gridFallback, layoutGroups, type NodePosition } from './graph/layout';
import { clearPositions, loadPositions, savePositions } from './graph/positions';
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
  return {
    id: e.id,
    source: e.source,
    target: e.target,
    label: `${e.count}개`,
    className: e.dashed ? 'edge-dashed' : 'edge-solid',
  };
}

function BoardInner({ result }: { result: ScanResult }) {
  const flow = useMemo(() => toFlow(result), [result]);
  const [nodes, setNodes, onNodesChange] = useNodesState<BoardNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<BoardEdge>([]);
  const [layoutTick, setLayoutTick] = useState(0);

  useEffect(() => {
    setEdges(flow.edges.map(toEdge));
  }, [flow, setEdges]);

  useEffect(() => {
    let alive = true;
    const apply = (positions: Record<string, NodePosition>) => {
      if (alive) setNodes(toNodes(flow.groups, positions));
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

  const onNodeDragStop = useCallback(() => {
    const stored: Record<string, { x: number; y: number }> = {};
    for (const n of nodes) stored[n.id] = n.position;
    savePositions(stored);
  }, [nodes]);

  const resetLayout = useCallback(() => {
    clearPositions();
    setLayoutTick((t) => t + 1);
  }, []);

  return (
    <div className="board">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStop={onNodeDragStop}
        fitView
        minZoom={0.2}
      >
        <Background />
        <Controls />
        <Panel position="top-right">
          <button type="button" onClick={resetLayout}>
            배치 초기화
          </button>
        </Panel>
      </ReactFlow>
    </div>
  );
}

export function Board({ result }: { result: ScanResult }) {
  return (
    <ReactFlowProvider>
      <BoardInner result={result} />
    </ReactFlowProvider>
  );
}
