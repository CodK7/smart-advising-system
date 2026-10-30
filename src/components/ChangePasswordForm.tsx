import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { api } from '../api';

interface Props {
  language: 'ar' | 'en';
  /** Shown above the form when the change is mandatory (first sign-in or admin reset). */
  forced: boolean;
  onChanged: () => void;
  onLogout: () => void;
}

const copy = {
  ar: {
    title: 'تغيير كلمة المرور',
    forced: 'يجب تغيير كلمة المرور المؤقتة قبل متابعة استخدام النظام.',
    current: 'كلمة المرور الحالية',
    next: 'كلمة المرور الجديدة (12 حرفًا على الأقل)',
    confirm: 'تأكيد كلمة المرور الجديدة',
    submit: 'حفظ كلمة المرور',
    logout: 'تسجيل الخروج',
    mismatch: 'كلمتا المرور الجديدتان غير متطابقتين.',
    generic: 'تعذّر تغيير كلمة المرور. حاول مرة أخرى.',
    codes: {
      INVALID_CURRENT_PASSWORD: 'كلمة المرور الحالية غير صحيحة.',
      PASSWORD_TOO_SHORT: 'يجب ألا تقل كلمة المرور عن 12 حرفًا.',
      PASSWORD_TOO_LONG: 'كلمة المرور طويلة جدًا.',
      PASSWORD_COMPLEXITY: 'يجب أن تحتوي على حرف ورقم ورمز.',
      PASSWORD_UNCHANGED: 'يجب أن تختلف كلمة المرور الجديدة عن الحالية.',
      RATE_LIMITED: 'محاولات كثيرة. حاول لاحقًا.',
    } as Record<string, string>,
  },
  en: {
    title: 'Change password',
    forced: 'You must replace your temporary password before you can continue.',
    current: 'Current password',
    next: 'New password (at least 12 characters)',
    confirm: 'Confirm new password',
    submit: 'Save password',
    logout: 'Sign out',
    mismatch: 'The new passwords do not match.',
    generic: 'The password could not be changed. Please try again.',
    codes: {
      INVALID_CURRENT_PASSWORD: 'The current password is incorrect.',
      PASSWORD_TOO_SHORT: 'The password must be at least 12 characters.',
      PASSWORD_TOO_LONG: 'The password is too long.',
      PASSWORD_COMPLEXITY: 'Include a letter, a digit, and a symbol.',
      PASSWORD_UNCHANGED: 'The new password must differ from the current one.',
      RATE_LIMITED: 'Too many attempts. Try again later.',
    } as Record<string, string>,
  },
} as const;

export default function ChangePasswordForm({ language, forced, onChanged, onLogout }: Props) {
  const t = copy[language];
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (next !== confirm) {
      setError(t.mismatch);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.changePassword(current, next);
      onChanged();
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
      setError(t.codes[code] ?? t.generic);
    } finally {
      setBusy(false);
    }
  };

  const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1A365D]';
  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-50 px-4" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <form onSubmit={submit} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-lg space-y-4" aria-labelledby="change-password-title">
        <div className="flex items-center gap-2 text-[#1A365D]">
          <KeyRound aria-hidden="true" className="h-5 w-5" />
          <h1 id="change-password-title" className="text-xl font-bold">{t.title}</h1>
        </div>
        {forced && <p className="text-sm text-slate-700">{t.forced}</p>}
        <label className="block text-sm font-medium text-slate-700">
          {t.current}
          <input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} className={input} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          {t.next}
          <input type="password" autoComplete="new-password" required minLength={12} value={next} onChange={(e) => setNext(e.target.value)} className={input} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          {t.confirm}
          <input type="password" autoComplete="new-password" required minLength={12} value={confirm} onChange={(e) => setConfirm(e.target.value)} className={input} />
        </label>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <div className="flex gap-3">
          <button type="submit" disabled={busy} className="flex-1 rounded-lg bg-[#1A365D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#132845] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1A365D]">
            {t.submit}
          </button>
          <button type="button" onClick={onLogout} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1A365D]">
            {t.logout}
          </button>
        </div>
      </form>
    </main>
  );
}
