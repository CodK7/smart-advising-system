const copy = {
  ar: { previous: 'السابق', next: 'التالي', page: 'صفحة', of: 'من', total: 'الإجمالي' },
  en: { previous: 'Previous', next: 'Next', page: 'Page', of: 'of', total: 'Total' },
} as const;

const buttonClass =
  'rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1A365D]';

export default function PaginationControls({
  language,
  page,
  pageCount,
  total,
  onPage,
}: {
  language: 'ar' | 'en';
  page: number;
  pageCount: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const t = copy[language];
  if (pageCount <= 1) return null;
  return (
    <nav aria-label={language === 'ar' ? 'تصفح الصفحات' : 'Pagination'} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-sm text-slate-700">
      <span>{t.page} {page} {t.of} {pageCount} · {t.total}: {total}</span>
      <span className="flex gap-2">
        <button type="button" className={buttonClass} disabled={page <= 1} onClick={() => onPage(page - 1)}>{t.previous}</button>
        <button type="button" className={buttonClass} disabled={page >= pageCount} onClick={() => onPage(page + 1)}>{t.next}</button>
      </span>
    </nav>
  );
}
