import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode };
type State = { failed: boolean };

export default class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Deliberately avoid exposing implementation details in the browser.
  }

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <main className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
          <section className="w-full max-w-md rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm" role="alert">
            <h1 className="font-bold text-[#1A365D]">تعذّر تحميل التطبيق</h1>
            <p className="mt-2 text-sm text-slate-600">حدث خطأ مؤقت. أعد تحميل الصفحة ثم حاول مرة أخرى.</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-[#1A365D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#132845] transition"
            >
              إعادة التحميل
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
