import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, X, XCircle } from 'lucide-react';

export interface ToastNotice {
  id: number;
  title: string;
  body: string;
  kind?: 'success' | 'error' | 'info';
}

export function ToastStack({ toast, onDismiss }: { toast: ToastNotice | null; onDismiss: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(onDismiss, 4200);
    return () => window.clearTimeout(timer);
  }, [toast?.id, onDismiss]);

  return (
    <div className="pointer-events-none fixed right-5 top-5 z-[80] flex w-[min(380px,calc(100vw-2.5rem))] flex-col gap-2">
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: -14, scale: 0.97, filter: 'blur(8px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -8, scale: 0.98, filter: 'blur(6px)' }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            role="status"
            aria-live="polite"
            className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-white/10 bg-[#11131a]/95 p-3.5 shadow-[0_16px_60px_-18px_rgba(0,0,0,.8)] backdrop-blur-2xl"
          >
            <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${toast.kind === 'error' ? 'bg-rose-500/15 text-rose-300' : 'bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]'}`}>
              {toast.kind === 'error' ? <XCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-white">{toast.title}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-zinc-400">{toast.body}</span>
            </span>
            <button type="button" onClick={onDismiss} aria-label="Dismiss notification" className="rounded-lg p-1 text-zinc-500 transition-colors hover:bg-white/10 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
