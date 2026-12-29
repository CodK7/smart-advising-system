import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from '../api';

const copy = {
  ar: {
    title: 'إشعار الخصوصية للمستشار الذكي',
    intro: 'قبل استخدام المستشار الذكي، يرجى الاطلاع على كيفية التعامل مع بياناتك:',
    points: [
      'يُرسَل سؤالك مع ملخص من البيانات الأكاديمية المتاحة لحسابك (مثل المعدل والمقررات والخطة الدراسية) إلى خدمة Google Gemini لتوليد الإجابة.',
      'تُحفظ محادثاتك في النظام لمدة 90 يومًا ثم تُحذف تلقائيًا، ويمكنك حذفها في أي وقت.',
      'الحد الأقصى 40 رسالة يوميًا لكل مستخدم.',
      'قد تحتوي الإجابات على أخطاء؛ راجع مرشدك الأكاديمي قبل اتخاذ قرارات التسجيل.',
      'يمكنك سحب موافقتك في أي وقت، وسيؤدي ذلك إلى حذف محادثاتك المحفوظة.',
    ],
    accept: 'أوافق وأبدأ',
    failed: 'تعذّر حفظ الموافقة. حاول مرة أخرى.',
    withdraw: 'سحب الموافقة وحذف محادثاتي',
    confirmWithdraw: 'سحب الموافقة سيحذف جميع محادثاتك المحفوظة. هل تريد المتابعة؟',
    withdrawFailed: 'تعذّر سحب الموافقة. حاول مرة أخرى.',
  },
  en: {
    title: 'AI advisor privacy notice',
    intro: 'Before you use the AI advisor, please review how your data is handled:',
    points: [
      'Your question is sent, together with a summary of the academic data available to your account (such as GPA, courses and study plan), to Google Gemini to generate the answer.',
      'Your conversations are stored in the system for 90 days and then deleted automatically. You can delete them at any time.',
      'Each user may send up to 40 messages per day.',
      'Answers may contain mistakes; check with your academic advisor before making registration decisions.',
      'You can withdraw your consent at any time, which deletes your stored conversations.',
    ],
    accept: 'I agree, continue',
    failed: 'Your consent could not be saved. Please try again.',
    withdraw: 'Withdraw consent and delete my chats',
    confirmWithdraw: 'Withdrawing consent deletes all of your stored conversations. Continue?',
    withdrawFailed: 'Consent could not be withdrawn. Please try again.',
  },
} as const;

export default function AiPrivacyNotice({ language, onAccepted }: { language: 'ar' | 'en'; onAccepted: () => void }) {
  const t = copy[language];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const accept = async () => {
    setBusy(true);
    setError('');
    try {
      await api.setAiConsent(true);
      onAccepted();
    } catch {
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="bg-white rounded-xl border border-slate-200 p-6 max-w-2xl"
      aria-labelledby="ai-privacy-title"
    >
      <div className="flex items-center gap-3 mb-3">
        <div className="bg-[#1A365D] p-2 rounded-lg text-white"><ShieldCheck size={18} aria-hidden /></div>
        <h2 id="ai-privacy-title" className="font-bold text-[#1A365D] text-base">{t.title}</h2>
      </div>
      <p className="text-sm text-slate-700 mb-2">{t.intro}</p>
      <ul className="list-disc ps-5 space-y-1.5 text-sm text-slate-700 mb-4">
        {t.points.map((point) => <li key={point}>{point}</li>)}
      </ul>
      {error && <p className="text-sm text-red-700 mb-3" role="alert">{error}</p>}
      <button
        type="button"
        onClick={() => void accept()}
        disabled={busy}
        className="h-11 px-5 rounded-lg bg-[#1A365D] hover:bg-[#132845] disabled:opacity-50 text-white text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1A365D]"
      >
        {t.accept}
      </button>
    </section>
  );
}

/** Small control shown under the chat box: withdraw consent and delete saved chats. */
export function AiConsentWithdraw({ language, onWithdrawn }: { language: 'ar' | 'en'; onWithdrawn: () => void }) {
  const t = copy[language];
  const [error, setError] = useState('');

  const withdraw = async () => {
    if (!window.confirm(t.confirmWithdraw)) return;
    setError('');
    try {
      await api.setAiConsent(false);
      onWithdrawn();
    } catch {
      setError(t.withdrawFailed);
    }
  };

  return (
    <div className="px-3 pb-2 text-xs text-slate-700 shrink-0">
      <button
        type="button"
        onClick={() => void withdraw()}
        className="underline hover:text-[#1A365D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1A365D] rounded"
      >
        {t.withdraw}
      </button>
      {error && <span className="ms-2 text-red-700" role="alert">{error}</span>}
    </div>
  );
}
