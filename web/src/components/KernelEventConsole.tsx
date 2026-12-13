import React, { useState, useMemo } from "react";
import { Terminal, Search, Download, Crosshair, ExternalLink } from "lucide-react";
import { exportPerfettoJson } from "../../../core/qnxTraceAnalyzer.mjs";

interface TraceEvent {
  timeUs: number;
  cpu: number;
  evClass: string;
  evType: string;
  proc: string;
  pid: number;
  tid: number;
  prio: number;
  partition: string;
  durUs: number;
  mutex?: string;
  chid?: string;
  target?: string;
  detail: string;
}

export function KernelEventConsole({
  events,
  playheadUs,
  onJumpToTime,
  report,
}: {
  events: TraceEvent[];
  playheadUs: number;
  onJumpToTime: (us: number) => void;
  report: any;
}) {
  const [filter, setFilter] = useState<string>("ALL");
  const [query, setQuery] = useState<string>("");

  const filtered = useMemo(() => {
    return (events || []).filter((ev) => {
      if (filter === "MUTEX" && !ev.evType.includes("MUTEX") && ev.evType !== "PREEMPT_MED") return false;
      if (filter === "IPC" && ev.evClass !== "COMM") return false;
      if (filter === "ISR" && ev.evType !== "INT_ENTR") return false;
      if (filter === "APS" && ev.evClass !== "APS") return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        const hay = `${ev.proc} ${ev.evClass} ${ev.evType} ${ev.partition} ${ev.detail} ${ev.mutex || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, filter, query]);

  const handleExportJson = () => {
    const payload = {
      tool: "KevScope QNX 8.0 Analyzer",
      generatedAt: new Date().toISOString(),
      target: report.meta,
      verdict: report.verdict,
      determinismScore: report.determinismScore,
      deadlineBudgetUs: report.deadlineBudgetUs,
      inversions: report.inversions,
      ipcStats: report.ipcStats,
      isrStats: report.isrStats,
      apsPartitions: report.apsPartitions,
      apsBankruptcies: report.apsBankruptcies,
      deadlineMisses: report.deadlineMisses,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kevscope-qnx8-audit-${report.verdict.toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPerfetto = () => {
    const pf = exportPerfettoJson(report);
    const blob = new Blob([JSON.stringify(pf, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kevscope-qnx8-perfetto.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const badgeColor = (ev: TraceEvent) => {
    if (ev.evType === "MUTEX_WAIT" || ev.evType === "DEADLINE_MISS" || ev.evType === "BUDGET_BANKRUPT") {
      return "border-red-500/40 bg-red-500/15 text-red-300";
    }
    if (ev.evType === "PREEMPT_MED") return "border-amber-500/40 bg-amber-500/15 text-amber-300";
    if (ev.evClass === "COMM") return "border-[#38BDF8]/40 bg-[#38BDF8]/15 text-[#7DD3FC]";
    if (ev.evType === "INT_ENTR") return "border-purple-500/40 bg-purple-500/15 text-purple-300";
    return "border-emerald-500/35 bg-emerald-500/12 text-emerald-300";
  };

  return (
    <div className="glass-panel rounded-2xl p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-2 font-mono text-xs font-extrabold uppercase tracking-wider text-[#38BDF8]">
            <Terminal className="h-4 w-4" />
            LIVE QNX TRACEPRINTER EVENT STREAM
          </span>
          <h3 className="mt-1 text-lg font-extrabold text-white">
            Interactive Microkernel Event Inspector ({filtered.length} events)
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7E96B2]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter proc, mutex, chid..."
              className="w-48 rounded-full border border-white/12 bg-[#060A11] py-1.5 pl-8 pr-3 font-mono text-xs text-white placeholder-[#687F9B] focus:border-[#38BDF8] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-full border border-white/10 bg-[#060A11] p-1">
            {["ALL", "MUTEX", "IPC", "ISR", "APS"].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                  filter === cat
                    ? "bg-[#38BDF8] text-[#05080D]"
                    : "text-[#8EA6C2] hover:text-white"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportPerfetto}
            className="flex items-center gap-1.5 rounded-full border border-[#38BDF8]/45 bg-[#38BDF8]/12 px-3.5 py-1.5 font-mono text-xs font-bold text-[#7DD3FC] transition hover:bg-[#38BDF8] hover:text-[#05080D]"
            title="Download Chrome/Perfetto Trace Event JSON for ui.perfetto.dev"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Export Perfetto</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-400/12 px-3.5 py-1.5 font-mono text-xs font-bold text-emerald-300 transition hover:bg-emerald-400 hover:text-[#05080D]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export JSON Audit</span>
          </button>
        </div>
      </div>

      <div className="max-h-[290px] overflow-y-auto rounded-xl border border-white/10 bg-[#05080E]">
        <table className="w-full border-collapse text-left font-mono text-xs">
          <thead className="sticky top-0 z-10 border-b border-white/10 bg-[#0B121D] text-[11px] text-[#7E96B2]">
            <tr>
              <th className="px-2.5 py-2.5">TIME</th>
              <th className="px-2.5 py-2.5">CPU</th>
              <th className="px-2.5 py-2.5">EVENT TYPE</th>
              <th className="px-2.5 py-2.5">PROCESS</th>
              <th className="px-2.5 py-2.5">APS</th>
              <th className="px-2.5 py-2.5">DETAIL</th>
              <th className="px-2.5 py-2.5 text-right">SYNC</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {filtered.map((ev, idx) => {
              const isNearPlayhead = Math.abs(ev.timeUs - playheadUs) <= 22;
              return (
                <tr
                  key={`${ev.timeUs}-${idx}`}
                  onClick={() => onJumpToTime(ev.timeUs)}
                  className={`cursor-pointer transition-colors ${
                    isNearPlayhead
                      ? "bg-[#38BDF8]/16 text-white"
                      : "hover:bg-white/[0.04]"
                  }`}
                >
                  <td className="whitespace-nowrap px-2.5 py-2 font-bold text-[#38BDF8]">
                    {ev.timeUs}us
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 text-[#9BB4CF]">C0{ev.cpu}</td>
                  <td className="whitespace-nowrap px-2.5 py-2">
                    <span className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-extrabold ${badgeColor(ev)}`}>
                      {ev.evClass}:{ev.evType}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 font-bold text-white">
                    {ev.proc} <span className="text-[#7D95B0]">p{ev.prio}</span>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 text-[#9BB4CF]">{ev.partition}</td>
                  <td className="max-w-[200px] truncate px-2.5 py-2 text-[#B8CCE0]">
                    {ev.mutex ? `mutex=${ev.mutex} ` : ""}
                    {ev.chid ? `chid=${ev.chid} ` : ""}
                    {ev.detail || (ev.durUs ? `dur=${ev.durUs}us` : "kernel event")}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 text-right">
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#38BDF8]">
                      <Crosshair className="h-3 w-3" />
                      Jump
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
