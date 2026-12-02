/**
 * 그룹 카드 컴포넌트(9b 단계). 이모지 대신 kind별 색상 CSS 표식을 쓴다.
 * 블록은 종류별 접힘 목록(개수 라벨)으로 보여준다(design.md 7절).
 */
import { Handle, Position } from '@xyflow/react';
import type { Node, NodeProps } from '@xyflow/react';
import type { FlowGroup } from './toFlow';

export type GroupCardNode = Node<FlowGroup, 'groupCard'>;

const STATUS_LABELS: Record<string, string> = {
  'not-installed': '미설치',
  error: '오류',
};

const ORIGIN_LABELS: Record<string, string> = {
  global: '전역',
  project: '프로젝트',
  'project-local': '프로젝트 전용',
  plugin: '플러그인',
  shared: '공유',
};

export function GroupCard({ data }: NodeProps<GroupCardNode>) {
  return (
    <div className={`group-card kind-${data.groupKind}`}>
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <div className="card-head">
        <span className={`card-marker marker-${data.groupKind}`} aria-hidden="true" />
        <span className="card-name">{data.name}</span>
        {data.subtitle !== undefined && <span className="card-subtitle">{data.subtitle}</span>}
      </div>
      {data.status !== undefined && data.status !== 'installed' && (
        <span className={`badge badge-status status-${data.status}`}>
          {STATUS_LABELS[data.status] ?? data.status}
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
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </div>
  );
}
