/**
 * 그룹 카드 컴포넌트(10단계).
 *
 * - 카드는 접혀 있고, 헤더를 클릭하면 펼쳐져 블록(contains 항목) 목록이 보인다.
 * - 묶음 카드(bundleTools)는 펼치면 도구 이름과 skill 수 목록이 보인다.
 * - 카드·블록 클릭은 SelectionProvider의 onSelect로 노드를 선택한다(상세 패널).
 * - selected가 true면 보드에서 해당 그룹을 하이라이트한다.
 */
import { useState } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { FlowGroup } from './toFlow';
import { KIND_LABELS, ORIGIN_LABELS, TOOL_STATUS_LABELS } from './labels';
import { useSelectNode } from './selection';

export type GroupCardNode = Node<FlowGroup, 'groupCard'>;

export function GroupCard({ data, selected }: NodeProps<GroupCardNode>) {
  const [expanded, setExpanded] = useState(false);
  const onSelect = useSelectNode();
  const totalChildren = data.children.length;

  return (
    <div
      className={`group-card kind-${data.groupKind}${selected ? ' is-selected' : ''}`}
      onClick={() => {
        setExpanded((v) => !v);
        onSelect(data.id);
      }}
    >
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <div className="card-head">
        <span className={`card-marker marker-${data.groupKind}`} aria-hidden="true" />
        <span className="card-name">{data.name}</span>
        {data.subtitle !== undefined && <span className="card-subtitle">{data.subtitle}</span>}
      </div>
      {data.status !== undefined && data.status !== 'installed' && (
        <span className={`badge badge-status status-${data.status}`}>
          {TOOL_STATUS_LABELS[data.status] ?? data.status}
        </span>
      )}
      {data.collapsedLabel !== undefined && <div className="card-collapsed">{data.collapsedLabel}</div>}
      {data.originBadges.length > 0 && (
        <div className="badge-row">
          {data.originBadges.map((b) => (
            <span key={b} className="badge badge-origin">
              {ORIGIN_LABELS[b] ?? b}
            </span>
          ))}
        </div>
      )}
      {data.sections.length > 0 && (
        <ul className="card-sections">
          {data.sections.map((s) => (
            <li key={s.key}>
              <span className="section-label">{s.label}</span>
              <span className="section-count">{s.count}</span>
            </li>
          ))}
        </ul>
      )}
      {expanded && data.bundleTools !== undefined && data.bundleTools.length > 0 && (
        <ul className="card-children">
          {data.bundleTools.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                className="child-row"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(t.id);
                }}
              >
                <span className="kind-tag tag-tool">{KIND_LABELS.tool}</span>
                <span className="child-name">{t.name}</span>
                <span className="muted">skill {t.skills}개</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {expanded && totalChildren > 0 && data.bundleTools === undefined && (
        <ul className="card-children">
          {data.children.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="child-row"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(c.id);
                }}
              >
                <span className={`kind-tag tag-${c.kind}`}>{KIND_LABELS[c.kind]}</span>
                <span className="child-name">{c.name}</span>
                {c.hasWarning && <span className="child-warn">경고</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </div>
  );
}
