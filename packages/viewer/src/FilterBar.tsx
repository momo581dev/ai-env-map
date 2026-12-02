/**
 * 검색·필터 바(10단계, design.md 7절).
 * 상태 자체는 App이 소유하고(NodeFilter), 이 컴포넌트는 표시·입력만 한다.
 * 체크박스 영역은 접기/펼치기로 압축하며, 접힘 상태는 이 컴포넌트가 소유한다.
 */
import { useState } from 'react';
import type { NodeKind } from '@ai-env/schema';
import { KIND_LABELS } from './graph/labels';
import type { NodeFilter, ToolChoice } from './graph/filter';

export type KindChoice = { kind: NodeKind; count: number };

function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function CheckGroup({ items, checked, onToggle }: {
  items: readonly { value: string; label: string; count: number }[];
  checked: readonly string[];
  onToggle: (value: string) => void;
}) {
  return (
    <div className="check-group">
      {items.map((item) => (
        <label key={item.value} className="check-item">
          <input
            type="checkbox"
            checked={checked.includes(item.value)}
            onChange={() => onToggle(item.value)}
          />
          {item.label} <span className="muted">{item.count}</span>
        </label>
      ))}
    </div>
  );
}

export function FilterBar({ filter, onChange, kindChoices, toolChoices, groupTier3Links, onGroupTier3LinksChange }: {
  filter: NodeFilter;
  onChange: (f: NodeFilter) => void;
  kindChoices: KindChoice[];
  toolChoices: ToolChoice[];
  groupTier3Links: boolean;
  onGroupTier3LinksChange: (value: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const kinds = filter.kinds ?? [];
  const tools = filter.tools ?? [];
  return (
    <section className="filter-bar">
      <div className="filter-head">
        <input
          type="search"
          className="search-input"
          placeholder="이름 검색"
          value={filter.query ?? ''}
          onChange={(e) => onChange({ ...filter, query: e.target.value })}
          aria-label="이름 검색"
        />
        <button
          type="button"
          className="filter-toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '필터 접기' : '필터 펼치기'}
        </button>
      </div>
      <label className="check-item bundle-toggle">
        <input
          type="checkbox"
          checked={groupTier3Links}
          onChange={(e) => onGroupTier3LinksChange(e.target.checked)}
        />
        공유 링크 도구 묶기
      </label>
      {open && (
        <>
          <div className="filter-row">
            <span className="filter-title">종류</span>
            <CheckGroup
              items={kindChoices.map((c) => ({ value: c.kind, label: KIND_LABELS[c.kind], count: c.count }))}
              checked={kinds}
              onToggle={(v) => onChange({ ...filter, kinds: toggle(kinds, v as NodeKind) })}
            />
          </div>
          <div className="filter-row">
            <span className="filter-title">도구</span>
            <CheckGroup
              items={toolChoices.map((c) => ({ value: c.tool, label: c.label, count: c.count }))}
              checked={tools}
              onToggle={(v) => onChange({ ...filter, tools: toggle(tools, v as ToolChoice['tool']) })}
            />
          </div>
          <label className="check-item warnings-only">
            <input
              type="checkbox"
              checked={filter.warningsOnly === true}
              onChange={(e) => onChange({ ...filter, warningsOnly: e.target.checked })}
            />
            경고 있는 것만
          </label>
        </>
      )}
    </section>
  );
}
