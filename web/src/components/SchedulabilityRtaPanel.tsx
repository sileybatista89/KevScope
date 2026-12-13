import React, { useState, useMemo } from "react";
import { motion } from "framer-motion";
import { Calculator, CheckCircle2, XCircle, Copy, Check, Binary, Download, Gauge } from "lucide-react";
import {
  generateSampleKevBinary,
  parseKevBinaryHeader,
  computeTraceloggerPlan,
} from "../../../core/qnxTraceAnalyzer.mjs";

const GH_ACTIONS_YAML = `name: QNX 8.0 Safety Determinism Gate
on: [push, pull_request]
jobs:
  kevscope-gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - run: node cli/kevscope.mjs analyze trace.txt --budget-us 250
      - run: node cli/kevscope.mjs lint-buildfile target/qnx8/qnx8-qemu.build`;

export function SchedulabilityRtaPanel({ rta }: { rta: any }) {
  const [copiedCi, setCopiedCi] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [kevPreview, setKevPreview] = useState<any>(null);
  const [ramMb, setRamMb] = useState<number>(512);
  const [wideMode, setWideMode] = useState<boolean>(false);
  const [allClasses, setAllClasses] = useState<boolean>(false);

  const tracePlan = useMemo(
    () => computeTraceloggerPlan({ ramMb, cpuCount: 4, durationSec: 4, wideMode, captureAllClasses: allClasses }),
    [ramMb, wideMode, allClasses]
  );

  if (!rta) return null;

  const handleCopyCmd = async () => {
    await navigator.clipboard.writeText(tracePlan.command);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1600);
  };

  const handleCopyCi = async () => {
    await navigator.clipboard.writeText(GH_ACTIONS_YAML);
    setCopiedCi(true);
    setTimeout(() => setCopiedCi(false), 1800);
  };

  const handleInspectBinaryKev = () => {
    const bytes = generateSampleKevBinary();
    const parsed = parseKevBinaryHeader(bytes);
    const hexPreview = Array.from(bytes.slice(0, 32))
      .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
      .join(" ");
    setKevPreview({ ...parsed, hexPreview, bytes });
  };

  const handleDownloadSampleKev = () => {
    const bytes = kevPreview?.bytes || generateSampleKevBinary();
    const blob = new Blob([bytes], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "qnx8_qemu_sample.kev";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* LEFT: MATHEMATICAL RESPONSE-TIME ANALYSIS (RTA / LIU-LAYLAND) */}
      <div className="glass-panel-cyan rounded-2xl p-5 xl:col-span-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-2 font-mono text-xs font-extrabold uppercase tracking-wider text-[#38BDF8]">
              <Calculator className="h-4 w-4" />
              ISO 26262 RESPONSE-TIME ANALYSIS (RTA / LIU-LAYLAND PROOF)
            </span>
            <h3 className="mt-1 text-lg font-extrabold text-white">
              Mathematical Worst-Case Response Time (WCRT) Schedulability Matrix
            </h3>
          </div>

          <div className="flex items-center gap-2 font-mono text-xs">
            <span className="rounded-lg border border-white/12 bg-[#060A11] px-3 py-1.5 text-[#9BB4CF]">
              CPU Util: <strong className="text-white">{rta.totalUtilPct}%</strong> / Bound{" "}
              <strong className="text-[#38BDF8]">{rta.liuLaylandBoundPct}%</strong>
            </span>
            <span
              className={`rounded-lg border px-3 py-1.5 font-extrabold ${
                rta.allSchedulable
                  ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-300"
                  : "border-red-400/50 bg-red-500/18 text-red-300"
              }`}
            >
              {rta.allSchedulable ? "PROVEN SCHEDULABLE" : "RTA UNSCHEDULABLE"}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#05080E]">
          <table className="w-full border-collapse text-left font-mono text-xs">
            <thead className="border-b border-white/10 bg-[#0B121D] text-[#8DA5BF]">
              <tr>
                <th className="px-3 py-2.5">THREAD (PRIO)</th>
                <th className="px-3 py-2.5">WCET (C)</th>
                <th className="px-3 py-2.5">BLOCKING (B)</th>
                <th className="px-3 py-2.5">WCRT (R)</th>
                <th className="px-3 py-2.5">DEADLINE (D)</th>
                <th className="px-3 py-2.5 text-right">PROOF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {rta.tasks.map((task: any) => (
                <tr key={task.proc} className="hover:bg-white/[0.03]">
                  <td className="px-3 py-2.5 font-bold text-white">
                    {task.proc} <span className="text-[#38BDF8]">p{task.prio}</span>
                  </td>
                  <td className="px-3 py-2.5 text-[#B6CAE0]">{task.wcetUs}us</td>
                  <td className={`px-3 py-2.5 font-bold ${task.blockingUs > 50 ? "text-red-400" : "text-emerald-400"}`}>
                    {task.blockingUs}us
                  </td>
                  <td className={`px-3 py-2.5 font-extrabold ${task.schedulable ? "text-[#38BDF8]" : "text-red-400"}`}>
                    {task.wcrtUs}us
                  </td>
                  <td className="px-3 py-2.5 text-[#9BB4CF]">{task.deadlineUs}us</td>
                  <td className="px-3 py-2.5 text-right">
                    {task.schedulable ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 font-extrabold text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        PASS (+{task.marginUs}us)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md bg-red-500/18 px-2 py-0.5 font-extrabold text-red-300">
                        <XCircle className="h-3.5 w-3.5" />
                        MISS ({task.marginUs}us)
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* RIGHT: BINARY .KEV INSPECTOR + 1-CLICK GITHUB ACTIONS CI WORKFLOW */}
      <div className="glass-panel flex flex-col justify-between gap-4 rounded-2xl p-5 xl:col-span-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-mono text-xs font-extrabold uppercase tracking-wider text-amber-300">
              <Binary className="h-4 w-4" />
              BINARY .KEV INSPECTOR &amp; CI WORKFLOW
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleInspectBinaryKev}
                className="rounded-full border border-[#38BDF8]/45 bg-[#38BDF8]/14 px-3 py-1 font-mono text-xs font-bold text-[#7DD3FC] hover:bg-[#38BDF8] hover:text-[#05080D]"
              >
                Inspect Sample .kev
              </button>
              <button
                type="button"
                onClick={handleDownloadSampleKev}
                className="flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1 font-mono text-xs font-bold text-white hover:border-emerald-400 hover:text-emerald-300"
              >
                <Download className="h-3.5 w-3.5" />
                .kev
              </button>
            </div>
          </div>

          {kevPreview && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-3 rounded-xl border border-emerald-400/40 bg-emerald-950/25 p-3 font-mono text-xs"
            >
              <div className="font-extrabold text-emerald-300">
                PARSED BINARY QNX TRACE_HEADER ({kevPreview.meta.byteSize} bytes)
              </div>
              <div className="mt-1 text-[#C5D8EC]">
                Release: {kevPreview.meta.sysRelease} | {kevPreview.meta.machine} | {kevPreview.meta.cpuCount} CPUs |{" "}
                {(kevPreview.meta.cyclesPerSec / 1e9).toFixed(1)} GHz
              </div>
              <div className="mt-1.5 truncate text-[11px] text-[#7D95B0]">
                HEX[0..31]: {kevPreview.hexPreview}
              </div>
            </motion.div>
          )}

          {/* TRACELOGGER PROBE-EFFECT & /dev/shmem BUFFER CALCULATOR */}
          <div className="mt-4 rounded-xl border border-white/10 bg-[#060A11] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-mono text-xs font-extrabold text-[#38BDF8]">
                <Gauge className="h-3.5 w-3.5" />
                TRACELOGGER PROBE-EFFECT &amp; /dev/shmem PLANNER
              </span>
              <span
                className={`rounded-md px-2 py-0.5 font-mono text-xs font-extrabold ${
                  tracePlan.probeRisk === "LOW_SAFE"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : tracePlan.probeRisk === "MODERATE"
                    ? "bg-amber-500/18 text-amber-300"
                    : "bg-red-500/18 text-red-300"
                }`}
              >
                {tracePlan.probeOverheadPct}% CPU ({tracePlan.probeRisk.replace(/_/g, " ")})
              </span>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-xs">
              {[256, 512, 1024].map((mb) => (
                <button
                  key={mb}
                  type="button"
                  onClick={() => setRamMb(mb)}
                  className={`rounded-md border px-2.5 py-1 font-bold ${
                    ramMb === mb ? "border-[#38BDF8] bg-[#38BDF8]/18 text-white" : "border-white/12 text-[#8EA6C2]"
                  }`}
                >
                  {mb}MB RAM
                </button>
              ))}
              <button
                type="button"
                onClick={() => setWideMode((v) => !v)}
                className={`rounded-md border px-2.5 py-1 font-bold ${
                  wideMode ? "border-amber-400 bg-amber-500/18 text-amber-200" : "border-white/12 text-[#8EA6C2]"
                }`}
              >
                Wide (-w): {wideMode ? "ON" : "OFF"}
              </button>
              <button
                type="button"
                onClick={() => setAllClasses((v) => !v)}
                className={`rounded-md border px-2.5 py-1 font-bold ${
                  allClasses ? "border-red-400 bg-red-500/18 text-red-200" : "border-white/12 text-[#8EA6C2]"
                }`}
              >
                All Classes: {allClasses ? "ON" : "Filtered"}
              </button>
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#04070C] px-3 py-2 font-mono text-xs text-[#CDE3FA]">
              <span className="truncate">{tracePlan.command}</span>
              <button
                type="button"
                onClick={handleCopyCmd}
                className="shrink-0 text-[#38BDF8] hover:text-white"
                title="Copy safe tracelogger command"
              >
                {copiedCmd ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
            <div className="mt-1.5 font-mono text-xs text-[#849DB8]">
              Contiguous /dev/shmem: {tracePlan.totalShmemMb} MB ({tracePlan.ramPct}% of target RAM) | {tracePlan.buffers} x {tracePlan.perBufferKb}KB ring buffers
            </div>
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-xs font-bold text-[#9BB4CF]">
              .github/workflows/qnx-safety-gate.yml
            </span>
            <button
              type="button"
              onClick={handleCopyCi}
              className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1 font-mono text-xs font-bold text-white hover:border-[#38BDF8] hover:text-[#38BDF8]"
            >
              {copiedCi ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedCi ? "Copied YAML" : "Copy CI Gate"}</span>
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-white/10 bg-[#05080E] p-3.5 font-mono text-xs leading-relaxed text-[#CFE4FA]">
            {GH_ACTIONS_YAML}
          </pre>
        </div>
      </div>
    </div>
  );
}
