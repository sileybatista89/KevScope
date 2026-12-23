import React, { useState, useMemo, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Activity,
  Cpu,
  Upload,
  AlertOctagon,
  CheckCircle2,
  Clock,
  FileCode2,
  BookOpen,
  Radio,
  Zap,
  ShieldAlert,
  ShieldCheck,
  FileText,
  Download,
  Layers,
} from "lucide-react";
import {
  analyzeTrace,
  parseKevBinaryHeader,
  sanitizeQnxTrace,
  generateExecutiveAuditHtml,
} from "../../core/qnxTraceAnalyzer.mjs";
import { SAMPLE_TRACES } from "../../core/sampleTraces.mjs";
import { LiveOscilloscopeCanvas } from "./components/LiveOscilloscopeCanvas";
import { SwimlaneOscilloscope } from "./components/SwimlaneOscilloscope";
import { DeterminismComparator } from "./components/DeterminismComparator";
import { KernelEventConsole } from "./components/KernelEventConsole";
import { SchedulabilityRtaPanel } from "./components/SchedulabilityRtaPanel";
import { IpcTopologyGraph } from "./components/IpcTopologyGraph";
import { BuildfileAuditor } from "./components/BuildfileAuditor";
import { QnxCodelabView } from "./components/QnxCodelabView";

type TabId = "analyzer" | "ipc" | "buildfile" | "codelab";

function KevScopeLogo() {
  return (
    <svg width="44" height="44" viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="42" height="42" rx="12" fill="#0B1523" stroke="rgba(56,189,248,0.6)" strokeWidth="1.5" />
      <path
        d="M8 25H14.5L18 13.5L23 31L27 18.5L30 25H36"
        stroke="#38BDF8"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="18" cy="13.5" r="2.4" fill="#F59E0B" />
      <circle cx="23" cy="31" r="2.4" fill="#10B981" />
    </svg>
  );
}

export default function App() {
  const initialTab: TabId =
    typeof window !== "undefined" && window.location.pathname.toLowerCase().includes("codelab")
      ? "codelab"
      : "analyzer";

  const [activeTab, setActiveTab] = useState<TabId>(initialTab);
  const [sampleId, setSampleId] = useState<string>("automotive_adas_inversion");
  const [customTraceText, setCustomTraceText] = useState<string | null>(null);
  const [customFileName, setCustomFileName] = useState<string | null>(null);
  const [kevHeaderBanner, setKevHeaderBanner] = useState<string | null>(null);
  const [budgetUs, setBudgetUs] = useState<number>(250);
  const [simulatePrioInherit, setSimulatePrioInherit] = useState<boolean>(false);
  const [ndaSanitize, setNdaSanitize] = useState<boolean>(false);
  const [selectedSpan, setSelectedSpan] = useState<any>(null);

  // Live 60fps Kernel Replay Engine State
  const [playheadUs, setPlayheadUs] = useState<number>(320);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(0.5);

  const rawSelectedTrace = useMemo(() => {
    if (simulatePrioInherit) return SAMPLE_TRACES.robotics_arm_certified_clean.content;
    if (customTraceText) return customTraceText;
    return (SAMPLE_TRACES as any)[sampleId]?.content || SAMPLE_TRACES.automotive_adas_inversion.content;
  }, [sampleId, customTraceText, simulatePrioInherit]);

  const sanitizedResult = useMemo(() => {
    if (!ndaSanitize) return null;
    return sanitizeQnxTrace(rawSelectedTrace);
  }, [rawSelectedTrace, ndaSanitize]);

  const activeRawTrace = sanitizedResult ? sanitizedResult.sanitizedText : rawSelectedTrace;

  const report = useMemo(() => {
    return analyzeTrace(activeRawTrace, { deadlineBudgetUs: budgetUs });
  }, [activeRawTrace, budgetUs]);

  const handleDownloadSanitizedTrace = () => {
    const res = sanitizedResult || sanitizeQnxTrace(rawSelectedTrace);
    const blob = new Blob([res.sanitizedText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = customFileName ? `sanitized-${customFileName.replace(/\.[^.]+$/, "")}.txt` : `sanitized-${sampleId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAuditReport = () => {
    const html = generateExecutiveAuditHtml({
      report,
      sourceLabel: customFileName || `QNX 8.0 Sample (${sampleId})`,
      clientName: "QNX 8.0 Engineering Audit",
      sanitized: ndaSanitize,
    });
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const rawSlug = customFileName ? customFileName.replace(/\.[^.]+$/, "") : sampleId;
    const safeSlug = rawSlug.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64) || "trace";
    a.download = `kevscope-audit-${safeSlug}${ndaSanitize ? "-sanitized" : ""}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const baselineReport = useMemo(() => {
    const raw = customTraceText || (SAMPLE_TRACES as any)[sampleId]?.content || SAMPLE_TRACES.automotive_adas_inversion.content;
    return analyzeTrace(raw, { deadlineBudgetUs: budgetUs });
  }, [sampleId, customTraceText, budgetUs]);

  const cleanReport = useMemo(() => {
    return analyzeTrace(SAMPLE_TRACES.robotics_arm_certified_clean.content, { deadlineBudgetUs: budgetUs });
  }, [budgetUs]);

  // Smooth 60fps Replay Scrubber Loop
  useEffect(() => {
    if (!isPlaying || activeTab !== "analyzer") return;
    let rafId = 0;
    let lastTs = performance.now();
    const minT = Math.max(0, report.timeBounds.minUs - 10);
    const maxT = Math.max(minT + 150, report.timeBounds.maxUs + 95);

    const step = (now: number) => {
      const dtSec = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      setPlayheadUs((prev) => {
        const next = prev + dtSec * 145 * playbackSpeed;
        return next > maxT ? minT : next;
      });
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackSpeed, activeTab, report.timeBounds.minUs, report.timeBounds.maxUs]);

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    const maxBytes = 10 * 1024 * 1024;
    if (file.size > maxBytes) {
      setKevHeaderBanner(
        `Rejected ${file.name} (${(file.size / (1024 * 1024)).toFixed(1)} MB): maximum browser trace size is 10 MB. Use the offline CLI for larger captures.`
      );
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".txt") && !lower.endsWith(".log") && !lower.endsWith(".kev")) {
      setKevHeaderBanner(`Unsupported file type (${file.name}). Only QNX .txt, .log, or .kev trace files are accepted.`);
      return;
    }
    setSimulatePrioInherit(false);
    setCustomFileName(file.name);
    if (lower.endsWith(".kev")) {
      const buf = await file.arrayBuffer();
      const parsed = parseKevBinaryHeader(new Uint8Array(buf));
      setKevHeaderBanner(
        parsed.isKev
          ? `Parsed binary QNX .kev header: ${parsed.meta.sysRelease} | ${parsed.meta.machine} | ${parsed.meta.cpuCount} CPUs (${parsed.meta.byteSize} bytes)`
          : `Loaded binary file ${file.name} (${file.size} bytes). For full event timeline, export via QNX traceprinter -f capture.kev -o capture.txt.`
      );
      return;
    }
    setKevHeaderBanner(null);
    const txt = await file.text();
    setCustomTraceText(txt);
  };

  const isFault = report.verdict === "DEADLINE_VIOLATION";
  const isSafe = report.verdict === "CERTIFIED_DETERMINISTIC";

  const scoreRadius = 26;
  const scoreCirc = 2 * Math.PI * scoreRadius;
  const scoreOffset = scoreCirc - (report.determinismScore / 100) * scoreCirc;
  const scoreStroke = isSafe ? "#10B981" : isFault ? "#EF4444" : "#F59E0B";

  return (
    <div
      className="hud-scanlines min-h-screen text-[#EDF4FC] transition-colors duration-500"
      style={{
        background: isFault
          ? "radial-gradient(ellipse 68% 42% at 18% 0%, rgba(239, 68, 68, 0.14), transparent 60%), radial-gradient(ellipse 52% 40% at 82% 8%, rgba(56, 189, 248, 0.13), transparent 62%), #05080D"
          : "radial-gradient(ellipse 68% 42% at 18% 0%, rgba(56, 189, 248, 0.16), transparent 60%), radial-gradient(ellipse 52% 40% at 82% 8%, rgba(16, 185, 129, 0.13), transparent 62%), #05080D",
      }}
    >
      {/* TOP AEROSPACE COMMAND BAR */}
      <header className="sticky top-0 z-40 border-b border-white/[0.09] bg-[#05080D]/88 backdrop-blur-2xl">
        <div className="mx-auto flex max-w-[1560px] flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-3.5">
            <KevScopeLogo />
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xl font-black tracking-tight text-white">KEVSCOPE</span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#38BDF8]/40 bg-[#38BDF8]/12 px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-[#38BDF8]">
                  <span className="pulse-cyan h-2 w-2 rounded-full bg-[#38BDF8]" />
                  QNX SDP 8.0 COMMAND STUDIO
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-extrabold ${
                    isSafe
                      ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                      : isFault
                      ? "border-red-400/45 bg-red-500/18 text-red-300"
                      : "border-amber-400/45 bg-amber-500/18 text-amber-300"
                  }`}
                >
                  {isSafe ? "CERTIFIED 99/100" : isFault ? "INVERSION ALERT" : "JITTER WARN"}
                </span>
              </div>
              <div className="font-mono text-xs text-[#8BA3BE]">
                Real-Time Kernel Trace (.kev / traceprinter), Priority Inversion &amp; mkifs Analyzer
              </div>
            </div>
          </div>

          {/* SPRING-ANIMATED SHARED-ELEMENT TAB NAV */}
          <nav className="flex flex-wrap items-center gap-1.5 rounded-full border border-white/10 bg-[#0A1019] p-1.5">
            {[
              { id: "analyzer", label: "Logic Analyzer", icon: Activity },
              { id: "ipc", label: "IPC Topology", icon: Radio },
              { id: "buildfile", label: "mkifs & secpol Linter", icon: FileCode2 },
              { id: "codelab", label: "QNX 8.0 Codelab", icon: BookOpen },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id as TabId);
                    if (typeof window !== "undefined") {
                      const base = (import.meta.env.BASE_URL || "/").replace(/\/?$/, "/");
                      window.history.replaceState(null, "", tab.id === "codelab" ? `${base}codelab` : base);
                    }
                  }}
                  className="relative flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition-colors"
                  style={{ color: active ? "#38BDF8" : "#A9BDD4" }}
                >
                  {active && (
                    <motion.span
                      layoutId="activeNavPill"
                      transition={{ type: "spring", stiffness: 360, damping: 30 }}
                      className="absolute inset-0 rounded-full border border-[#38BDF8]/65 bg-[#38BDF8]/16 shadow-[0_0_20px_rgba(56,189,248,0.2)]"
                    />
                  )}
                  <Icon className="relative z-10 h-4 w-4" />
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1560px] px-6 py-6">
        {/* SCENARIO & TRACE CONTROL DECK */}
        {(activeTab === "analyzer" || activeTab === "ipc") && (
          <div className="glass-panel mb-6 space-y-3 rounded-2xl p-4">
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
              {Object.values(SAMPLE_TRACES).map((tr) => {
                const active = !customTraceText && !simulatePrioInherit && sampleId === tr.id;
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => {
                      setSimulatePrioInherit(false);
                      setCustomTraceText(null);
                      setCustomFileName(null);
                      setKevHeaderBanner(null);
                      setSampleId(tr.id);
                      setSelectedSpan(null);
                    }}
                    className={`relative rounded-xl border px-3.5 py-2.5 text-left transition-all ${
                      active
                        ? "border-[#38BDF8] bg-[#38BDF8]/14 text-white shadow-[0_0_24px_rgba(56,189,248,0.16)]"
                        : "border-white/10 bg-white/[0.025] text-[#A8BCD2] hover:border-white/25 hover:text-white"
                    }`}
                  >
                    <div className="truncate text-xs font-extrabold">{tr.title}</div>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-[#849DB8]">{tr.subtitle}</div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.08] pt-3">
              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFileUpload(e.dataTransfer.files?.[0]);
                }}
                className="flex shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-[#38BDF8]/45 bg-[#38BDF8]/[0.06] px-3.5 py-2 text-xs font-bold text-[#7DD3FC] transition hover:border-[#38BDF8] hover:bg-[#38BDF8]/15"
              >
                <Upload className="h-4 w-4 shrink-0" />
                <span className="max-w-[220px] truncate">
                  {customFileName ? `Loaded: ${customFileName}` : "Drop QNX .txt / .kev Trace"}
                </span>
                <input
                  type="file"
                  accept=".txt,.log,.kev"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e.target.files?.[0])}
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#060A11] px-3 py-1.5">
                  <span className="font-mono text-[11px] text-[#8DA5BF]">Budget</span>
                  <input
                    type="range"
                    min={40}
                    max={600}
                    step={10}
                    value={budgetUs}
                    onChange={(e) => setBudgetUs(Number(e.target.value))}
                    className="hud-slider w-24"
                  />
                  <span className="min-w-[40px] font-mono text-xs font-extrabold text-[#38BDF8]">
                    {budgetUs}us
                  </span>
                </div>

                <div className="inline-flex items-center overflow-hidden rounded-full border border-white/15 bg-white/[0.04]">
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => setNdaSanitize((v) => !v)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold transition-all ${
                      ndaSanitize
                        ? "bg-emerald-500/20 text-emerald-200"
                        : "text-[#B8CCE0] hover:text-white"
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span>{ndaSanitize ? `NDA (${sanitizedResult?.redactionCount || 0})` : "NDA Sanitize"}</span>
                  </motion.button>
                  {ndaSanitize && (
                    <button
                      type="button"
                      onClick={handleDownloadSanitizedTrace}
                      title="Download NDA-sanitized trace (.txt)"
                      className="flex items-center gap-1 border-l border-emerald-400/35 bg-emerald-500/25 px-2.5 py-1.5 font-mono text-[11px] font-bold text-emerald-200 transition hover:bg-emerald-400 hover:text-[#05080D]"
                    >
                      <Download className="h-3 w-3" />
                      <span>.txt</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleExportAuditReport}
                  className="flex items-center gap-1.5 rounded-full border border-[#38BDF8]/45 bg-[#38BDF8]/10 px-3 py-1.5 text-xs font-extrabold text-[#7DD3FC] transition hover:bg-[#38BDF8] hover:text-[#05080D]"
                >
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                  <span>Export Report</span>
                </button>

                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={() => setSimulatePrioInherit((v) => !v)}
                  className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition-all ${
                    simulatePrioInherit
                      ? "border border-emerald-400 bg-emerald-400/20 text-emerald-200 shadow-[0_0_24px_rgba(16,185,129,0.28)]"
                      : "bg-[#38BDF8] text-[#05080D] shadow-[0_0_24px_rgba(56,189,248,0.35)] hover:bg-[#7DD3FC]"
                  }`}
                >
                  <Zap className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {simulatePrioInherit ? "PRIO_INHERIT Active" : "Simulate PRIO_INHERIT Fix"}
                  </span>
                </motion.button>
              </div>
            </div>
          </div>
        )}

        {kevHeaderBanner && (
          <div className="mb-5 rounded-xl border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-4 py-3 font-mono text-xs font-bold text-[#BAE6FD]">
            {kevHeaderBanner}
          </div>
        )}

        <AnimatePresence mode="wait">
          {/* TAB 1: HYPER-MODERN MOTION LOGIC ANALYZER */}
          {activeTab === "analyzer" && (
            <motion.div
              key="tab-analyzer"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24 }}
              className="space-y-6"
            >
              {/* TOP KINETIC TELEMETRY KPI STRIP WITH ANIMATED DETERMINISM RING */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div
                  className={`flex items-center justify-between gap-3 rounded-2xl p-4 ${
                    isFault ? "glass-panel-danger" : isSafe ? "glass-panel-safe" : "glass-panel"
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-[#9BB2CB]">
                      {isSafe ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <AlertOctagon className="h-4 w-4 text-red-400" />
                      )}
                      SAFETY VERDICT
                    </div>
                    <div className="mt-1.5 text-lg font-black tracking-tight text-white">
                      {report.verdict.replace("_", " ")}
                    </div>
                    <div className="mt-0.5 font-mono text-xs" style={{ color: scoreStroke }}>
                      ISO 26262 Real-Time Gate
                    </div>
                  </div>
                  <div className="relative h-16 w-16 shrink-0">
                    <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90">
                      <circle cx="32" cy="32" r={scoreRadius} fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="5.5" />
                      <motion.circle
                        cx="32"
                        cy="32"
                        r={scoreRadius}
                        fill="none"
                        stroke={scoreStroke}
                        strokeWidth="5.5"
                        strokeLinecap="round"
                        strokeDasharray={scoreCirc}
                        animate={{ strokeDashoffset: scoreOffset }}
                        transition={{ type: "spring", stiffness: 120, damping: 18 }}
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center font-mono">
                      <span className="text-sm font-black text-white">{report.determinismScore}</span>
                      <span className="text-[8px] text-[#8DA5C0]">SCORE</span>
                    </div>
                  </div>
                </div>

                <div className="glass-panel rounded-2xl p-4">
                  <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase text-[#8FA8C2]">
                    <span>PRIORITY INVERSIONS</span>
                    <ShieldAlert className={`h-4 w-4 ${report.inversions.length > 0 ? "text-red-400" : "text-emerald-400"}`} />
                  </div>
                  <div className="mt-2 flex items-baseline gap-2.5">
                    <span className={`font-mono text-3xl font-black ${report.inversions.length > 0 ? "text-red-400" : "text-emerald-400"}`}>
                      {report.inversions.length}
                    </span>
                    <span className="font-mono text-xs text-[#9BB2CB]">
                      {report.inversions[0] ? `${report.inversions[0].durationUs}us stall` : "0us stall"}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-xs text-[#8DA5BF]">
                    {report.inversions[0]
                      ? `Contested mutex: ${report.inversions[0].mutex}`
                      : "All mutexes PTHREAD_PRIO_INHERIT safe"}
                  </div>
                </div>

                <div className="glass-panel rounded-2xl p-4">
                  <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase text-[#8FA8C2]">
                    <span>QNX NATIVE IPC (p99 RTT)</span>
                    <Clock className="h-4 w-4 text-[#38BDF8]" />
                  </div>
                  <div className="mt-2 flex items-baseline gap-2.5">
                    <span className="font-mono text-3xl font-black text-[#38BDF8]">
                      {report.ipcStats.p99Us}us
                    </span>
                    <span className="font-mono text-xs text-emerald-400">
                      p50: {report.ipcStats.p50Us}us
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-xs text-[#8DA5BF]">
                    {report.ipcStats.count} MsgSend/MsgReply calls | max {report.ipcStats.maxUs}us
                  </div>
                </div>

                <div className="glass-panel rounded-2xl p-4">
                  <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase text-[#8FA8C2]">
                    <span>TARGET KERNEL &amp; ISR</span>
                    <Cpu className="h-4 w-4 text-emerald-400" />
                  </div>
                  <div className="mt-2 truncate font-mono text-lg font-extrabold text-white">
                    {report.meta.machine}
                  </div>
                  <div className="mt-1 font-mono text-xs text-emerald-400">
                    {report.meta.cpuCount} CPUs | ISR max {report.isrStats.maxUs}us | {report.eventCount} events
                  </div>
                </div>
              </div>

              {/* 60FPS PHOSPHOR OSCILLOSCOPE + 4-CORE RADIAL SMP RINGS + MUTEX MONITOR */}
              <LiveOscilloscopeCanvas
                playheadUs={playheadUs}
                isPlaying={isPlaying}
                spans={report.spans}
                inversions={report.inversions}
                cpuCount={report.meta.cpuCount}
                deadlineBudgetUs={budgetUs}
                verdict={report.verdict}
              />

              {/* INTERACTIVE MULTI-CPU SWIMLANE WITH LIVE LASER PLAYHEAD & TRANSPORT */}
              <SwimlaneOscilloscope
                cpuCount={report.meta.cpuCount}
                spans={report.spans}
                inversions={report.inversions}
                ipcSamples={report.ipcSamples}
                timeBounds={report.timeBounds}
                onSelectSpan={(sp) => setSelectedSpan(sp)}
                selectedSpan={selectedSpan}
                playheadUs={playheadUs}
                onSetPlayheadUs={(us) => setPlayheadUs(us)}
                isPlaying={isPlaying}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                playbackSpeed={playbackSpeed}
                onSetPlaybackSpeed={(s) => setPlaybackSpeed(s)}
              />

              {/* BEFORE VS AFTER DETERMINISM SIMULATOR + C11 UNIFIED DIFF */}
              <DeterminismComparator
                currentReport={baselineReport}
                cleanReport={cleanReport}
                isFixedActive={simulatePrioInherit}
                onToggleFixed={() => setSimulatePrioInherit((v) => !v)}
              />

              {/* MATHEMATICAL ISO 26262 RTA SCHEDULABILITY PROOF + BINARY .KEV + CI WORKFLOW */}
              <SchedulabilityRtaPanel rta={report.rta} />

              {/* BOTTOM ROW: APS PARTITION SCHEDULER + LIVE KERNEL EVENT STREAM */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                <div className="glass-panel rounded-2xl p-5 xl:col-span-4">
                  <div className="mb-4 flex items-center justify-between">
                    <span className="flex items-center gap-2 font-mono text-xs font-extrabold uppercase tracking-wider text-[#38BDF8]">
                      <Layers className="h-4 w-4" />
                      APS SCHEDULER BUDGETS
                    </span>
                    <span className="font-mono text-xs text-[#8DA5C0]">QNX 8.0</span>
                  </div>

                  <div className="space-y-3">
                    {report.apsPartitions.map((p: any) => (
                      <div key={p.name} className="rounded-xl border border-white/[0.07] bg-[#060A11] p-3">
                        <div className="flex items-center justify-between font-mono text-xs">
                          <span className="font-bold text-white">{p.name}</span>
                          <span className={p.bankrupt ? "font-extrabold text-red-400" : "font-bold text-[#38BDF8]"}>
                            {p.cpuPct}% ({p.runUs}us){p.bankrupt ? " | BANKRUPT" : ""}
                          </span>
                        </div>
                        <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.min(100, p.cpuPct)}%` }}
                            transition={{ type: "spring", stiffness: 120, damping: 18 }}
                            className={`h-full rounded-full ${
                              p.bankrupt
                                ? "bg-gradient-to-r from-amber-500 to-red-500"
                                : "bg-gradient-to-r from-[#38BDF8] to-emerald-400"
                            }`}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-5 border-t border-white/10 pt-4">
                    <div className="mb-2.5 font-mono text-[11px] font-bold uppercase text-[#8DA5BF]">
                      ACTIVE THREAD PRIORITY TABLE
                    </div>
                    <div className="space-y-1.5">
                      {report.threads.slice(0, 6).map((t: any) => (
                        <div
                          key={t.key}
                          className="flex items-center justify-between rounded-lg bg-[#070C14] px-3 py-1.5 font-mono text-xs"
                        >
                          <span className="font-bold text-white">{t.proc}</span>
                          <span className="text-[#8EA6C2]">
                            p<strong className="text-[#38BDF8]">{t.prio}</strong> | {t.partition} | {t.runUs}us
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="xl:col-span-8">
                  <KernelEventConsole
                    events={report.events || []}
                    playheadUs={playheadUs}
                    onJumpToTime={(us) => {
                      setIsPlaying(false);
                      setPlayheadUs(us);
                    }}
                    report={report}
                  />
                </div>
              </div>
            </motion.div>
          )}

          {/* TAB 2: ANIMATED QNX IPC TOPOLOGY + HISTOGRAM */}
          {activeTab === "ipc" && (
            <motion.div
              key="tab-ipc"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24 }}
            >
              <IpcTopologyGraph ipcSamples={report.ipcSamples} budgetUs={budgetUs} />
            </motion.div>
          )}

          {/* TAB 3: MKIFS & SECPOL AUDITOR WITH SCORE RING & DIFF */}
          {activeTab === "buildfile" && (
            <motion.div
              key="tab-buildfile"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24 }}
            >
              <BuildfileAuditor threads={report.threads} ipcSamples={report.ipcSamples} />
            </motion.div>
          )}

          {/* TAB 4: INTERACTIVE QNX 8.0 CODELAB */}
          {activeTab === "codelab" && (
            <motion.div
              key="tab-codelab"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24 }}
            >
              <QnxCodelabView
                onOpenAnalyzer={() => setActiveTab("analyzer")}
                onOpenBuildfile={() => setActiveTab("buildfile")}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
