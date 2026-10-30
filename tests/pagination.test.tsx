import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PaginationControls from '../src/components/Pagination';
import { usePagination } from '../src/components/usePagination';

describe('usePagination', () => {
  const rows = Array.from({ length: 60 }, (_, index) => index + 1);

  it('returns 25 rows per page and the total page count', () => {
    const { result } = renderHook(() => usePagination(rows));
    expect(result.current.pageItems).toHaveLength(25);
    expect(result.current.pageCount).toBe(3);
    act(() => result.current.setPage(3));
    expect(result.current.pageItems).toEqual(rows.slice(50));
  });

  it('moves back inside the range when the list shrinks', () => {
    const { result, rerender } = renderHook(({ items }) => usePagination(items), { initialProps: { items: rows } });
    act(() => result.current.setPage(3));
    rerender({ items: rows.slice(0, 10) });
    expect(result.current.page).toBe(1);
    expect(result.current.pageItems).toHaveLength(10);
  });
});

describe('PaginationControls', () => {
  it('renders nothing for a single page', () => {
    const { container } = render(<PaginationControls language="en" page={1} pageCount={1} total={5} onPage={() => undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('disables the edges and reports page changes', () => {
    const onPage = vi.fn();
    render(<PaginationControls language="en" page={1} pageCount={3} total={60} onPage={onPage} />);
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onPage).toHaveBeenCalledWith(2);
  });
});
