import { useState } from 'react';

interface GroupExpansion {
  isOpen: (id: string) => boolean;
  setOpen: (ids: readonly string[], open: boolean) => void;
  resetFilter: () => void;
}

/** 管理默认收起的分组；筛选时全部展开，期间手动收起的分组单独记录，不影响用户原来的展开状态。 */
export function useGroupExpansion(filtering: boolean): GroupExpansion {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [filterExceptions, setFilterExceptions] = useState<ReadonlySet<string>>(new Set());

  return {
    isOpen: id => filtering ? !filterExceptions.has(id) : expanded.has(id),
    setOpen(ids, open) {
      const update = filtering ? setFilterExceptions : setExpanded;
      update(previous => {
        const next = new Set(previous);
        for (const id of ids) {
          if (filtering ? !open : open) next.add(id);
          else next.delete(id);
        }
        return next;
      });
    },
    resetFilter: () => setFilterExceptions(new Set()),
  };
}
