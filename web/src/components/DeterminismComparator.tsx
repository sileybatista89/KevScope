import React, { useState } from "react";
import { motion } from "framer-motion";
import { GitCompare, Copy, Check, Download, ArrowRight, ShieldCheck } from "lucide-react";

export function DeterminismComparator({
  currentReport,
  cleanReport,
  isFixedActive,
  onToggleFixed,
}: {
  currentReport: any;
  cleanReport: any;
  isFixedActive: boolean;
  onToggleFixed: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const mutexName = currentReport.inversions[0]?.mutex || "g_can_bus_lock";
  const maxStallBefore = currentReport.inversions[0]?.durationUs ?? 385;
  const scoreBefore = currentReport.determinismScore;
  const scoreAfter = cleanReport.determinismScore;
  const p99Before = Math.max(maxStallBefore, currentReport.ipcStats.p99Us || 38);
  const p99After = cleanReport.ipcStats.p99Us || 19;
  const reductionPct = Math.round(((p99Before - p99After) / Math.max(1, p99Before)) * 100);

  const unifiedDiffLines = [
    { type: "ctx", text: "/* target/qnx8/ipc_workload.c (QNX Neutrino 8.0) */" },
    { type: "del", text: `- pthread_mutex_init(&${mutexName}, NULL);` },
    { type: "add", text: "+ pthread_mutexattr_t attr;" },
    { type: "add", text: "+ pthread_mutexattr_init(&attr);" },
    { type: "add", text: "+ pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT);" },
    { type: "add", text: `+ pthread_mutex_init(&${mutexName}, &attr);` },
    { type: "ctx", text: " " },
    { type: "del", text: "- int chid = ChannelCreate(0);" },
    { type: "add", text: "+ int chid = ChannelCreate(_NTO_CHF_FIXED_PRIORITY);" },
  ];

  const patchText = unifiedDiffLines.map((l) => l.text).join("\n");

  const handleCopy = async () => {
    await navigator.clipboard.writeText(patchText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadPatch = () => {
    const blob = new Blob([patchText + "\n"], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "qnx8_prio_inherit_fix.patch";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="glass-panel rounded-2xl p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-2 font-mono text-xs font-extrabold uppercase tracking-wider text-[#38BDF8]">
            <GitCompare className="h-4 w-4" />
            BEFORE VS. AFTER DETERMINISM SIMULATOR
          </span>
          <h3 className="mt-1 text-lg font-extrabold text-white">
            PTHREAD_PRIO_INHERIT Impact &amp; C11 Remediation Diff
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 font-mono text-xs font-bold text-white transition hover:border-[#38BDF8] hover:text-[#38BDF8]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? "Copied Patch" : "Copy C11 Diff"}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPatch}
            className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 font-mono text-xs font-bold text-white transition hover:border-emerald-400 hover:text-emerald-300"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export .patch</span>
          </button>
          <button
            type="button"
            onClick={onToggleFixed}
            className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 font-mono text-xs font-extrabold transition ${
              isFixedActive
                ? "border border-emerald-400 bg-emerald-400/20 text-emerald-200"
                : "bg-[#38BDF8] text-[#05080D] hover:bg-[#7DD3FC]"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{isFixedActive ? "Showing Patched Trace" : "Simulate Patched Kernel"}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Metric Delta Bars */}
        <div className="space-y-3 lg:col-span-5">
          <div className="rounded-xl border border-white/10 bg-[#060A11] p-3.5">
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="text-[#91A8C2]">Worst-Case Tail Latency</span>
              <span className="font-extrabold text-emerald-400">-{reductionPct}% reduction</span>
            </div>
            <div className="mt-2.5 space-y-2">
              <div>
                <div className="mb-1 flex justify-between font-mono text-[11px]">
                  <span className="text-red-300">Baseline (No Inheritance)</span>
                  <span className="font-bold text-red-300">{p99Before}us</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: "100%" }}
                    transition={{ duration: 0.6 }}
                    className="h-full rounded-full bg-gradient-to-r from-amber-500 to-red-500"
                  />
                </div>
              </div>
              <div>
                <div className="mb-1 flex justify-between font-mono text-[11px]">
                  <span className="text-emerald-300">Patched (PTHREAD_PRIO_INHERIT)</span>
                  <span className="font-bold text-emerald-300">{p99After}us</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(5, Math.round((p99After / Math.max(1, p99Before)) * 100))}%` }}
                    transition={{ duration: 0.7 }}
                    className="h-full rounded-full bg-emerald-400"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-white/10 bg-[#060A11] p-3.5">
              <div className="font-mono text-[10px] uppercase text-[#8DA5C0]">Determinism Score</div>
              <div className="mt-1.5 flex items-center gap-2 font-mono text-lg font-extrabold">
                <span className="text-red-400">{scoreBefore}</span>
                <ArrowRight className="h-4 w-4 text-[#647B96]" />
                <span className="text-emerald-400">{scoreAfter}</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-emerald-300">
                +{Math.max(0, scoreAfter - scoreBefore)} safety pts
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#060A11] p-3.5">
              <div className="font-mono text-[10px] uppercase text-[#8DA5C0]">Inversion Stall</div>
              <div className="mt-1.5 flex items-center gap-2 font-mono text-lg font-extrabold">
                <span className="text-amber-400">{maxStallBefore}us</span>
                <ArrowRight className="h-4 w-4 text-[#647B96]" />
                <span className="text-emerald-400">0us</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[#38BDF8]">ISO 26262 compliant</div>
            </div>
          </div>
        </div>

        {/* Syntax-Highlighted C11 Unified Diff */}
        <div className="overflow-hidden rounded-xl border border-white/12 bg-[#05080E] lg:col-span-7">
          <div className="flex items-center justify-between border-b border-white/10 bg-[#0C1320] px-4 py-2 font-mono text-[11px]">
            <span className="font-bold text-[#38BDF8]">target/qnx8/ipc_workload.c</span>
            <span className="text-[#8DA5C0]">QNX SDP 8.0 C11 Unified Patch</span>
          </div>
          <div className="overflow-x-auto p-3 font-mono text-xs leading-6">
            {unifiedDiffLines.map((ln, idx) => (
              <div
                key={idx}
                className={`rounded px-2.5 ${
                  ln.type === "del"
                    ? "bg-red-500/15 text-red-300"
                    : ln.type === "add"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "text-[#7A92AE]"
                }`}
              >
                {ln.text}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
