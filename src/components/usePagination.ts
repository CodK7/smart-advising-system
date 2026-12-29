import { useEffect, useState } from 'react';

export const PAGE_SIZE = 25;

/** Client-side paging over an already loaded list. Returns to page 1 when the list changes size. */
export function usePagination<T>(items: readonly T[], pageSize = PAGE_SIZE) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  useEffect(() => {
    setPage((current) => Math.min(current, pageCount));
  }, [pageCount]);
  const start = (Math.min(page, pageCount) - 1) * pageSize;
  return { page: Math.min(page, pageCount), pageCount, setPage, pageItems: items.slice(start, start + pageSize), total: items.length };
}
