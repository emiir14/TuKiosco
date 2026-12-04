import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CheckCircle2, Mic, Pause, Play, RotateCcw } from 'lucide-react';
import heroKioscoImg from '../assets/images/kiosco_argentino_celu_1796134310613.jpg';

const DURATION_MS = 5000;

interface HeroVoiceDemoProps {
  exampleTranscript?: string;
  exampleItems?: Array<{ label: string; amount: string }>;
  exampleTotal?: string;
}

export function HeroVoiceDemo({
  exampleTranscript = '“Vendí 2 Coca Cola 500ml a 1800 cada una y 1 alfajor Jorgito a 950 por Mercado Pago”',
  exampleItems = [
    { label: '2x Coca Cola 500ml · Mercado Pago', amount: '$ 3.600' },
    { label: '1x Alfajor Jorgito · Mercado Pago', amount: '$ 950' },
  ],
  exampleTotal = '+$ 4.550',
}: HeroVoiceDemoProps) {
  const prefersReducedMotion = useReducedMotion();
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(prefersReducedMotion ? 4200 : 0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (prefersReducedMotion) {
      setElapsedMs(4200);
      return;
    }
    if (paused) return;

    const interval = setInterval(() => {
      setElapsedMs((prev) => (prev + 100 >= DURATION_MS ? 0 : prev + 100));
    }, 100);
    return () => clearInterval(interval);
  }, [paused, prefersReducedMotion]);

  const phase: 1 | 2 | 3 = elapsedMs < 1800 ? 1 : elapsedMs < 3300 ? 2 : 3;
  const progressPct = Math.min(100, Math.round((elapsedMs / DURATION_MS) * 100));
  const secondsCounter = Math.min(3, Math.max(1, Math.ceil(elapsedMs / 600)));

  const waveHeights = [28, 62, 42, 85, 56, 94, 48, 76, 64, 88, 38, 70, 52, 82, 44, 60];

  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-md lg:col-span-6">
      {/* Upper Photo Stage: Argentine merchant holding phone with TuKiosco app */}
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-900 sm:aspect-video">
        {!heroImgFailed ? (
          <img
            src={heroKioscoImg}
            alt="Kiosquero argentino detrás del mostrador mostrando la app TuKiosco en su celular"
            width={1376}
            height={768}
            decoding="async"
            fetchPriority="high"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="h-full w-full object-cover object-center"
          />
        ) : (
          <div className="flex h-full items-center justify-center bg-zinc-900 text-zinc-400">
            <Mic className="h-12 w-12" />
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 to-transparent" />

        {/* Top Playback Status Bar */}
        <div className="absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2 sm:inset-x-4 sm:top-4">
          <div className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-white/20 bg-zinc-950/80 px-2.5 py-1 text-[0.6875rem] font-medium text-white backdrop-blur-md sm:gap-2 sm:px-3 sm:py-1.5 sm:text-xs">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                phase === 1
                  ? 'animate-pulse bg-red-500'
                  : phase === 2
                  ? 'bg-amber-400'
                  : 'bg-emerald-400'
              }`}
            />
            <span className="truncate">
              {phase === 1
                ? '1. Mandás audio al WhatsApp'
                : phase === 2
                ? '2. Sistema entiende tu venta'
                : '3. Caja actualizada en vivo'}
            </span>
          </div>

          {!prefersReducedMotion && (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Reanudar demostración' : 'Pausar demostración'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/20 bg-zinc-950/80 text-white backdrop-blur-md transition-colors hover:bg-zinc-900 sm:h-8 sm:w-8"
              >
                {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setElapsedMs(0);
                  setPaused(false);
                }}
                aria-label="Reiniciar demostración"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/20 bg-zinc-950/80 text-white backdrop-blur-md transition-colors hover:bg-zinc-900 sm:h-8 sm:w-8"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Lower Live Counter Storyboard Drawer */}
      <div className="border-t border-border bg-zinc-950 p-3.5 text-white sm:p-5">
        <div className="mb-2.5 flex items-center gap-2 sm:mb-3">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-emerald-400 transition-[width] duration-100"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="font-mono-num text-[0.6875rem] text-zinc-400">
            {Math.min(5, Math.floor(elapsedMs / 1000) + 1)}s / 5s
          </span>
        </div>

        {/* Phase 1: WhatsApp Voice Bar */}
        <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 sm:gap-3 sm:px-3 sm:py-2">
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <div
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full sm:h-8 sm:w-8 ${
                phase === 1 ? 'bg-emerald-500 text-zinc-950' : 'bg-zinc-800 text-emerald-400'
              }`}
            >
              <Mic className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </div>
            <div className="flex items-center gap-1 overflow-hidden" aria-hidden="true">
              {waveHeights.map((h, idx) => {
                const activeBar =
                  phase === 1
                    ? (Math.floor(elapsedMs / 160) + idx) % 4 === 0
                      ? Math.min(100, h + 15)
                      : Math.max(20, h - 20)
                    : 30;
                return (
                  <span
                    key={idx}
                    className={`w-1 shrink-0 rounded-full transition-all duration-150 ${
                      phase === 1 ? 'bg-emerald-400' : 'bg-zinc-600'
                    }`}
                    style={{ height: `${Math.round((activeBar / 100) * 16)}px` }}
                  />
                );
              })}
            </div>
          </div>
          <span className="font-mono-num shrink-0 text-[0.6875rem] font-medium text-emerald-400 sm:text-xs">
            {phase === 1 ? `Grabando 0:0${secondsCounter}` : 'Audio 0:03'}
          </span>
        </div>

        {/* Phase 2: Spoken Transcript */}
        <motion.div
          initial={false}
          animate={{
            opacity: phase >= 2 ? 1 : 0.45,
            y: phase >= 2 ? 0 : 4,
          }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.25 }}
          className="mt-2 text-xs leading-snug text-zinc-200 sm:mt-2.5 sm:text-sm sm:leading-relaxed"
        >
          {exampleTranscript}
        </motion.div>

        {/* Phase 3: Rows Appearing Live in Ledger */}
        <motion.div
          initial={false}
          animate={{
            opacity: phase === 3 ? 1 : 0.35,
            y: phase === 3 ? 0 : 6,
          }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.3 }}
          className="mt-2 space-y-1.5 border-t border-white/10 pt-2 text-[0.6875rem] sm:mt-2.5 sm:pt-2.5 sm:text-xs"
        >
          {exampleItems.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-zinc-200">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span className="truncate">{row.label}</span>
              </span>
              <span className="font-mono-num shrink-0 font-semibold text-emerald-400">
                {row.amount}
              </span>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-1.5 text-[0.6875rem] text-zinc-400 sm:pt-2">
            <span className="truncate">Sumado al cierre del día</span>
            <span className="font-mono-num shrink-0 font-semibold text-white">
              {exampleTotal}
            </span>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
