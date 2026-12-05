import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ComplaintStatus, WarrantyStatus } from '../../types/cms';

interface ToastItem {
  id: string;
  title: string;
  variant: 'success' | 'error' | 'info';
}

interface ToastContextValue {
  pushToast: (title: string, variant?: 'success' | 'error' | 'info') => void;
}

const ToastContext = createContext<ToastContextValue>({
  pushToast: () => {},
});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((title: string, variant: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, title, variant }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismiss = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-20 lg:bottom-5 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)]"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-xl transition-all ${
              t.variant === 'error'
                ? 'bg-white dark:bg-slate-900 border-red-300 dark:border-red-800 text-red-800 dark:text-red-200'
                : t.variant === 'success'
                  ? 'bg-white dark:bg-slate-900 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
            }`}
          >
            {t.variant === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
            ) : t.variant === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Info className="h-4 w-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
            )}
            <span className="flex-1 leading-snug">{t.title}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
          <div className="max-w-md w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Application Error
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 break-words">
              {this.state.error.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="btn-3d-primary rounded-lg px-4 py-2 text-sm font-medium"
            >
              Try Again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function StatusText({ status }: { status: ComplaintStatus | string }) {
  const colorMap: Record<string, string> = {
    Resolved: 'text-emerald-700 dark:text-emerald-400',
    Closed: 'text-slate-600 dark:text-slate-400',
    Approved: 'text-emerald-700 dark:text-emerald-400',
    Received: 'text-emerald-700 dark:text-emerald-400',
    New: 'text-blue-700 dark:text-blue-400',
    'Warranty Verified': 'text-blue-700 dark:text-blue-400',
    'Technician Assigned': 'text-indigo-700 dark:text-indigo-400',
    'Visit Scheduled': 'text-indigo-700 dark:text-indigo-400',
    'Visit Done': 'text-amber-700 dark:text-amber-400',
    'Quotation Pending': 'text-amber-700 dark:text-amber-400',
    'Quotation Submitted': 'text-amber-700 dark:text-amber-400',
    Pending: 'text-amber-700 dark:text-amber-400',
    Partial: 'text-amber-700 dark:text-amber-400',
    Reopened: 'text-red-700 dark:text-red-400',
    Rejected: 'text-red-700 dark:text-red-400',
    Cancelled: 'text-slate-500 dark:text-slate-500',
  };

  return (
    <span className={`font-medium whitespace-nowrap ${colorMap[status] || 'text-slate-700 dark:text-slate-300'}`}>
      {status}
    </span>
  );
}

export function WarrantyText({ status }: { status: WarrantyStatus }) {
  return (
    <span
      className={`font-medium whitespace-nowrap ${
        status === 'In Warranty'
          ? 'text-emerald-700 dark:text-emerald-400'
          : 'text-red-700 dark:text-red-400'
      }`}
    >
      {status}
    </span>
  );
}

export function TableSkeleton({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="divide-y divide-slate-200 dark:divide-slate-800">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="grid gap-4 px-4 py-3.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {Array.from({ length: cols }).map((__, c) => (
              <div
                key={c}
                className="h-4 rounded bg-slate-200/80 dark:bg-slate-800"
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-12 text-center">
      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
        {description}
      </p>
      {actionLabel && onAction && (
        <div className="mt-5">
          <button
            type="button"
            onClick={onAction}
            className="btn-3d-primary rounded-lg px-4 py-2.5 text-sm font-medium min-h-[44px]"
          >
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
}
