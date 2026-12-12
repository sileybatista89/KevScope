import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  BookOpen,
  Copy,
  Check,
  CheckCircle2,
  ChevronRight,
  Terminal,
  ArrowRight,
  Sparkles,
  FileCode2,
} from "lucide-react";

const CODELAB_STEPS = [
  {
    num: 1,
    duration: "3 min",
    title: "Install QNX Everywhere & SDP 8.0 Environment",
    goal: "Set up the free non-commercial QNX Software Development Platform 8.0 toolchain and QEMU target image.",
    body: "QNX 8.0 introduces a redesigned microkernel built for high-core-count SMP systems. You do not need physical automotive or robotics hardware to follow this lab: QNX Everywhere includes an x86_64 QEMU target image with procnto-smp-instr and tracelogger.",
    codeLabel: "Shell (Linux / macOS / WSL2 Host)",
    code: `# 1. Download QNX Software Center from qnx.software/qnx-everywhere
# 2. Install QNX SDP 8.0 and QNX QEMU x86_64 Quick Start Image
source ~/qnx800/qnxsdp-env.sh
qcc -V
# Expected output includes gcc_ntox86_64 and gcc_ntoaarch64le`,
    checkpoint: "Which compiler wrapper ships with QNX SDP 8.0 for cross-compiling C11 targets?",
    options: ["qcc -Vgcc_ntox86_64", "clang-rtos --qnx"],
    correctIdx: 0,
  },
  {
    num: 2,
    duration: "5 min",
    title: "Write a Native QNX 8.0 IPC & Priority Inversion Workload",
    goal: "Create a real C11 program using <sys/neutrino.h> channels, MsgSend/MsgReply, and TraceEvent() user markers.",
    body: "In safety-critical QNX systems, a high-priority thread (priority 63, such as emergency braking) can be stalled if it waits on a PTHREAD_PRIO_NONE mutex held by a low-priority logger (priority 10) that gets preempted by a medium-priority telemetry thread (priority 30).",
    codeLabel: "target/qnx8/ipc_workload.c (Key QNX 8.0 APIs)",
    code: `#include <sys/neutrino.h>
#include <sys/trace.h>
#include <pthread.h>

/* Emit custom marker straight into QNX tracelogger .kev stream */
TraceEvent(_NTO_TRACE_INSERTUSRSTREVENT, 301, "adas_aeb_ctrl:cycle_start");

/* Create a native QNX message-passing channel */
int chid = ChannelCreate(fixed_mode ? _NTO_CHF_FIXED_PRIORITY : 0U);
int coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);

/* Synchronous zero-copy kernel IPC round trip */
MsgSend(coid, &brake_msg, sizeof(brake_msg), &brake_reply, sizeof(brake_reply));`,
    checkpoint: "Which QNX kernel call injects custom application markers directly into .kev traces?",
    options: ["TraceEvent(_NTO_TRACE_INSERTUSRSTREVENT, ...)", "syslog_trace_emit(...)"],
    correctIdx: 0,
  },
  {
    num: 3,
    duration: "4 min",
    title: "Cross-Compile & Build an Instrumented QNX 8.0 IFS Image",
    goal: "Compile with qcc and package procnto-smp-instr, Adaptive Partitioning (APS), and tracelogger using mkifs.",
    body: "Standard procnto kernels omit trace instrumentation hooks for minimal footprint. To capture kernel events with tracelogger, your mkifs buildfile must boot procnto-smp-instr and allocate deterministic APS CPU partitions.",
    codeLabel: "Build Commands (QNX SDP 8.0)",
    code: `cd target/qnx8
make ARCH=x86_64          # Compiles ipc_workload_x86_64 via qcc -Vgcc_ntox86_64
make ifs ARCH=x86_64      # Builds bootable qnx8-kevscope-x86_64.ifs via mkifs

# Audit your buildfile before booting using KevScope CLI:
node ../../cli/kevscope.mjs lint-buildfile qnx8-qemu.build`,
    checkpoint: "Which kernel binary variant enables live tracelogger .kev capture on QNX 8.0?",
    options: ["procnto-smp-instr", "procnto-lite-minimal"],
    correctIdx: 0,
  },
  {
    num: 4,
    duration: "4 min",
    title: "Boot QNX 8.0 in QEMU & Capture a Live .kev Kernel Trace",
    goal: "Run the unpatched workload inside QNX 8.0 QEMU and record kernel scheduling, mutex, IPC, and APS events.",
    body: "Inside your QNX 8.0 shell, run tracelogger in ring mode to record thread states, kernel calls, IPC messages, interrupts, and user events, then export to traceprinter format for automated analysis.",
    codeLabel: "Inside QNX 8.0 Target Shell (QEMU)",
    code: `# Start instrumented trace capture and reproduce priority inversion
/usr/bin/run_capture.sh inversion

# Equivalent manual QNX 8.0 commands:
tracelogger -n 0 -s 4 -f /tmp/kevscope_inversion.kev -F 1 -F 2 -F 3 -F 5 -F 6 &
/usr/bin/ipc_workload --mode inversion
traceprinter -f /tmp/kevscope_inversion.kev -o /tmp/kevscope_inversion.txt`,
    checkpoint: "Which utility converts binary QNX .kev trace buffers into text event logs?",
    options: ["traceprinter", "kev2json"],
    correctIdx: 0,
  },
  {
    num: 5,
    duration: "3 min",
    title: "Automate Real-Time CI Gating with KevScope CLI",
    goal: "Run KevScope on your Windows, macOS, or Linux host to detect inversions and fail CI builds automatically.",
    body: "KevScope parses both QNX binary .kev headers and traceprinter text outputs without requiring heavy IDE plugins. It exits with code 1 whenever a priority inversion or deadline violation exceeds your microsecond budget.",
    codeLabel: "Host Terminal / GitHub Actions CI",
    code: `node cli/kevscope.mjs analyze /tmp/kevscope_inversion.txt --budget-us 250
# Output:
# Verdict:           DEADLINE_VIOLATION (Score: 41/100)
# Priority Invers.:  1 (adas_aeb_ctrl [prio 63] blocked 385us on g_can_bus_lock)
# Exit Code:         1 (Fails safety CI gate automatically!)`,
    checkpoint: "What exit code does KevScope CLI return when a trace violates the safety deadline?",
    options: ["Exit Code 1 (fails CI gate)", "Exit Code 0 (warning only)"],
    correctIdx: 0,
  },
  {
    num: 6,
    duration: "3 min",
    title: "Inspect the Inversion Zone on the Multi-Core Oscilloscope",
    goal: "Visualize CPU 0 to CPU 3 thread lanes, MsgSend/MsgReply arrows, and APS budget exhaustion.",
    body: "Drag and drop your trace file into the KevScope Logic Analyzer tab. The red shaded band isolates the exact microsecond window where medium-priority telemetry_tx preempted low-priority can_bus_logger while safety-critical adas_aeb_ctrl sat blocked.",
    codeLabel: "Key Diagnostic Metrics Verified",
    code: `Victim Thread:     adas_aeb_ctrl (prio 63, SafetyControl partition)
Mutex Holder:      can_bus_logger (prio 10, Telemetry partition)
Preempting Thread: telemetry_tx   (prio 30, Telemetry partition)
Blocking Duration: 385us (exceeds 250us ISO 26262 ASIL-D budget)`,
    checkpoint: "Which thread caused the inversion by preempting low-priority can_bus_logger on CPU 0?",
    options: ["telemetry_tx (prio 30)", "lidar_fusion (prio 45)"],
    correctIdx: 0,
  },
  {
    num: 7,
    duration: "4 min",
    title: "Apply PTHREAD_PRIO_INHERIT & Verify Sub-20us Determinism",
    goal: "Enable priority inheritance on the mutex and fixed-priority QNX channels, re-capture, and certify 0 inversions.",
    body: "Switching the mutex attribute to PTHREAD_PRIO_INHERIT elevates can_bus_logger temporarily to priority 63 while adas_aeb_ctrl waits, preventing telemetry_tx from preempting it. Re-running with --mode fixed drops p99 IPC latency below 20 microseconds.",
    codeLabel: "Remediation Patch + Verification",
    code: `pthread_mutexattr_t attr;
pthread_mutexattr_init(&attr);
pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT);
pthread_mutex_init(&g_can_bus_lock, &attr);

# Re-run on QNX 8.0 target and verify in KevScope CLI:
/usr/bin/run_capture.sh fixed
node cli/kevscope.mjs analyze --sample robotics_arm_certified_clean --budget-us 250
# Verdict: CERTIFIED_DETERMINISTIC (Score: 99/100 | p99 IPC: 19us | 0 Inversions)`,
    checkpoint: "What happens to can_bus_logger (p10) when adas_aeb_ctrl (p63) waits on a PTHREAD_PRIO_INHERIT mutex?",
    options: ["It temporarily inherits priority 63 until unlock", "It gets terminated by procnto"],
    correctIdx: 0,
  },
];

export function QnxCodelabView({
  onOpenAnalyzer,
  onOpenBuildfile,
}: {
  onOpenAnalyzer: () => void;
  onOpenBuildfile?: () => void;
}) {
  const [activeStep, setActiveStep] = useState(0);
  const [completed, setCompleted] = useState<number[]>([0]);
  const [copied, setCopied] = useState(false);
  const [answers, setAnswers] = useState<Record<number, number>>({});

  const step = CODELAB_STEPS[activeStep];
  const progressPct = Math.round((completed.length / CODELAB_STEPS.length) * 100);

  const markNext = () => {
    if (!completed.includes(activeStep)) {
      setCompleted((prev) => [...prev, activeStep]);
    }
    if (activeStep < CODELAB_STEPS.length - 1) {
      setActiveStep(activeStep + 1);
    }
  };

  const handleCopy = () => {
    navigator.clipboard?.writeText(step.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleAnswer = (optIdx: number) => {
    setAnswers((prev) => ({ ...prev, [activeStep]: optIdx }));
    if (optIdx === step.correctIdx && !completed.includes(activeStep)) {
      setCompleted((prev) => [...prev, activeStep]);
    }
  };

  return (
    <div className="space-y-6">
      {/* ARCHITECTURE PIPELINE BANNER */}
      <div className="glass-panel-cyan rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            {[
              { label: "1. QNX 8.0 C11 + qcc", color: "#38BDF8" },
              { label: "2. mkifs QEMU Image", color: "#A855F7" },
              { label: "3. tracelogger .kev", color: "#F59E0B" },
              { label: "4. KevScope Oscilloscope", color: "#EF4444" },
              { label: "5. Certified 19us RTOS", color: "#10B981" },
            ].map((node, idx) => (
              <React.Fragment key={node.label}>
                <span
                  className="rounded-full border px-3 py-1 font-bold text-white"
                  style={{ borderColor: `${node.color}66`, backgroundColor: `${node.color}18` }}
                >
                  {node.label}
                </span>
                {idx < 4 && <ArrowRight className="h-3.5 w-3.5 text-[#6D85A1]" />}
              </React.Fragment>
            ))}
          </div>
          <div className="flex items-center gap-3 font-mono text-xs">
            <span className="text-[#8DA5C0]">Lab Progress</span>
            <div className="h-2.5 w-32 overflow-hidden rounded-full bg-white/10">
              <motion.div
                animate={{ width: `${progressPct}%` }}
                transition={{ type: "spring", stiffness: 120, damping: 18 }}
                className="h-full rounded-full bg-gradient-to-r from-[#38BDF8] to-emerald-400"
              />
            </div>
            <span className="font-extrabold text-[#38BDF8]">{progressPct}%</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left Official QNX-Style Step Rail */}
        <div className="glass-panel rounded-2xl p-5 xl:col-span-4">
          <div className="flex items-center gap-2 font-mono text-xs font-extrabold text-[#38BDF8]">
            <BookOpen className="h-4 w-4" />
            <span>QNX 8.0 HANDS-ON CODELAB (26 MIN)</span>
          </div>
          <h2 className="mt-1.5 text-lg font-extrabold text-white">
            Eliminating Priority Inversion &amp; IPC Jitter in QNX 8.0
          </h2>
          <p className="mt-1 text-xs text-[#91A9C4]">
            Authored by Siley for QNX Global Hackathon 2026 (QNX SDP 8.0 + QEMU x86_64).
          </p>

          <div className="mt-5 space-y-2">
            {CODELAB_STEPS.map((st, idx) => {
              const isActive = idx === activeStep;
              const isDone = completed.includes(idx);
              return (
                <button
                  key={st.num}
                  type="button"
                  onClick={() => setActiveStep(idx)}
                  className="flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-all"
                  style={{
                    borderColor: isActive ? "#38BDF8" : "rgba(255,255,255,0.08)",
                    backgroundColor: isActive ? "rgba(56,189,248,0.14)" : "rgba(255,255,255,0.02)",
                  }}
                >
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-xs font-extrabold"
                    style={{
                      backgroundColor: isActive ? "#38BDF8" : isDone ? "rgba(16,185,129,0.22)" : "rgba(255,255,255,0.08)",
                      color: isActive ? "#060A10" : isDone ? "#34D399" : "#9BB2CB",
                    }}
                  >
                    {isDone && !isActive ? <CheckCircle2 className="h-4 w-4" /> : st.num}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold leading-snug text-white">{st.title}</div>
                    <div className="mt-0.5 font-mono text-xs text-[#849DB8]">{st.duration}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Interactive Codelab Step Content */}
        <div className="glass-panel-cyan flex flex-col justify-between rounded-2xl p-7 xl:col-span-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={step.num}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22 }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full border border-[#38BDF8]/40 bg-[#38BDF8]/12 px-3 py-1 font-mono text-xs font-extrabold text-[#38BDF8]">
                  STEP {step.num} OF {CODELAB_STEPS.length} | {step.duration}
                </span>
                <span className="font-mono text-xs text-[#8DA5BF]">Target: QNX Neutrino RTOS 8.0</span>
              </div>

              <h3 className="mt-4 text-2xl font-extrabold text-white">{step.title}</h3>
              <div className="mt-2 rounded-xl border border-emerald-500/25 bg-emerald-950/25 px-4 py-3 text-sm font-semibold text-emerald-200">
                Learning Objective: {step.goal}
              </div>

              <p className="mt-4 text-base leading-relaxed text-[#C5D5E8]">{step.body}</p>

              <div className="mt-5 overflow-hidden rounded-2xl border border-white/12 bg-[#05080E]">
                <div className="flex items-center justify-between border-b border-white/10 bg-[#0D141F] px-4 py-2.5">
                  <span className="flex items-center gap-2 font-mono text-xs font-bold text-[#38BDF8]">
                    <Terminal className="h-3.5 w-3.5" />
                    {step.codeLabel}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1 font-mono text-xs font-bold text-white hover:border-[#38BDF8] hover:text-[#38BDF8]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? "Copied!" : "Copy Code"}</span>
                  </button>
                </div>
                <pre className="overflow-x-auto p-5 font-mono text-xs leading-relaxed text-[#D8E9FA]">
                  {step.code}
                </pre>
              </div>

              {/* INTERACTIVE VERIFICATION CHECKPOINT */}
              <div className="mt-5 rounded-xl border border-white/10 bg-[#070C14] p-4">
                <div className="flex items-center gap-2 font-mono text-xs font-extrabold text-amber-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  QUICK VERIFICATION CHECKPOINT
                </div>
                <p className="mt-1.5 text-sm font-semibold text-white">{step.checkpoint}</p>
                <div className="mt-3 flex flex-wrap gap-2.5">
                  {step.options.map((opt, idx) => {
                    const picked = answers[activeStep] === idx;
                    const isRight = idx === step.correctIdx;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => handleAnswer(idx)}
                        className={`rounded-lg border px-3.5 py-2 font-mono text-xs font-bold transition ${
                          picked
                            ? isRight
                              ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                              : "border-red-400 bg-red-500/20 text-red-200"
                            : "border-white/12 bg-white/[0.03] text-[#C2D4E7] hover:border-[#38BDF8]/50"
                        }`}
                      >
                        {opt}
                        {picked && isRight ? " [VERIFIED]" : ""}
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          </AnimatePresence>

          <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5">
            <button
              type="button"
              disabled={activeStep === 0}
              onClick={() => setActiveStep((s) => Math.max(0, s - 1))}
              className="rounded-full border border-white/15 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-35"
            >
              Previous Step
            </button>

            <div className="flex flex-wrap gap-2.5">
              {onOpenBuildfile && step.num === 3 && (
                <button
                  type="button"
                  onClick={onOpenBuildfile}
                  className="flex items-center gap-1.5 rounded-full border border-amber-400/45 bg-amber-400/12 px-4 py-2.5 text-sm font-bold text-amber-200 hover:bg-amber-400 hover:text-[#05080D]"
                >
                  <FileCode2 className="h-4 w-4" />
                  <span>Open mkifs Auditor</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenAnalyzer}
                className="rounded-full border border-[#38BDF8]/45 bg-[#38BDF8]/12 px-5 py-2.5 text-sm font-bold text-[#38BDF8] hover:bg-[#38BDF8] hover:text-[#060A10]"
              >
                Try Live in Logic Analyzer
              </button>
              {activeStep < CODELAB_STEPS.length - 1 && (
                <button
                  type="button"
                  onClick={markNext}
                  className="flex items-center gap-1.5 rounded-full bg-[#38BDF8] px-5 py-2.5 text-sm font-extrabold text-[#060A10] hover:bg-[#7DD3FC]"
                >
                  <span>Next Step</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
