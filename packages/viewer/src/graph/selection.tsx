/**
 * 노드 선택 컨텍스트(10단계).
 *
 * React Flow의 data에 콜백을 넣지 않기 위해(GroupCard data는 순수 FlowGroup),
 * 그룹 카드에서 상세 선택 콜백을 컨텍스트로 받는다. Provider는 React Flow
 * 뷰 안에 있어야 한다.
 */
import { createContext, useContext, type ReactNode } from 'react';

const SelectContext = createContext<(nodeId: string) => void>(() => undefined);

export function SelectionProvider({ onSelect, children }: { onSelect: (nodeId: string) => void; children: ReactNode }) {
  return <SelectContext.Provider value={onSelect}>{children}</SelectContext.Provider>;
}

export function useSelectNode(): (nodeId: string) => void {
  return useContext(SelectContext);
}
