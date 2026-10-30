import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { ManagedAccount } from '../data';

const copy = {
  ar: {
    title: 'إدارة الحسابات',
    intro: 'إعادة تعيين كلمة المرور تُنشئ كلمة مؤقتة عشوائية تظهر مرة واحدة فقط. تعطيل الحساب يمنع الدخول دون حذف أي بيانات.',
    reset: 'إعادة تعيين كلمة المرور',
    disable: 'تعطيل',
    enable: 'تفعيل',
    disabled: 'معطّل',
    forced: 'تغيير مطلوب',
    temp: 'كلمة المرور المؤقتة (تظهر مرة واحدة):',
    dismiss: 'إخفاء',
    failed: 'تعذّر تنفيذ العملية.',
    cols: ['الاسم', 'الدور', 'الحالة', 'إجراءات'],
    confirmReset: 'إعادة تعيين كلمة المرور لهذا الحساب؟ ستنتهي جلساته الحالية.',
  },
  en: {
    title: 'Account management',
    intro: 'A reset creates a random temporary password that is shown only once. Disabling blocks sign-in without deleting any data.',
    reset: 'Reset password',
    disable: 'Disable',
    enable: 'Enable',
    disabled: 'Disabled',
    forced: 'Change required',
    temp: 'Temporary password (shown once):',
    dismiss: 'Hide',
    failed: 'The operation failed.',
    cols: ['Name', 'Role', 'Status', 'Actions'],
    confirmReset: 'Reset the password for this account? Its current sessions will end.',
  },
} as const;

const buttonClass = 'rounded border border-slate-300 px-2 py-1 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1A365D]';

export default function AccountsPanel({ language, currentUserId }: { language: 'ar' | 'en'; currentUserId: string }) {
  const t = copy[language];
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const [issued, setIssued] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setAccounts((await api.accounts()).accounts);
    } catch {
      setError(t.failed);
    }
  }, [t.failed]);

  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<void>) => {
    setError('');
    try {
      await action();
      await load();
    } catch {
      setError(t.failed);
    }
  };

  return (
    <section aria-labelledby="accounts-title" className="mt-8 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <h2 id="accounts-title" className="text-lg font-bold text-slate-900">{t.title}</h2>
      <p className="mt-1 text-sm text-slate-700">{t.intro}</p>
      {error && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {issued && (
        <div role="status" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-slate-900">
          <span>{t.temp} </span>
          <code dir="ltr" className="font-mono font-bold">{issued}</code>
          <button type="button" onClick={() => setIssued(null)} className="ms-3 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1A365D]">{t.dismiss}</button>
        </div>
      )}
      <ul className="mt-4 divide-y divide-slate-100 md:hidden" aria-label={t.title}>
        {accounts.map((account) => (
          <li key={account.id} className="py-3 text-sm">
            <p className="font-medium text-slate-900">{account.name}</p>
            <p className="text-xs text-slate-700">{account.role} · {!account.isActive ? t.disabled : account.mustChangePassword ? t.forced : '✓'}</p>
            {account.id !== currentUserId && (
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={buttonClass}
                  onClick={() => {
                    if (window.confirm(t.confirmReset)) {
                      void run(async () => { setIssued((await api.resetAccountPassword(account.id)).temporaryPassword); });
                    }
                  }}
                >{t.reset}</button>
                <button
                  type="button"
                  className={buttonClass}
                  onClick={() => void run(async () => { await api.setAccountActive(account.id, !account.isActive); })}
                >{account.isActive ? t.disable : t.enable}</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-4 hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr>{t.cols.map((column) => <th key={column} scope="col" className="px-2 py-2 text-start font-semibold text-slate-700">{column}</th>)}</tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.id} className="border-t border-slate-100">
                <td className="px-2 py-2">{account.name}</td>
                <td className="px-2 py-2">{account.role}</td>
                <td className="px-2 py-2">{!account.isActive ? t.disabled : account.mustChangePassword ? t.forced : '✓'}</td>
                <td className="px-2 py-2">
                  {account.id !== currentUserId && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={buttonClass}
                        onClick={() => {
                          if (window.confirm(t.confirmReset)) {
                            void run(async () => { setIssued((await api.resetAccountPassword(account.id)).temporaryPassword); });
                          }
                        }}
                      >{t.reset}</button>
                      <button
                        type="button"
                        className={buttonClass}
                        onClick={() => void run(async () => { await api.setAccountActive(account.id, !account.isActive); })}
                      >{account.isActive ? t.disable : t.enable}</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
