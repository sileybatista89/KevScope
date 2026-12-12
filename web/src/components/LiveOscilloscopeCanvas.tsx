import React, { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { Lock, ShieldAlert, ShieldCheck, Cpu } from "lucide-react";

interface SpanItem {
  id: string;
  cpu: number;
  startUs: number;
  endUs: number;
  durUs: number;
  proc: string;
  tid: number;
  prio: number;
  partition: string;
  state: string;
  detail: string;
}

interface InversionItem {
  id: string;
  mutex: string;
  startUs: number;
  endUs: number;
  durationUs: number;
  victim: { proc: string; prio: number };
  holder: { proc: string; prio: number };
  preemptor: { proc: string; prio: number };
}

export function LiveOscilloscopeCanvas({
  playheadUs,
  isPlaying,
  spans,
  inversions,
  cpuCount,
  deadlineBudgetUs,
  verdict,
}: {
  playheadUs: number;
  isPlaying: boolean;
  spans: SpanItem[];
  inversions: InversionItem[];
  cpuCount: number;
  deadlineBudgetUs: number;
  verdict: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playheadRef = useRef(playheadUs);
  playheadRef.current = playheadUs;

  const activeInversion = inversions.find(
    (inv) => playheadUs >= inv.startUs && playheadUs <= inv.endUs
  );

  // Determine active thread per CPU at current playhead timestamp
  const cpus = Array.from({ length: Math.max(4, cpuCount) }, (_, c) => {
    const active = spans.find(
      (s) => s.cpu === c && s.state !== "BLOCKED" && playheadUs >= s.startUs && playheadUs <= s.endUs
    );
    const blocked = spans.find(
      (s) => s.cpu === c && s.state === "BLOCKED" && playheadUs >= s.startUs && playheadUs <= s.endUs
    );
    const totalCpuRun = spans
      .filter((s) => s.cpu === c && s.state !== "BLOCKED")
      .reduce((acc, s) => acc + s.durUs, 0);
    const loadPct = Math.min(98, Math.max(12, Math.round((totalCpuRun / 900) * 100)));
    return { cpu: c, active, blocked, loadPct };
  });

  // Real 60fps Hardware Phosphor Oscilloscope Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;

    const render = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || 640;
      const h = canvas.clientHeight || 168;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Deep phosphor dark background
      ctx.fillStyle = "#050910";
      ctx.fillRect(0, 0, w, h);

      // Graticule grid
      ctx.strokeStyle = "rgba(56, 189, 248, 0.08)";
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 36) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += 28) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      const tNow = playheadRef.current;
      const inFaultNow = inversions.some((inv) => tNow >= inv.startUs && tNow <= inv.endUs);
      const hasAnyInv = inversions.length > 0;

      // Deadline threshold dashed line
      const deadlineY = h * 0.34;
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = inFaultNow ? "rgba(239, 68, 68, 0.72)" : "rgba(245, 158, 11, 0.42)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, deadlineY);
      ctx.lineTo(w, deadlineY);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = inFaultNow ? "#FCA5A5" : "#FCD34D";
      ctx.font = "700 10px 'JetBrains Mono', monospace";
      ctx.fillText(`DEADLINE CEILING (${deadlineBudgetUs}us)`, 10, deadlineY - 6);

      // CH1: QNX Kernel Scheduler Latency Waveform (Cyan -> Crimson during inversion)
      ctx.save();
      ctx.beginPath();
      const samples = 160;
      for (let i = 0; i <= samples; i++) {
        const frac = i / samples;
        const x = frac * w;
        const sampleTime = Math.max(0, tNow - (1 - frac) * 420);
        const faultAtSample = inversions.some(
          (inv) => sampleTime >= inv.startUs && sampleTime <= inv.endUs
        );

        let yVal = h * 0.72 + Math.sin(frac * 22 + phase) * 7 + Math.cos(frac * 48 - phase * 1.4) * 3.5;
        if (faultAtSample) {
          yVal = h * 0.2 + Math.sin(frac * 54 + phase * 3.2) * 11 + Math.cos(frac * 90) * 5;
        } else if (!hasAnyInv) {
          yVal = h * 0.76 + Math.sin(frac * 18 + phase * 0.9) * 4.5;
        }
        if (i === 0) ctx.moveTo(x, yVal);
        else ctx.lineTo(x, yVal);
      }

      const mainStroke = inFaultNow ? "#EF4444" : "#38BDF8";
      ctx.strokeStyle = mainStroke;
      ctx.lineWidth = 2.4;
      ctx.shadowColor = mainStroke;
      ctx.shadowBlur = 12;
      ctx.stroke();

      // Subtle gradient fill under latency curve
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, inFaultNow ? "rgba(239, 68, 68, 0.28)" : "rgba(56, 189, 248, 0.2)");
      grad.addColorStop(1, "rgba(5, 9, 16, 0)");
      ctx.shadowBlur = 0;
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();

      // CH2: ISR Jitter Floor Pulse (Emerald)
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const frac = i / samples;
        const x = frac * w;
        const spike = Math.sin(frac * 32 + phase * 1.6) > 0.92 ? -14 : 0;
        const y = h * 0.87 + Math.sin(frac * 40 + phase) * 2 + spike;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = "#10B981";
      ctx.lineWidth = 1.6;
      ctx.shadowColor = "#10B981";
      ctx.shadowBlur = 8;
      ctx.stroke();
      ctx.restore();

      // Live sweep beacon dot on right edge
      const tipY = inFaultNow ? h * 0.22 : h * 0.74;
      ctx.beginPath();
      ctx.arc(w - 6, tipY, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = "#FFFFFF";
      ctx.shadowColor = mainStroke;
      ctx.shadowBlur = 14;
      ctx.fill();

      ctx.restore();
      phase += isPlaying ? 0.14 : 0.04;
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [inversions, deadlineBudgetUs, isPlaying]);

  const radius = 24;
  const circ = 2 * Math.PI * radius;

  return (
    <div className="mb-6 grid grid-cols-1 gap-4 xl:grid-cols-12">
      {/* LEFT: 60FPS PHOSPHOR TELEMETRY OSCILLOSCOPE */}
      <div className="glass-panel-cyan relative overflow-hidden rounded-2xl p-4 xl:col-span-6">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                activeInversion ? "pulse-red bg-red-500" : "pulse-cyan bg-[#38BDF8]"
              }`}
            />
            <span className="font-mono text-xs font-extrabold uppercase tracking-wider text-white">
              LIVE SCHEDULER LATENCY &amp; ISR PHOSPHOR SCOPE
            </span>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px] font-bold">
            <span className="text-[#38BDF8]">CH1: SCHED LATENCY</span>
            <span className="text-emerald-400">CH2: ISR FLOOR</span>
            <span className="rounded-md border border-white/10 bg-black/40 px-2 py-0.5 text-white">
              T = {Math.round(playheadUs)}us
            </span>
          </div>
        </div>

        <div className="relative h-[168px] w-full overflow-hidden rounded-xl border border-white/10">
          <canvas ref={canvasRef} className="h-full w-full block" />
          {activeInversion && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              className="pointer-events-none absolute right-3 top-3 flex items-center gap-1.5 rounded-full border border-red-400/60 bg-red-950/90 px-3 py-1 font-mono text-[11px] font-extrabold text-red-200 shadow-lg"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-red-400" />
              INVERSION FAULT ACTIVE ({activeInversion.mutex})
            </motion.div>
          )}
          {!activeInversion && verdict === "CERTIFIED_DETERMINISTIC" && (
            <div className="pointer-events-none absolute right-3 top-3 flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-950/85 px-3 py-1 font-mono text-[11px] font-extrabold text-emerald-200">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              LOCK-FREE DETERMINISTIC ENVELOPE
            </div>
          )}
        </div>
      </div>

      {/* CENTER: 4-CORE SMP LIVE RADIAL TELEMETRY RINGS */}
      <div className="glass-panel rounded-2xl p-4 xl:col-span-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-wider text-[#9BB4CF]">
            <Cpu className="h-3.5 w-3.5 text-[#38BDF8]" />
            4-CORE SMP EXECUTION RINGS
          </span>
          <span className="font-mono text-[11px] text-[#7D95B0]">QNX 8.0 procmgr</span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {cpus.map(({ cpu, active, blocked, loadPct }) => {
            const isPreempt = active?.state === "PREEMPT";
            const strokeColor = blocked
              ? "#EF4444"
              : isPreempt
              ? "#F59E0B"
              : active && active.prio >= 55
              ? "#38BDF8"
              : active
              ? "#10B981"
              : "#334155";
            const dashOffset = circ - (loadPct / 100) * circ;

            return (
              <div
                key={cpu}
                className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#070C14]/85 p-2.5 transition-colors"
                style={{
                  borderColor: blocked
                    ? "rgba(239,68,68,0.45)"
                    : active
                    ? "rgba(56,189,248,0.28)"
                    : "rgba(255,255,255,0.07)",
                }}
              >
                <div className="relative h-14 w-14 shrink-0">
                  <svg viewBox="0 0 60 60" className="h-full w-full -rotate-90">
                    <circle cx="30" cy="30" r={radius} fill="none" stroke="rgba(148,163,184,0.14)" strokeWidth="5" />
                    <motion.circle
                      cx="30"
                      cy="30"
                      r={radius}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={circ}
                      animate={{ strokeDashoffset: dashOffset }}
                      transition={{ type: "spring", stiffness: 120, damping: 18 }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-mono text-[11px] font-extrabold text-white">C0{cpu}</span>
                    <span className="font-mono text-[9px] text-[#8DA5C0]">{loadPct}%</span>
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-xs font-extrabold text-white">
                    {active ? active.proc : "IDLE_LOOP"}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px]" style={{ color: strokeColor }}>
                    {blocked
                      ? `STALLED p${blocked.prio}`
                      : active
                      ? `prio ${active.prio} | ${active.state}`
                      : "awaiting irq"}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* RIGHT: LIVE MUTEX OWNERSHIP & CEILING MONITOR */}
      <div
        className={`rounded-2xl p-4 xl:col-span-2 ${
          activeInversion ? "glass-panel-danger" : "glass-panel"
        }`}
      >
        <div className="mb-2.5 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-[#9BB4CF]">
            <Lock className="h-3.5 w-3.5 text-[#F59E0B]" />
            MUTEX STATE
          </span>
        </div>

        {activeInversion ? (
          <div className="flex h-[156px] flex-col justify-between">
            <div>
              <div className="font-mono text-xs font-extrabold text-red-300">
                {activeInversion.mutex}
              </div>
              <div className="mt-1 inline-flex rounded-md border border-red-500/40 bg-red-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-red-200">
                UNBOUNDED INVERSION
              </div>
            </div>

            <div className="space-y-1.5 font-mono text-[11px]">
              <div className="flex items-center justify-between rounded-lg bg-black/35 px-2.5 py-1.5">
                <span className="text-[#8EA6C2]">Holder</span>
                <span className="font-bold text-sky-300">p{activeInversion.holder.prio}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-black/35 px-2.5 py-1.5">
                <span className="text-[#8EA6C2]">Preemptor</span>
                <span className="font-bold text-amber-300">p{activeInversion.preemptor.prio}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-red-950/60 px-2.5 py-1.5">
                <span className="text-red-200">Victim</span>
                <span className="font-bold text-red-300">p{activeInversion.victim.prio}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex h-[156px] flex-col justify-between">
            <div>
              <div className="font-mono text-xs font-extrabold text-emerald-300">
                {inversions.length > 0 ? inversions[0].mutex : "PTHREAD_PRIO_INHERIT"}
              </div>
              <div className="mt-1 inline-flex rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                {inversions.length > 0 ? "OUTSIDE FAULT WINDOW" : "CEILING PROTECTED"}
              </div>
            </div>

            <div className="space-y-1.5 font-mono text-[11px]">
              <div className="flex items-center justify-between rounded-lg bg-black/35 px-2.5 py-1.5">
                <span className="text-[#8EA6C2]">Protocol</span>
                <span className="font-bold text-emerald-300">
                  {inversions.length > 0 ? "NONE" : "INHERIT"}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-black/35 px-2.5 py-1.5">
                <span className="text-[#8EA6C2]">Channel</span>
                <span className="font-bold text-[#38BDF8]">FIXED_PRIO</span>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-black/35 px-2.5 py-1.5">
                <span className="text-[#8EA6C2]">Contention</span>
                <span className="font-bold text-white">0 blocked</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
