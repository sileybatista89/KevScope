import React, { useState, useMemo } from "react";
import { motion } from "framer-motion";
import { CheckCircle2, AlertTriangle, XCircle, Wrench, Shield, Download, Code2, GitCompare } from "lucide-react";
import { auditQnxBuildfile, generateSecpolPolicy } from "../../../core/qnxTraceAnalyzer.mjs";

const DEFAULT_QNX_BUILDFILE = `[virtual=x86_64,bios +compress] boot = {
    startup-x86
    PATH=/proc/boot:/bin:/usr/bin LD_LIBRARY_PATH=/proc/boot:/lib:/usr/lib procnto-smp-instr -v
}

[+script] startup-script = {
    procmgr_symlink ../../proc/boot/libc.so.6 /usr/lib/ldqnx-64.so.2
    display_msg "KevScope QNX 8.0 Instrumented RTOS Image Booted"

    slogger2 &
    waitfor /dev/slog 4

    # Adaptive Partitioning Scheduler (APS) CPU Budgets
    aps create -b 50 SafetyControl
    aps create -b 30 Perception
    aps create -b 20 Telemetry

    qconn &
    reopen /dev/console
    [+session] ksh &
}

[type=link] /bin/sh=/proc/boot/ksh
[type=link] /tmp=/dev/shmem

libc.so
libm.so
[data=c]
ksh
slogger2
aps
tracelogger
traceprinter
qconn
ipc_workload
`;

const HARDENED_QNX_BUILDFILE = `[virtual=x86_64,bios +compress] boot = {
    startup-x86
    PATH=/proc/boot:/bin:/usr/bin LD_LIBRARY_PATH=/proc/boot:/lib:/usr/lib procnto-smp-instr -v -P
}

[+script] startup-script = {
    procmgr_symlink ../../proc/boot/libc.so.6 /usr/lib/ldqnx-64.so.2
    display_msg "KevScope QNX 8.0 Hardened RTOS Image Booted"

    secpolpush -f /etc/system/secpol.bin
    slogger2 &
    waitfor /dev/slog 4

    # Adaptive Partitioning Scheduler (APS) CPU Budgets
    aps create -b 55 SafetyControl
    aps create -b 30 Perception
    aps create -b 15 Telemetry

    # qconn disabled for production attack-surface minimization
    reopen /dev/console
    [+session] ksh &
}

[type=link] /bin/sh=/proc/boot/ksh
[type=link] /tmp=/dev/shmem

libc.so
libm.so
[data=c]
ksh
secpolpush
slogger2
aps
tracelogger
traceprinter
ipc_workload
`;

export function BuildfileAuditor({
  threads = [],
  ipcSamples = [],
}: {
  threads?: any[];
  ipcSamples?: any[];
}) {
  const [buildText, setBuildText] = useState(DEFAULT_QNX_BUILDFILE);
  const [mode, setMode] = useState<"editor" | "diff" | "secpol">("editor");

  const audit = useMemo(() => auditQnxBuildfile(buildText), [buildText]);
  const secpolText = useMemo(() => generateSecpolPolicy(threads, ipcSamples), [threads, ipcSamples]);

  const parsedAps = useMemo(() => {
    const matches = [...buildText.matchAll(/aps\s+create\s+-b\s+(\d+)\s+(\S+)/g)];
    return matches.map((m) => ({ pct: Number(m[1]), name: m[2] }));
  }, [buildText]);

  const radius = 38;
  const circ = 2 * Math.PI * radius;
  const dashOffset = circ - (audit.score / 100) * circ;
  const ringColor = audit.score === 100 ? "#10B981" : audit.score >= 75 ? "#38BDF8" : "#F59E0B";

  const handleDownloadBuildfile = () => {
    const blob = new Blob([buildText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "qnx8-qemu-hardened.build";
    a.click();
    URL.revokeObjectURL(url);
  };

  const diffPreview = [
    { type: "del", text: "- procnto-smp-instr -v" },
    { type: "add", text: "+ procnto-smp-instr -v -P" },
    { type: "add", text: "+ secpolpush -f /etc/system/secpol.bin" },
    { type: "del", text: "- aps create -b 50 SafetyControl" },
    { type: "add", text: "+ aps create -b 55 SafetyControl" },
    { type: "del", text: "- aps create -b 20 Telemetry" },
    { type: "add", text: "+ aps create -b 15 Telemetry" },
    { type: "del", text: "- qconn &" },
    { type: "add", text: "+ # qconn disabled for production hardening" },
  ];

  const apsColors = ["#38BDF8", "#10B981", "#F59E0B", "#A855F7"];

  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
      {/* Left: Editable mkifs Buildfile + Diff Toggle */}
      <div className="glass-panel-cyan rounded-2xl p-6 xl:sticky xl:top-24 xl:col-span-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="font-mono text-xs font-extrabold uppercase tracking-wider text-[#38BDF8]">
              QNX 8.0 MKIFS &amp; SECPOL STATIC AUDITOR
            </span>
            <h2 className="mt-1 text-xl font-extrabold text-white">qnx8-qemu.build Policy Workbench</h2>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="flex rounded-full border border-white/12 bg-[#060A11] p-1">
              <button
                type="button"
                onClick={() => setMode("editor")}
                className={`flex items-center gap-1 rounded-full px-3 py-1 font-mono text-xs font-bold transition ${
                  mode === "editor" ? "bg-[#38BDF8]/20 text-[#38BDF8]" : "text-[#8EA6C2]"
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                Editor
              </button>
              <button
                type="button"
                onClick={() => setMode("diff")}
                className={`flex items-center gap-1 rounded-full px-3 py-1 font-mono text-xs font-bold transition ${
                  mode === "diff" ? "bg-[#38BDF8]/20 text-[#38BDF8]" : "text-[#8EA6C2]"
                }`}
              >
                <GitCompare className="h-3.5 w-3.5" />
                Hardening Diff
              </button>
              <button
                type="button"
                onClick={() => setMode("secpol")}
                className={`flex items-center gap-1 rounded-full px-3 py-1 font-mono text-xs font-bold transition ${
                  mode === "secpol" ? "bg-emerald-500/20 text-emerald-300" : "text-[#8EA6C2]"
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                secpol.cfg
              </button>
            </div>

            <button
              type="button"
              onClick={() => setBuildText(DEFAULT_QNX_BUILDFILE)}
              className="rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 font-mono text-xs font-bold text-[#B8CCE0] hover:border-white/30"
            >
              Dev Image
            </button>
            <button
              type="button"
              onClick={() => setBuildText(HARDENED_QNX_BUILDFILE)}
              className="flex items-center gap-1.5 rounded-full bg-[#38BDF8] px-4 py-1.5 font-mono text-xs font-extrabold text-[#060A10] hover:bg-[#7DD3FC]"
            >
              <Wrench className="h-3.5 w-3.5" />
              Apply Production Hardening
            </button>
            <button
              type="button"
              onClick={handleDownloadBuildfile}
              className="flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-400/12 px-3.5 py-1.5 font-mono text-xs font-bold text-emerald-300 hover:bg-emerald-400 hover:text-[#05080D]"
            >
              <Download className="h-3.5 w-3.5" />
              .build
            </button>
          </div>
        </div>

        {mode === "editor" ? (
          <textarea
            value={buildText}
            onChange={(e) => setBuildText(e.target.value)}
            spellCheck={false}
            className="h-[420px] w-full rounded-xl border border-white/12 bg-[#05080E] p-4 font-mono text-xs leading-relaxed text-[#D8E7F7] focus:border-[#38BDF8] focus:outline-none"
          />
        ) : mode === "secpol" ? (
          <div className="h-[420px] overflow-y-auto rounded-xl border border-emerald-500/30 bg-[#05080E] p-4 font-mono text-xs leading-6 text-[#A7F3D0]">
            <pre className="whitespace-pre-wrap">{secpolText}</pre>
          </div>
        ) : (
          <div className="h-[420px] overflow-y-auto rounded-xl border border-white/12 bg-[#05080E] p-4 font-mono text-xs leading-7">
            <div className="mb-2 text-[#7D95B0]">--- qnx8-qemu.build (development)</div>
            <div className="mb-3 text-[#7D95B0]">+++ qnx8-qemu-hardened.build (ISO 26262 / secpol)</div>
            {diffPreview.map((ln, i) => (
              <div
                key={i}
                className={`rounded px-3 ${
                  ln.type === "del"
                    ? "bg-red-500/15 text-red-300"
                    : "bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {ln.text}
              </div>
            ))}
          </div>
        )}

        {/* LIVE PARSED APS PARTITION BUDGET BAR */}
        <div className="mt-4 rounded-xl border border-white/10 bg-[#060A11] p-4">
          <div className="mb-2 flex items-center justify-between font-mono text-xs">
            <span className="font-bold text-[#9BB4CF]">LIVE PARSED APS PARTITION ALLOCATION</span>
            <span
              className={`font-extrabold ${
                audit.apsBudgetTotalPct > 100 ? "text-red-400" : "text-emerald-400"
              }`}
            >
              Total: {audit.apsBudgetTotalPct}% / 100%
            </span>
          </div>
          <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-white/10">
            {parsedAps.map((p, idx) => (
              <motion.div
                key={p.name}
                initial={{ width: 0 }}
                animate={{ width: `${Math.min(100, p.pct)}%` }}
                transition={{ type: "spring", stiffness: 120, damping: 18 }}
                style={{ backgroundColor: apsColors[idx % apsColors.length] }}
                className="h-full border-r border-[#060A11]"
                title={`${p.name}: ${p.pct}%`}
              />
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-4 font-mono text-[11px]">
            {parsedAps.map((p, idx) => (
              <span key={p.name} className="flex items-center gap-1.5 text-[#C5D6E8]">
                <span
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: apsColors[idx % apsColors.length] }}
                />
                {p.name}: <strong className="text-white">{p.pct}%</strong>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Right: Animated Circular Score Gauge + 8-Rule Compliance Checklist */}
      <div className="glass-panel rounded-2xl p-6 xl:col-span-5">
        <div className="mb-5 flex items-center justify-between gap-4 border-b border-white/10 pb-5">
          <div className="flex items-center gap-4">
            <div className="relative h-24 w-24 shrink-0">
              <svg viewBox="0 0 96 96" className="h-full w-full -rotate-90">
                <circle cx="48" cy="48" r={radius} fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="7" />
                <motion.circle
                  cx="48"
                  cy="48"
                  r={radius}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={circ}
                  animate={{ strokeDashoffset: dashOffset }}
                  transition={{ type: "spring", stiffness: 100, damping: 16 }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center font-mono">
                <span className="text-xl font-black text-white">{audit.score}</span>
                <span className="text-[10px] text-[#7D95B0]">/ 100</span>
              </div>
            </div>

            <div>
              <div className="font-mono text-xs uppercase text-[#8DA5BF]">IFS Hardening Score</div>
              <div className="mt-1 text-lg font-extrabold text-white">
                {audit.score === 100 ? "Production Certified" : "Dev / Unhardened Image"}
              </div>
              <div className="mt-0.5 font-mono text-xs text-emerald-400">
                {audit.passCount}/{audit.totalChecks} QNX 8.0 checks passing
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          {audit.findings.map((f) => (
            <motion.div
              key={f.id}
              layout
              className="rounded-xl border border-white/[0.08] bg-[#070C14] p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {f.passed ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  ) : f.severity === "CRITICAL" || f.severity === "HIGH" ? (
                    <XCircle className="h-4 w-4 shrink-0 text-red-400" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                  )}
                  <span className="text-xs font-extrabold text-white">{f.rule}</span>
                </div>
                <span
                  className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-extrabold ${
                    f.passed
                      ? "bg-emerald-500/15 text-emerald-300"
                      : f.severity === "CRITICAL" || f.severity === "HIGH"
                      ? "bg-red-500/18 text-red-300"
                      : "bg-amber-500/18 text-amber-300"
                  }`}
                >
                  {f.severity}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#9BB2CB]">{f.detail}</p>
              {f.safetyStandards && f.safetyStandards.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-[#38BDF8]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#7DD3FC]">
                    {f.asilImpact || "QM"}
                  </span>
                  {f.safetyStandards.map((std: string) => (
                    <span
                      key={std}
                      className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-[#9BB2CB]"
                    >
                      {std}
                    </span>
                  ))}
                </div>
              )}
            </motion.div>
          ))}
        </div>

        <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-950/20 px-4 py-3 font-mono text-xs text-emerald-300">
          <Shield className="h-4 w-4 shrink-0" />
          <span>CI Gate: node cli/kevscope.mjs lint-buildfile target/qnx8/qnx8-qemu.build</span>
        </div>
      </div>
    </div>
  );
}
