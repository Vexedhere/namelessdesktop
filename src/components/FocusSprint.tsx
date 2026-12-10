import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Coffee, Pause, Play, RotateCcw, Timer, X } from 'lucide-react';

type SprintMode = 'focus' | 'break';

interface FocusSprintProps {
  isOpen: boolean;
  onClose: () => void;
}

const DURATION: Record<SprintMode, number> = {
  focus: 25 * 60,
  break: 5 * 60,
};

function formatTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

export function FocusSprint({ isOpen, onClose }: FocusSprintProps) {
  const [mode, setMode] = useState<SprintMode>('focus');
  const [remaining, setRemaining] = useState(DURATION.focus);
  const [running, setRunning] = useState(false);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    if (!isOpen || !running) return;
    const timer = window.setInterval(() => {
      setRemaining((current) => {
        if (current <= 1) {
          window.clearInterval(timer);
          setRunning(false);
          setCompleted(true);
          return 0;
        }
        return current - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, running]);

  const progress = useMemo(
    () => 1 - remaining / DURATION[mode],
    [remaining, mode]
  );

  const switchMode = (next: SprintMode) => {
    setMode(next);
    setRemaining(DURATION[next]);
    setRunning(false);
    setCompleted(false);
  };

  const reset = () => {
    setRunning(false);
    setRemaining(DURATION[mode]);
    setCompleted(false);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4 backdrop-blur-md"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-labelledby="focus-sprint-title"
            className="w-full max-w-md overflow-hidden rounded-3xl border border-white/10 bg-[#101116] p-6 shadow-2xl shadow-black/50"
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.2 }}
          >
            <div className="flex items-start justify-between">
              <div>
                <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-violet-300">
                  <Timer className="h-3.5 w-3.5" /> Desktop ritual
                </div>
                <h2 id="focus-sprint-title" className="text-xl font-semibold text-white">
                  Focus sprint
                </h2>
                <p className="mt-1 text-sm text-zinc-400">
                  One task. One timer. No pressure.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close focus sprint"
                className="rounded-xl p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-2 rounded-2xl border border-white/[0.06] bg-black/20 p-1">
              <button
                type="button"
                onClick={() => switchMode('focus')}
                className={`rounded-xl px-3 py-2.5 text-sm font-medium transition ${mode === 'focus' ? 'bg-violet-500/20 text-violet-100 shadow-inner' : 'text-zinc-400 hover:text-white'}`}
              >
                Focus · 25 min
              </button>
              <button
                type="button"
                onClick={() => switchMode('break')}
                className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition ${mode === 'break' ? 'bg-emerald-500/15 text-emerald-100 shadow-inner' : 'text-zinc-400 hover:text-white'}`}
              >
                <Coffee className="h-3.5 w-3.5" /> Break · 5 min
              </button>
            </div>

            <div className="relative mx-auto mt-7 flex h-52 w-52 items-center justify-center">
              <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full -rotate-90">
                <circle cx="100" cy="100" r="88" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="5" />
                <motion.circle
                  cx="100"
                  cy="100"
                  r="88"
                  fill="none"
                  stroke={mode === 'focus' ? '#9B8CFF' : '#55C9A0'}
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 88}
                  strokeDashoffset={2 * Math.PI * 88 * (1 - progress)}
                  transition={{ duration: 0.35 }}
                />
              </svg>
              <div className="text-center">
                <div className="font-mono text-5xl font-semibold tracking-tight text-white tabular-nums">
                  {formatTime(remaining)}
                </div>
                <div className="mt-2 text-[11px] font-medium uppercase tracking-[0.22em] text-zinc-500">
                  {completed ? 'Complete' : running ? 'In progress' : 'Ready when you are'}
                </div>
              </div>
            </div>

            {completed && (
              <p className="mt-2 text-center text-sm text-emerald-300">
                {mode === 'focus' ? 'Sprint complete. Take a breather.' : 'Break complete. Ready for another sprint?'}
              </p>
            )}

            <div className="mt-7 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={reset}
                className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 text-zinc-300 transition hover:bg-white/5 hover:text-white"
                aria-label="Reset timer"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (completed) {
                    switchMode(mode === 'focus' ? 'break' : 'focus');
                    setRunning(true);
                  } else {
                    setRunning((value) => !value);
                  }
                }}
                className="flex min-w-40 items-center justify-center gap-2 rounded-2xl bg-violet-500 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-violet-950/40 transition hover:bg-violet-400 active:scale-[0.98]"
              >
                {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                {running ? 'Pause sprint' : completed ? 'Next session' : 'Start sprint'}
              </button>
            </div>
            <p className="mt-5 text-center text-[11px] text-zinc-600">
              Your timer stays local to this desktop app.
            </p>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
