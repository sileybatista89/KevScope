import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ZoomIn,
  ZoomOut,
  AlertOctagon,
  Play,
  Pause,
  RotateCcw,
  Target,
  X,
} from "lucide-react";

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

interface IpcSample {
  client: string;
  server: string;
  chid: string;
  startUs: number;
  endUs: number;
  latencyUs: number;
}

export function SwimlaneOscilloscope({
  cpuCount,
  spans,
  inversions,
  ipcSamples,
  timeBounds,
  onSelectSpan,
  selectedSpan,
  playheadUs,
  onSetPlayheadUs,
  isPlaying,
  onTogglePlay,
  playbackSpeed,
  onSetPlaybackSpeed,
}: {
  cpuCount: number;
  spans: SpanItem[];
  inversions: InversionItem[];
  ipcSamples: IpcSample[];
  timeBounds: { minUs: number; maxUs: number; windowUs: number };
  onSelectSpan: (sp: SpanItem | null) => void;
  selectedSpan?: SpanItem | null;
  playheadUs: number;
  onSetPlayheadUs: (us: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  playbackSpeed: number;
  onSetPlaybackSpeed: (s: number) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [hoverUs, setHoverUs] = useState<number | null>(null);

  const cpus = Array.from({ length: Math.max(4, cpuCount) }, (_, i) => i);
  const baseW = 1360;
  const svgW = Math.round(baseW * zoom);
  const labelW = 110;
  const plotW = svgW - labelW - 32;
  const laneH = 88;
  const topPad = 52;
  const svgH = topPad + cpus.length * laneH + 30;

  const minT = Math.max(0, timeBounds.minUs - 10);
  const maxT = Math.max(minT + 150, timeBounds.maxUs + 95);
  const spanT = maxT - minT;

  const xOf = (us: number) => labelW + ((us - minT) / spanT) * plotW;

  const stateStyle = (state: string, prio: number) => {
    if (state === "BLOCKED") return { fill: "rgba(239, 68, 68, 0.25)", stroke: "#EF4444", text: "#FCA5A5" };
    if (state === "PREEMPT") return { fill: "rgba(245, 158, 11, 0.26)", stroke: "#F59E0B", text: "#FDE68A" };
    if (state === "ISR") return { fill: "rgba(168, 85, 247, 0.28)", stroke: "#C084FC", text: "#E9D5FF" };
    if (prio >= 55) return { fill: "rgba(56, 189, 248, 0.24)", stroke: "#38BDF8", text: "#BAE6FD" };
    return { fill: "rgba(16, 185, 129, 0.2)", stroke: "#10B981", text: "#A7F3D0" };
  };

  const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1].map((f) => Math.round(minT + f * spanT));
  const clampedPlayhead = Math.min(maxT, Math.max(minT, playheadUs));
  const playheadX = xOf(clampedPlayhead);

  return (
    <div className="glass-panel-cyan rounded-2xl p-5">
      {/* HEADER + REAL-TIME KERNEL REPLAY TRANSPORT */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-xs font-extrabold uppercase tracking-wider text-[#38BDF8]">
              MULTI-CORE QNX 8.0 KERNEL SWIMLANE
            </span>
            {inversions.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-red-500/45 bg-red-500/18 px-2.5 py-0.5 font-mono text-xs font-extrabold text-red-300">
                <AlertOctagon className="h-3.5 w-3.5" />
                {inversions.length} PRIORITY INVERSION ZONE
              </span>
            )}
          </div>
          <h2 className="mt-1 text-lg font-extrabold text-white">
            Microsecond Execution Replay &amp; Native IPC Timeline
          </h2>
        </div>

        {/* REPLAY TRANSPORT CONTROLS */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 font-mono text-xs font-extrabold transition ${
              isPlaying
                ? "border border-amber-400/50 bg-amber-400/15 text-amber-200"
                : "bg-[#38BDF8] text-[#05080D] hover:bg-[#7DD3FC]"
            }`}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isPlaying ? "Pause Replay" : "Live Replay"}</span>
          </button>

          <button
            type="button"
            onClick={() => onSetPlayheadUs(minT)}
            className="rounded-full border border-white/12 bg-white/[0.04] p-2 text-[#A5BAD1] transition hover:border-[#38BDF8] hover:text-white"
            title="Reset playhead to 0us"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center gap-1 rounded-full border border-white/12 bg-[#070B12] p-1">
            {[0.25, 0.5, 1].map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => onSetPlaybackSpeed(spd)}
                className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold transition ${
                  playbackSpeed === spd ? "bg-[#38BDF8]/25 text-[#38BDF8]" : "text-[#7D95B0] hover:text-white"
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          {inversions.length > 0 && (
            <button
              type="button"
              onClick={() => onSetPlayheadUs(Math.round((inversions[0].startUs + inversions[0].endUs) / 2))}
              className="flex items-center gap-1.5 rounded-full border border-red-500/45 bg-red-500/15 px-3 py-1.5 font-mono text-xs font-bold text-red-200 transition hover:bg-red-500 hover:text-white"
            >
              <Target className="h-3.5 w-3.5" />
              <span>Lock Fault Zone</span>
            </button>
          )}

          <div className="flex items-center gap-1 rounded-full border border-white/12 bg-[#111924] p-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
              className="rounded-full p-1 text-[#A5BAD1] hover:bg-white/10 hover:text-white"
              title="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-1.5 font-mono text-xs font-bold text-[#38BDF8]">{zoom}x</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
              className="rounded-full p-1 text-[#A5BAD1] hover:bg-white/10 hover:text-white"
              title="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* INTERACTIVE MICROSECOND PLAYHEAD SCRUBBER BAR */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#060A11] px-4 py-2.5">
        <div className="flex items-center gap-3 font-mono text-xs">
          <span className="font-bold text-[#7F98B4]">PLAYHEAD</span>
          <span className="min-w-[82px] rounded-md border border-[#38BDF8]/40 bg-[#38BDF8]/12 px-2 py-0.5 text-center font-extrabold text-[#38BDF8]">
            {Math.round(clampedPlayhead)}us
          </span>
        </div>

        <input
          type="range"
          min={minT}
          max={maxT}
          step={1}
          value={Math.round(clampedPlayhead)}
          onChange={(e) => onSetPlayheadUs(Number(e.target.value))}
          className="hud-slider min-w-[220px] flex-1"
        />

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#9AB0C9]">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#38BDF8]" /> High-Prio Safety
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#10B981]" /> Normal Thread
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#F59E0B]" /> Preempting Med
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#EF4444]" /> Blocked / Inversion
          </span>
        </div>
      </div>

      {/* MAIN MULTI-CPU SWIMLANE SVG */}
      <div className="osc-grid overflow-x-auto rounded-xl border border-white/[0.09] p-2">
        <svg
          width={svgW}
          height={svgH}
          className="block select-none"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = e.clientX - rect.left - labelW;
            if (relX >= 0 && relX <= plotW) {
              onSetPlayheadUs(Math.round(minT + (relX / plotW) * spanT));
            }
          }}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = e.clientX - rect.left - labelW;
            if (relX >= 0 && relX <= plotW) {
              setHoverUs(Math.round(minT + (relX / plotW) * spanT));
            } else {
              setHoverUs(null);
            }
          }}
          onMouseLeave={() => setHoverUs(null)}
        >
          {/* Vertical time axis grid lines */}
          {ticks.map((tk) => {
            const x = xOf(tk);
            return (
              <g key={tk}>
                <line x1={x} y1={topPad - 10} x2={x} y2={svgH - 18} stroke="rgba(148,163,184,0.14)" strokeDasharray="3 4" />
                <text x={x} y={24} textAnchor="middle" fill="#9BB4CF" fontSize="13.5" fontFamily="monospace" fontWeight="700">
                  {tk}us
                </text>
              </g>
            );
          })}

          {/* Priority Inversion crimson highlight zones */}
          {inversions.map((inv) => {
            const x1 = xOf(inv.startUs);
            const x2 = xOf(inv.endUs);
            const midX = (x1 + x2) / 2;
            return (
              <g key={inv.id}>
                <rect
                  x={x1}
                  y={topPad}
                  width={Math.max(12, x2 - x1)}
                  height={cpus.length * laneH}
                  fill="rgba(239, 68, 68, 0.1)"
                  stroke="rgba(239, 68, 68, 0.58)"
                  strokeDasharray="6 4"
                  strokeWidth="1.5"
                />
                <rect
                  x={midX - 112}
                  y={topPad - 20}
                  width={224}
                  height={20}
                  rx="6"
                  fill="#2A0E14"
                  stroke="rgba(239, 68, 68, 0.8)"
                  strokeWidth="1"
                />
                <text
                  x={midX}
                  y={topPad - 6}
                  textAnchor="middle"
                  fill="#FCA5A5"
                  fontSize="11"
                  fontFamily="monospace"
                  fontWeight="800"
                >
                  PRIORITY INVERSION ({inv.durationUs}us)
                </text>
              </g>
            );
          })}

          {/* CPU Lane Rows */}
          {cpus.map((cpu, idx) => {
            const y = topPad + idx * laneH;
            return (
              <g key={cpu}>
                <rect
                  x={0}
                  y={y}
                  width={svgW}
                  height={laneH}
                  fill={idx % 2 === 0 ? "rgba(255,255,255,0.018)" : "transparent"}
                />
                <line x1={0} y1={y + laneH} x2={svgW} y2={y + laneH} stroke="rgba(255,255,255,0.07)" />
                <rect x={8} y={y + 24} width={88} height={36} rx="8" fill="#101824" stroke="rgba(56,189,248,0.34)" />
                <text x={52} y={y + 46} textAnchor="middle" fill="#38BDF8" fontSize="13" fontFamily="monospace" fontWeight="800">
                  CPU 0{cpu}
                </text>
              </g>
            );
          })}

          <defs>
            {spans.map((sp) => {
              const x = xOf(sp.startUs);
              const w = Math.max(24, xOf(sp.endUs) - x);
              const isBlocked = sp.state === "BLOCKED";
              const y = topPad + (sp.cpu % cpus.length) * laneH + (isBlocked ? 54 : 12);
              const h = isBlocked ? 24 : 36;
              return (
                <clipPath key={`clip-${sp.id}`} id={`clip-${sp.id}`}>
                  <rect x={x + 2} y={y} width={Math.max(10, w - 4)} height={h} rx="6" />
                </clipPath>
              );
            })}
          </defs>

          {/* Thread Execution Spans (Active top rail, Blocked bottom rail -> zero overlap) */}
          {spans.map((sp) => {
            const x = xOf(sp.startUs);
            const w = Math.max(24, xOf(sp.endUs) - x);
            const isBlocked = sp.state === "BLOCKED";
            const y = topPad + (sp.cpu % cpus.length) * laneH + (isBlocked ? 54 : 12);
            const h = isBlocked ? 24 : 36;
            const st = stateStyle(sp.state, sp.prio);
            const isSel = selectedSpan?.id === sp.id;
            const isActiveAtPlayhead = clampedPlayhead >= sp.startUs && clampedPlayhead <= sp.endUs;

            return (
              <g
                key={sp.id}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSelectSpan(sp);
                  onSetPlayheadUs(Math.round((sp.startUs + sp.endUs) / 2));
                }}
                style={{ cursor: "pointer" }}
              >
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  rx="7"
                  fill={isActiveAtPlayhead ? st.fill.replace("0.2", "0.38").replace("0.24", "0.42").replace("0.25", "0.45").replace("0.26", "0.45") : st.fill}
                  stroke={isSel || isActiveAtPlayhead ? "#FFFFFF" : st.stroke}
                  strokeWidth={isSel ? "2.6" : isActiveAtPlayhead ? "2.1" : "1.5"}
                  strokeDasharray={isBlocked ? "4 3" : undefined}
                />
                <g clipPath={`url(#clip-${sp.id})`}>
                  {isBlocked ? (
                    w > 90 && (
                      <text x={x + 8} y={y + 16} fill="#FECACA" fontSize="12.5" fontFamily="monospace" fontWeight="800">
                        BLOCKED: {sp.proc} (p{sp.prio} | stalled {sp.durUs}us)
                      </text>
                    )
                  ) : (
                    <>
                      {w > 58 && (
                        <text x={x + 8} y={y + 16} fill="#FFFFFF" fontSize="12.5" fontFamily="monospace" fontWeight="800">
                          {sp.proc}
                        </text>
                      )}
                      {w > 58 && (
                        <text x={x + 8} y={y + 30} fill={st.text} fontSize="11.5" fontFamily="monospace">
                          p{sp.prio} | {sp.durUs}us
                        </text>
                      )}
                    </>
                  )}
                </g>
              </g>
            );
          })}

          {/* Native QNX MsgSend -> MsgReply IPC Arrows */}
          {ipcSamples.map((ipc, idx) => {
            const x1 = xOf(ipc.startUs);
            const x2 = xOf(ipc.endUs);
            const y1 = topPad + 30;
            const y2 = topPad + laneH + 30;
            return (
              <g key={`ipc-${idx}`}>
                <path
                  d={`M ${x1} ${y1} C ${x1 + 24} ${y1}, ${x2 - 24} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="2.3"
                  className="ipc-beam"
                />
                <circle cx={x1} cy={y1} r="4.2" fill="#38BDF8" />
                <circle cx={x2} cy={y2} r="4.2" fill="#10B981" />
              </g>
            );
          })}

          {/* LIVE ANIMATED PLAYHEAD LASER LINE */}
          <g pointerEvents="none">
            <line
              x1={playheadX}
              y1={topPad - 10}
              x2={playheadX}
              y2={svgH - 18}
              stroke="#38BDF8"
              strokeWidth="2"
            />
            <polygon
              points={`${playheadX - 6},${topPad - 12} ${playheadX + 6},${topPad - 12} ${playheadX},${topPad - 2}`}
              fill="#38BDF8"
            />
            <rect x={playheadX - 32} y={svgH - 22} width={64} height={20} rx="6" fill="#38BDF8" />
            <text x={playheadX} y={svgH - 8} textAnchor="middle" fill="#05080D" fontSize="11" fontFamily="monospace" fontWeight="800">
              {Math.round(clampedPlayhead)}us
            </text>
          </g>

          {/* Interactive Hover Microsecond Crosshair */}
          {hoverUs !== null && (
            <g pointerEvents="none">
              <line x1={xOf(hoverUs)} y1={topPad - 8} x2={xOf(hoverUs)} y2={svgH - 24} stroke="rgba(255,255,255,0.45)" strokeWidth="1" strokeDasharray="3 3" />
            </g>
          )}
        </svg>
      </div>

      {/* SPRING-ANIMATED THREAD TELEMETRY INSPECTOR DRAWER */}
      <AnimatePresence>
        {selectedSpan && (
          <motion.div
            initial={{ opacity: 0, height: 0, marginTop: 0 }}
            animate={{ opacity: 1, height: "auto", marginTop: 14 }}
            exit={{ opacity: 0, height: 0, marginTop: 0 }}
            className="overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#38BDF8]/35 bg-[#0A1320] px-4 py-3">
              <div className="flex flex-wrap items-center gap-4 font-mono text-xs">
                <span className="rounded-md bg-[#38BDF8]/20 px-2.5 py-1 font-extrabold text-[#38BDF8]">
                  SELECTED SPAN
                </span>
                <span className="text-sm font-extrabold text-white">{selectedSpan.proc}</span>
                <span className="text-[#9BB4CF]">CPU 0{selectedSpan.cpu}</span>
                <span className="text-amber-300">Priority {selectedSpan.prio}</span>
                <span className="text-emerald-300">APS: {selectedSpan.partition}</span>
                <span className="text-[#9BB4CF]">
                  Window: {selectedSpan.startUs}us to {selectedSpan.endUs}us ({selectedSpan.durUs}us)
                </span>
                {selectedSpan.detail && (
                  <span className="text-red-300">{selectedSpan.detail}</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => onSelectSpan(null)}
                className="rounded-full p-1 text-[#8EA6C2] hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
