import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { AuditEntry } from '../data';

const copy = {
  ar: {
    title: 'سجل التدقيق',
    intro: 'آخر العمليات الحساسة على النظام (تسجيل الدخول، كلمات المرور، الحسابات، الإعدادات، بيانات الطلاب). السجل للقراءة فقط.',
    actor: 'بواسطة',
    target: 'الهدف',
    empty: 'لا توجد سجلات بعد.',
    more: 'عرض الأقدم',
    failed: 'تعذّر تحميل سجل التدقيق.',
    system: 'النظام',
  },
  en: {
    title: 'Audit log',
    intro: 'Recent sensitive operations (sign-ins, passwords, accounts, settings, student records). The log is read-only.',
    actor: 'By',
    target: 'Target',
    empty: 'No entries yet.',
    more: 'Show older',
    failed: 'The audit log could not be loaded.',
    system: 'System',
  },
} as const;

export default function AuditPanel({ language }: { language: 'ar' | 'en' }) {
  const t = copy[language];
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (before?: number) => {
    setLoading(true);
    setError('');
    try {
      const page = await api.auditLog(before);
      setEntries((current) => (before ? [...current, ...page.entries] : page.entries));
      setNextBefore(page.nextBefore);
    } catch {
      setError(t.failed);
    } finally {
      setLoading(false);
    }
  }, [t.failed]);

  useEffect(() => { void load(); }, [load]);

  return (
    <section aria-labelledby="audit-title" className="mt-8 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <h2 id="audit-title" className="text-lg font-bold text-slate-900">{t.title}</h2>
      <p className="mt-1 text-sm text-slate-700">{t.intro}</p>
      {error && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {!error && !loading && entries.length === 0 && <p className="mt-3 text-sm text-slate-700">{t.empty}</p>}
      <ul className="mt-4 divide-y divide-slate-100">
        {entries.map((entry) => (
          <li key={entry.id} className="flex flex-col gap-0.5 py-2 text-sm sm:flex-row sm:items-baseline sm:gap-4">
            <time dir="ltr" className="shrink-0 text-xs text-slate-700 sm:w-44" dateTime={entry.createdAt}>{entry.createdAt}</time>
            <span className="font-mono font-semibold text-slate-900">{entry.action}</span>
            <span className="text-slate-700">
              {t.actor}: {entry.actorId ?? t.system}
              {entry.targetId ? ` · ${t.target}: ${entry.targetId}` : ''}
            </span>
          </li>
        ))}
      </ul>
      {nextBefore !== null && (
        <button
          type="button"
          disabled={loading}
          onClick={() => void load(nextBefore)}
          className="mt-3 rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1A365D] disabled:opacity-50"
        >
          {t.more}
        </button>
      )}
    </section>
  );
}
