import React, { useState } from "react";
import { motion } from "framer-motion";
import { Radio, ShieldCheck, AlertTriangle, BarChart3 } from "lucide-react";

interface IpcSample {
  client: string;
  server: string;
  chid: string;
  startUs: number;
  endUs: number;
  latencyUs: number;
}

export function IpcTopologyGraph({
  ipcSamples,
  budgetUs,
}: {
  ipcSamples: IpcSample[];
  budgetUs: number;
}) {
  const [selectedChid, setSelectedChid] = useState<string | null>(ipcSamples[0]?.chid || null);

  const clients = Array.from(new Set(ipcSamples.map((s) => s.client)));
  const channels = Array.from(new Set(ipcSamples.map((s) => `chid:${s.chid}`)));
  const servers = Array.from(new Set(ipcSamples.map((s) => s.server)));

  const rowY = (i: number, n: number) => (n <= 1 ? 205 : 112 + (i / (n - 1)) * 188);
  const selectedSample =
    ipcSamples.find((s) => s.chid === selectedChid) || ipcSamples[0] || null;

  const maxLat = Math.max(budgetUs * 1.15, ...ipcSamples.map((s) => s.latencyUs), 50);

  return (
    <div className="space-y-6">
      <div className="glass-panel-cyan rounded-2xl p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-2 font-mono text-xs font-extrabold uppercase tracking-wider text-[#38BDF8]">
              <Radio className="h-4 w-4" />
              QNX NEUTRINO NATIVE MICROKERNEL MESSAGE PASSING
            </span>
            <h2 className="mt-1 text-xl font-extrabold text-white">
              Live MsgSend() to Channel (chid) to MsgReply() Packet Topology
            </h2>
          </div>
          <span className="rounded-full border border-[#38BDF8]/35 bg-[#38BDF8]/12 px-3.5 py-1 font-mono text-xs font-bold text-[#38BDF8]">
            {ipcSamples.length} Active Microkernel Channels
          </span>
        </div>

        <div className="osc-grid overflow-x-auto rounded-xl border border-white/10 p-4">
          <svg viewBox="0 0 960 390" className="min-w-[780px] w-full">
            <text x="150" y="30" textAnchor="middle" fill="#38BDF8" fontSize="12" fontFamily="monospace" fontWeight="800">
              01 / CLIENT THREADS (MsgSend)
            </text>
            <text x="480" y="30" textAnchor="middle" fill="#F59E0B" fontSize="12" fontFamily="monospace" fontWeight="800">
              02 / QNX CHANNELS (ChannelCreate)
            </text>
            <text x="810" y="30" textAnchor="middle" fill="#10B981" fontSize="12" fontFamily="monospace" fontWeight="800">
              03 / RESOURCE MANAGERS (MsgReply)
            </text>

            {/* Animated SVG Paths + Traveling Energy Pulses */}
            {ipcSamples.map((s, idx) => {
              const ci = Math.max(0, clients.indexOf(s.client));
              const chi = Math.max(0, channels.indexOf(`chid:${s.chid}`));
              const si = Math.max(0, servers.indexOf(s.server));
              const y1 = rowY(ci, clients.length);
              const y2 = rowY(chi, channels.length);
              const y3 = rowY(si, servers.length);
              const slow = s.latencyUs > budgetUs;
              const colLeft = slow ? "#EF4444" : "#38BDF8";
              const colRight = slow ? "#EF4444" : "#10B981";
              const pathLeft = `M 260 ${y1} C 330 ${y1}, 350 ${y2}, 400 ${y2}`;
              const pathRight = `M 560 ${y2} C 630 ${y2}, 650 ${y3}, 700 ${y3}`;
              const pulseDur = slow ? "2.4s" : "1.15s";

              return (
                <g key={`edge-${idx}`}>
                  <path d={pathLeft} fill="none" stroke={colLeft} strokeWidth="2.4" className="ipc-beam" />
                  <path d={pathRight} fill="none" stroke={colRight} strokeWidth="2.4" className="ipc-beam" />
                  <circle r="5" fill="#FFFFFF" stroke={colLeft} strokeWidth="2">
                    <animateMotion dur={pulseDur} repeatCount="indefinite" path={pathLeft} />
                  </circle>
                  <circle r="5" fill="#FFFFFF" stroke={colRight} strokeWidth="2">
                    <animateMotion dur={pulseDur} begin="0.45s" repeatCount="indefinite" path={pathRight} />
                  </circle>
                </g>
              );
            })}

            {clients.map((cl, i) => {
              const y = rowY(i, clients.length);
              return (
                <g key={cl} transform={`translate(40, ${y - 26})`}>
                  <rect width="220" height="52" rx="14" fill="#101824" stroke="#38BDF8" strokeWidth="1.6" />
                  <text x="110" y="31" textAnchor="middle" fill="#FFFFFF" fontSize="13.5" fontFamily="monospace" fontWeight="800">
                    {cl}
                  </text>
                </g>
              );
            })}

            {channels.map((ch, i) => {
              const y = rowY(i, channels.length);
              const rawId = ch.replace("chid:", "");
              const isSel = selectedSample?.chid === rawId;
              return (
                <g
                  key={ch}
                  transform={`translate(400, ${y - 24})`}
                  onClick={() => setSelectedChid(rawId)}
                  style={{ cursor: "pointer" }}
                >
                  <rect
                    width="160"
                    height="48"
                    rx="14"
                    fill={isSel ? "#241D0F" : "#18150E"}
                    stroke={isSel ? "#FBBF24" : "#F59E0B"}
                    strokeWidth={isSel ? "2.5" : "1.5"}
                  />
                  <text x="80" y="29" textAnchor="middle" fill="#FDE68A" fontSize="13.5" fontFamily="monospace" fontWeight="800">
                    {ch}
                  </text>
                </g>
              );
            })}

            {ipcSamples.map((s, idx) => {
              const chi = Math.max(0, channels.indexOf(`chid:${s.chid}`));
              const y2 = rowY(chi, channels.length);
              const slow = s.latencyUs > budgetUs;
              return (
                <g key={`badge-${idx}`}>
                  <rect
                    x="434"
                    y={y2 - 54}
                    width="92"
                    height="22"
                    rx="7"
                    fill={slow ? "#2A1116" : "#0D1E2E"}
                    stroke={slow ? "rgba(239,68,68,0.68)" : "rgba(56,189,248,0.58)"}
                    strokeWidth="1"
                  />
                  <text x="480" y={y2 - 39} textAnchor="middle" fill={slow ? "#FCA5A5" : "#BAE6FD"} fontSize="11" fontFamily="monospace" fontWeight="800">
                    {s.latencyUs}us RTT
                  </text>
                </g>
              );
            })}

            {servers.map((sv, i) => {
              const y = rowY(i, servers.length);
              return (
                <g key={sv} transform={`translate(700, ${y - 26})`}>
                  <rect width="220" height="52" rx="14" fill="#0D1C17" stroke="#10B981" strokeWidth="1.6" />
                  <text x="110" y="31" textAnchor="middle" fill="#FFFFFF" fontSize="13.5" fontFamily="monospace" fontWeight="800">
                    {sv}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* BOTTOM ANALYTICS: LATENCY HISTOGRAM + CHANNEL DEEP INSPECTOR */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="glass-panel rounded-2xl p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <span className="flex items-center gap-2 font-mono text-xs font-extrabold uppercase tracking-wider text-[#38BDF8]">
              <BarChart3 className="h-4 w-4" />
              IPC RTT VS. DEADLINE BUDGET ({budgetUs}us)
            </span>
            <span className="font-mono text-xs text-[#8DA5C0]">Click channel bar to inspect</span>
          </div>

          <div className="space-y-3">
            {ipcSamples.map((s, idx) => {
              const pct = Math.min(100, Math.max(6, Math.round((s.latencyUs / maxLat) * 100)));
              const budgetPct = Math.min(100, Math.round((budgetUs / maxLat) * 100));
              const slow = s.latencyUs > budgetUs;
              const isSel = selectedSample?.chid === s.chid;
              return (
                <button
                  key={`${s.chid}-${idx}`}
                  type="button"
                  onClick={() => setSelectedChid(s.chid)}
                  className={`w-full rounded-xl border p-3.5 text-left transition ${
                    isSel
                      ? "border-[#38BDF8]/55 bg-[#0D1A2B]"
                      : "border-white/10 bg-[#070C14] hover:border-white/25"
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between font-mono text-xs">
                    <span className="font-bold text-white">
                      <span className="text-[#38BDF8]">chid:{s.chid}</span> | {s.client} -&gt; {s.server}
                    </span>
                    <span className={`font-extrabold ${slow ? "text-red-400" : "text-emerald-400"}`}>
                      {s.latencyUs}us ({slow ? "OVER BUDGET" : `${Math.round(budgetUs - s.latencyUs)}us margin`})
                    </span>
                  </div>
                  <div className="relative h-3 w-full overflow-hidden rounded-full bg-white/10">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${pct}%` }}
                      transition={{ type: "spring", stiffness: 120, damping: 18 }}
                      className={`h-full rounded-full ${
                        slow ? "bg-gradient-to-r from-amber-500 to-red-500" : "bg-gradient-to-r from-[#38BDF8] to-emerald-400"
                      }`}
                    />
                    <div
                      className="absolute bottom-0 top-0 w-0.5 bg-amber-300 shadow-[0_0_8px_#F59E0B]"
                      style={{ left: `${budgetPct}%` }}
                      title={`Deadline ceiling: ${budgetUs}us`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* CHANNEL INSPECTOR */}
        <div className="glass-panel rounded-2xl p-5 lg:col-span-5">
          <div className="mb-3 font-mono text-xs font-extrabold uppercase tracking-wider text-amber-300">
            SELECTED CHANNEL MICROKERNEL SPEC
          </div>
          {selectedSample ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#060A11] p-3.5">
                <div>
                  <div className="font-mono text-lg font-extrabold text-white">
                    chid:{selectedSample.chid}
                  </div>
                  <div className="font-mono text-xs text-[#8DA5C0]">
                    {selectedSample.client} -&gt; {selectedSample.server}
                  </div>
                </div>
                {selectedSample.latencyUs > budgetUs ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-red-500/45 bg-red-500/15 px-3 py-1 font-mono text-xs font-bold text-red-300">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    VIOLATION
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/45 bg-emerald-500/15 px-3 py-1 font-mono text-xs font-bold text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    DETERMINISTIC
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
                <div className="rounded-xl bg-[#070C14] p-3">
                  <div className="text-[#7D95B0]">RTT Measured</div>
                  <div className="mt-1 text-base font-extrabold text-[#38BDF8]">{selectedSample.latencyUs}us</div>
                </div>
                <div className="rounded-xl bg-[#070C14] p-3">
                  <div className="text-[#7D95B0]">Trace Window</div>
                  <div className="mt-1 text-sm font-bold text-white">
                    {selectedSample.startUs}us..{selectedSample.endUs}us
                  </div>
                </div>
              </div>

              <pre className="overflow-x-auto rounded-xl border border-white/10 bg-[#05080E] p-3.5 font-mono text-[11px] leading-relaxed text-[#CDE5FA]">
{`/* Recommended QNX 8.0 Channel Flag */
int chid = ChannelCreate(
  _NTO_CHF_FIXED_PRIORITY | _NTO_CHF_PRIVATE
);
/* Prevents priority decay across MsgReceive() */`}
              </pre>
            </div>
          ) : (
            <div className="font-mono text-xs text-[#8DA5C0]">No IPC samples in this trace.</div>
          )}
        </div>
      </div>
    </div>
  );
}
