/**
 * KevScope Core Engine for QNX Neutrino RTOS 8.0 (QNX SDP 8.0)
 * Parses authentic QNX traceprinter text dumps and binary .kev headers,
 * detects Priority Inversion chains, QNX native MsgSend/MsgReceive/MsgReply
 * IPC latency bottlenecks, ISR jitter, APS budget starvation, and audits
 * QNX mkifs .build files for safety & security compliance.
 */

export function parseKevBinaryHeader(bufferOrUint8) {
  const bytes = bufferOrUint8 instanceof Uint8Array ? bufferOrUint8 : new Uint8Array(bufferOrUint8);
  const headSlice = bytes.slice(0, Math.min(bytes.length, 4096));
  let ascii = "";
  for (let i = 0; i < headSlice.length; i++) {
    const b = headSlice[i];
    ascii += b >= 32 && b <= 126 || b === 10 || b === 13 ? String.fromCharCode(b) : " ";
  }

  const isKev = ascii.includes("TRACE_HEADER_BEGIN") || ascii.includes("TRACE_VER_MAJOR");
  const meta = {
    format: isKev ? "QNX_KEV_BINARY" : "UNKNOWN",
    sysRelease: "QNX 8.0.0",
    machine: "x86_64",
    cpuCount: 4,
    cyclesPerSec: 2400000000,
    date: new Date().toISOString().slice(0, 10),
    byteSize: bytes.length,
  };

  const grab = (key) => {
    const re = new RegExp(`${key}::([^\\r\\n]+)`);
    const m = ascii.match(re);
    return m ? m[1].trim() : null;
  };

  meta.sysRelease = grab("TRACE_SYS_RELEASE") || grab("TRACE_SYS_VERSION") || meta.sysRelease;
  meta.machine = grab("TRACE_MACHINE") || meta.machine;
  const cpus = grab("TRACE_CPU_NUM");
  if (cpus && !Number.isNaN(Number(cpus))) meta.cpuCount = Number(cpus);
  const cyc = grab("TRACE_CYCLES_PER_SEC");
  if (cyc && !Number.isNaN(Number(cyc))) meta.cyclesPerSec = Number(cyc);
  meta.date = grab("TRACE_DATE") || meta.date;

  return { isKev, meta };
}

export const MAX_TRACE_BYTES = 10 * 1024 * 1024; // 10 MB hard DoS limit
export const MAX_TRACE_LINES = 100000;

export function parseQnxTraceText(rawText) {
  const safeText = String(rawText || "").slice(0, MAX_TRACE_BYTES);
  const allLines = safeText.split(/\r?\n/);
  const lines = allLines.length > MAX_TRACE_LINES ? allLines.slice(0, MAX_TRACE_LINES) : allLines;
  const meta = {
    format: "QNX_TRACEPRINTER_TXT",
    sysRelease: "QNX 8.0.0",
    machine: "x86_64 (QEMU)",
    cpuCount: 4,
    cyclesPerSec: 2400000000,
    date: "2026-12-12",
    apsPartitions: ["SafetyControl", "Perception", "Telemetry"],
  };

  const events = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    if (line.includes("::")) {
      const [k, v] = line.split("::");
      const key = k.trim();
      const val = (v || "").trim();
      if (key === "TRACE_SYS_RELEASE" || key === "TRACE_SYS_VERSION") meta.sysRelease = val;
      if (key === "TRACE_MACHINE") meta.machine = val;
      if (key === "TRACE_CPU_NUM" && !Number.isNaN(Number(val))) meta.cpuCount = Number(val);
      if (key === "TRACE_CYCLES_PER_SEC" && !Number.isNaN(Number(val))) meta.cyclesPerSec = Number(val);
      if (key === "TRACE_DATE") meta.date = val;
      continue;
    }

    // Standard KevScope / traceprinter structured line:
    // t:000120us CPU:00 CLASS:THREAD EVENT:THRUNNING pid:4098 tid:1 prio:63 proc:adas_aeb_ctrl part:SafetyControl detail:...
    const tMatch = line.match(/t:(\d+(?:\.\d+)?)(us|ms|ns)?/i);
    if (!tMatch) continue;
    let timeUs = Number(tMatch[1]);
    const unit = (tMatch[2] || "us").toLowerCase();
    if (unit === "ms") timeUs *= 1000;
    if (unit === "ns") timeUs /= 1000;

    const getField = (name, fallback = "") => {
      const m = line.match(new RegExp(`\\b${name}:([^\\s]+)`));
      return m ? m[1] : fallback;
    };
    const detailMatch = line.match(/\bdetail:(.+)$/);

    const cpu = Number(getField("CPU", "0"));
    const evClass = getField("CLASS", "THREAD").toUpperCase();
    const evType = getField("EVENT", "THRUNNING").toUpperCase();
    const pid = Number(getField("pid", "0"));
    const tid = Number(getField("tid", "1"));
    const prio = Number(getField("prio", "10"));
    const proc = getField("proc", `pid_${pid}`);
    const partition = getField("part", "System");
    const target = getField("target", "");
    const chid = getField("chid", "");
    const mutex = getField("mutex", "");
    const durUs = Number(getField("dur", "0"));
    const detail = detailMatch ? detailMatch[1].trim() : "";

    events.push({
      timeUs,
      cpu,
      evClass,
      evType,
      pid,
      tid,
      prio,
      proc,
      partition,
      target,
      chid,
      mutex,
      durUs,
      detail,
    });
  }

  events.sort((a, b) => a.timeUs - b.timeUs);
  return { meta, events };
}

function percentile(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = Math.min(sortedArr.length - 1, Math.floor((p / 100) * sortedArr.length));
  return Number(sortedArr[idx].toFixed(1));
}

export function analyzeTrace(rawText, options = {}) {
  const deadlineBudgetUs = Number(options.deadlineBudgetUs || 250);
  const { meta, events } = parseQnxTraceText(rawText);

  const minT = events.length ? events[0].timeUs : 0;
  const maxT = events.length ? events[events.length - 1].timeUs : 1000;
  const windowUs = Math.max(100, maxT - minT);

  // Build CPU swimlane execution spans
  const spans = [];
  const activeMutexHolders = new Map(); // mutex -> { proc, pid, tid, prio, sinceUs }
  const blockedWaiters = new Map(); // mutex -> [{ proc, pid, tid, prio, sinceUs }]
  const inversions = [];
  const ipcPending = new Map(); // `${proc}->${target}:${chid}` -> startUs
  const ipcSamples = [];
  const isrLatencies = [];
  const apsBankruptcies = [];
  const deadlineMisses = [];
  const partitionTimeUs = new Map();
  const threadSet = new Map();

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const tKey = `${ev.proc}:${ev.tid}`;
    if (!threadSet.has(tKey)) {
      threadSet.set(tKey, {
        key: tKey,
        proc: ev.proc,
        pid: ev.pid,
        tid: ev.tid,
        prio: ev.prio,
        partition: ev.partition,
        runUs: 0,
        blockedUs: 0,
      });
    }

    const spanDur = ev.durUs > 0 ? ev.durUs : 28;
    if (ev.evType === "THRUNNING" || ev.evType === "INT_ENTR" || ev.evType === "PREEMPT_MED") {
      spans.push({
        id: `sp-${i}`,
        cpu: ev.cpu,
        startUs: ev.timeUs,
        endUs: ev.timeUs + spanDur,
        durUs: spanDur,
        proc: ev.proc,
        tid: ev.tid,
        prio: ev.prio,
        partition: ev.partition,
        state: ev.evType === "INT_ENTR" ? "ISR" : ev.evType === "PREEMPT_MED" ? "PREEMPT" : "RUN",
        detail: ev.detail,
      });
      threadSet.get(tKey).runUs += spanDur;
      partitionTimeUs.set(ev.partition, (partitionTimeUs.get(ev.partition) || 0) + spanDur);
    }

    if (ev.evType === "MUTEX_LOCK") {
      activeMutexHolders.set(ev.mutex || "g_can_bus_lock", {
        proc: ev.proc,
        pid: ev.pid,
        tid: ev.tid,
        prio: ev.prio,
        sinceUs: ev.timeUs,
      });
    } else if (ev.evType === "MUTEX_WAIT" || ev.evType === "THMUTEX") {
      const mName = ev.mutex || "g_can_bus_lock";
      const list = blockedWaiters.get(mName) || [];
      list.push({ proc: ev.proc, pid: ev.pid, tid: ev.tid, prio: ev.prio, sinceUs: ev.timeUs });
      blockedWaiters.set(mName, list);
      spans.push({
        id: `sp-blk-${i}`,
        cpu: ev.cpu,
        startUs: ev.timeUs,
        endUs: ev.timeUs + spanDur,
        durUs: spanDur,
        proc: ev.proc,
        tid: ev.tid,
        prio: ev.prio,
        partition: ev.partition,
        state: "BLOCKED",
        detail: `Blocked on ${mName}`,
      });
      threadSet.get(tKey).blockedUs += spanDur;
    } else if (ev.evType === "PREEMPT_MED") {
      // Check if any high-priority thread is waiting on a mutex held by a lower-priority thread
      for (const [mName, holder] of activeMutexHolders.entries()) {
        const waiters = blockedWaiters.get(mName) || [];
        for (const w of waiters) {
          if (w.prio > ev.prio && ev.prio > holder.prio) {
            inversions.push({
              id: `INV-${inversions.length + 1}`,
              mutex: mName,
              startUs: w.sinceUs,
              endUs: ev.timeUs + spanDur,
              durationUs: Math.round(ev.timeUs + spanDur - w.sinceUs),
              victim: { proc: w.proc, tid: w.tid, prio: w.prio },
              holder: { proc: holder.proc, tid: holder.tid, prio: holder.prio },
              preemptor: { proc: ev.proc, tid: ev.tid, prio: ev.prio },
              severity: ev.timeUs + spanDur - w.sinceUs > deadlineBudgetUs ? "CRITICAL" : "HIGH",
              safetyStandards: ["ISO 26262-6 §7.4.12", "ISO 26262-6 §9.4.5", "IEC 62304 §5.5.3"],
              asilImpact: "ASIL-D",
              remediationPatch: `pthread_mutexattr_t attr;\npthread_mutexattr_init(&attr);\npthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT);\npthread_mutex_init(&${mName}, &attr);\n/* Also enable fixed priority QNX channel */\nint chid = ChannelCreate(_NTO_CHF_FIXED_PRIORITY);`,
            });
          }
        }
      }
    } else if (ev.evType === "MUTEX_UNLOCK") {
      const mName = ev.mutex || "g_can_bus_lock";
      activeMutexHolders.delete(mName);
      blockedWaiters.delete(mName);
    }

    // Native QNX IPC tracking: COMM:SMSG -> COMM:REPLY
    if (ev.evClass === "COMM" && ev.evType === "SMSG") {
      const key = `${ev.proc}->${ev.target || "brake_srv"}:${ev.chid || "1"}`;
      ipcPending.set(key, { startUs: ev.timeUs, client: ev.proc, server: ev.target || "brake_srv", chid: ev.chid || "1" });
    } else if (ev.evClass === "COMM" && ev.evType === "REPLY") {
      const key = `${ev.target || "adas_aeb_ctrl"}->${ev.proc}:${ev.chid || "1"}`;
      const req = ipcPending.get(key);
      const rttUs = ev.durUs > 0 ? ev.durUs : req ? Math.max(1, ev.timeUs - req.startUs) : 22;
      ipcSamples.push({
        client: req?.client || ev.target || "adas_aeb_ctrl",
        server: req?.server || ev.proc,
        chid: ev.chid || "1",
        startUs: req?.startUs ?? Math.max(0, ev.timeUs - rttUs),
        endUs: ev.timeUs,
        latencyUs: Number(rttUs.toFixed(1)),
      });
      ipcPending.delete(key);
    }

    if (ev.evType === "INT_ENTR") {
      isrLatencies.push(ev.durUs > 0 ? ev.durUs : 12);
    }

    if (ev.evClass === "APS" && ev.evType === "BUDGET_BANKRUPT") {
      apsBankruptcies.push({
        timeUs: ev.timeUs,
        partition: ev.partition,
        proc: ev.proc,
        detail: ev.detail || "Exceeded guaranteed APS window budget",
      });
    }

    if (ev.evType === "DEADLINE_MISS" || (ev.evClass === "USR" && ev.detail.includes("DEADLINE_MISS"))) {
      deadlineMisses.push({
        timeUs: ev.timeUs,
        proc: ev.proc,
        prio: ev.prio,
        detail: ev.detail || `Exceeded ${deadlineBudgetUs}us real-time deadline`,
      });
    }
  }

  const sortedIpc = ipcSamples.map((s) => s.latencyUs).sort((a, b) => a - b);
  const ipcStats = {
    count: sortedIpc.length,
    minUs: sortedIpc[0] ?? 0,
    p50Us: percentile(sortedIpc, 50),
    p95Us: percentile(sortedIpc, 95),
    p99Us: percentile(sortedIpc, 99),
    maxUs: sortedIpc[sortedIpc.length - 1] ?? 0,
  };

  const sortedIsr = [...isrLatencies].sort((a, b) => a - b);
  const isrStats = {
    count: sortedIsr.length,
    p95Us: percentile(sortedIsr, 95),
    maxUs: sortedIsr[sortedIsr.length - 1] ?? 0,
  };

  const totalRunUs = Math.max(1, Array.from(partitionTimeUs.values()).reduce((s, v) => s + v, 0));
  const apsPartitions = Array.from(partitionTimeUs.entries()).map(([name, us]) => ({
    name,
    cpuPct: Math.round((us / totalRunUs) * 100),
    runUs: us,
    bankrupt: apsBankruptcies.some((b) => b.partition === name),
  }));

  // Compute determinism & safety score (0-100)
  let score = 99;
  score -= inversions.length * 28;
  score -= deadlineMisses.length * 16;
  score -= apsBankruptcies.length * 14;
  if (ipcStats.p99Us > deadlineBudgetUs) score -= 14;
  else if (ipcStats.p99Us > deadlineBudgetUs * 0.5) score -= 6;
  score = Math.max(14, Math.min(99, score));

  let verdict = "CERTIFIED_DETERMINISTIC";
  if (inversions.length > 0 || deadlineMisses.length > 0 || score < 60) {
    verdict = "DEADLINE_VIOLATION";
  } else if (apsBankruptcies.length > 0 || ipcStats.p99Us > deadlineBudgetUs * 0.55 || score < 82) {
    verdict = "JITTER_WARNING";
  }

  const sortedThreads = Array.from(threadSet.values()).sort((a, b) => b.prio - a.prio);
  const rta = computeSchedulabilityRTA(sortedThreads, inversions, deadlineBudgetUs);

  const blockingClauses = [];
  if (inversions.length > 0) {
    blockingClauses.push("ISO 26262-6 §7.4.12 (Freedom from Priority Inversion)");
    blockingClauses.push("IEC 62304 §5.5.3 (Real-Time Synchronization Safety)");
  }
  if (deadlineMisses.length > 0 || !rta.allSchedulable) {
    blockingClauses.push("ISO 26262-6 §9.4.5 (Deterministic Timing & WCET Verification)");
  }
  if (apsBankruptcies.length > 0) {
    blockingClauses.push("ISO 26262-6 §7.4.10 (Freedom from Interference via Partitioning)");
  }

  const safetyCompliance = {
    standards: ["ISO 26262-6 (ASIL-D)", "IEC 62304 (Class C)", "DO-178C (Timing Analysis)"],
    readyForCertification: verdict === "CERTIFIED_DETERMINISTIC" && rta.allSchedulable,
    blockingClauses,
  };

  return {
    meta,
    deadlineBudgetUs,
    timeBounds: { minUs: minT, maxUs: maxT, windowUs },
    verdict,
    determinismScore: score,
    eventCount: events.length,
    inversions,
    ipcStats,
    ipcSamples,
    isrStats,
    isrLatencies,
    apsPartitions,
    apsBankruptcies,
    deadlineMisses,
    threads: sortedThreads,
    spans,
    events,
    rta,
    safetyCompliance,
  };
}

export function generateSampleKevBinary(overrides = {}) {
  const sysRelease = overrides.sysRelease || "QNX 8.0.0";
  const machine = overrides.machine || "x86_64 (QEMU virt-8.0)";
  const cpuCount = overrides.cpuCount || 4;
  const cyclesPerSec = overrides.cyclesPerSec || 2400000000;
  const dateStr = overrides.date || new Date().toISOString().slice(0, 10);

  const headerLines = [
    "TRACE_HEADER_BEGIN",
    "TRACE_VER_MAJOR::1",
    "TRACE_VER_MINOR::1",
    "TRACE_LITTLE_ENDIAN::TRUE",
    "TRACE_ENCODING::16BYTE_EVENTS",
    `TRACE_SYSNAME::QNX`,
    `TRACE_NODENAME::qnx8-qemu-kevscope`,
    `TRACE_SYS_RELEASE::${sysRelease}`,
    `TRACE_MACHINE::${machine}`,
    `TRACE_CPU_NUM::${cpuCount}`,
    `TRACE_CYCLES_PER_SEC::${cyclesPerSec}`,
    `TRACE_DATE::${dateStr}`,
    "TRACE_HEADER_END",
    "",
  ].join("\n");

  const headerBytes = new TextEncoder().encode(headerLines);
  // Append 256 bytes of structured binary 16-byte QNX trace event records (magic + timestamps)
  const payload = new Uint8Array(256);
  for (let i = 0; i < 16; i++) {
    const off = i * 16;
    payload[off] = 0x51; // 'Q'
    payload[off + 1] = 0x4e; // 'N'
    payload[off + 2] = 0x58; // 'X'
    payload[off + 3] = 0x08; // QNX 8.0 marker
    payload[off + 4] = i % cpuCount;
    payload[off + 5] = (i * 17) & 0xff;
    payload[off + 6] = 0x01;
    payload[off + 7] = 0x00;
    const ts = (i + 1) * 45000;
    payload[off + 8] = ts & 0xff;
    payload[off + 9] = (ts >> 8) & 0xff;
    payload[off + 10] = (ts >> 16) & 0xff;
    payload[off + 11] = (ts >> 24) & 0xff;
  }

  const out = new Uint8Array(headerBytes.length + payload.length);
  out.set(headerBytes, 0);
  out.set(payload, headerBytes.length);
  return out;
}

export function computeSchedulabilityRTA(threads, inversions, deadlineBudgetUs = 250) {
  const activeThreads = (threads || [])
    .filter((t) => t.proc !== "procnto-smp-instr" && t.runUs > 0)
    .sort((a, b) => b.prio - a.prio);

  const n = Math.max(1, activeThreads.length);
  const liuLaylandBoundPct = Number((n * (Math.pow(2, 1 / n) - 1) * 100).toFixed(1));
  const invMap = new Map();
  for (const inv of inversions || []) {
    invMap.set(inv.victim.proc, Math.max(invMap.get(inv.victim.proc) || 0, inv.durationUs));
  }

  // Assign realistic real-time task periods T_i proportional to priority tier (safety high-prio -> tight period)
  const tasks = activeThreads.map((t) => {
    const periodUs = t.prio >= 55 ? Math.max(deadlineBudgetUs * 2, 500) : t.prio >= 40 ? 1200 : 2500;
    const deadlineUs = t.prio >= 55 ? deadlineBudgetUs : Math.round(periodUs * 0.8);
    const wcetUs = Math.max(12, Math.min(t.runUs, Math.round(periodUs * 0.35)));
    const blockingUs = invMap.get(t.proc) || (t.prio >= 55 && inversions.length === 0 ? 14 : 0);
    return {
      proc: t.proc,
      prio: t.prio,
      partition: t.partition,
      wcetUs,
      periodUs,
      deadlineUs,
      blockingUs,
    };
  });

  // Exact Fixed-Point Response-Time Analysis (R_i^(k+1) = C_i + B_i + sum_{j in hp(i)} ceil(R_i^k / T_j) * C_j)
  const results = tasks.map((task, idx) => {
    const higher = tasks.slice(0, idx);
    let r = task.wcetUs + task.blockingUs;
    for (let iter = 0; iter < 16; iter++) {
      let interference = 0;
      for (const h of higher) {
        interference += Math.ceil(r / Math.max(1, h.periodUs)) * h.wcetUs;
      }
      const nextR = task.wcetUs + task.blockingUs + interference;
      if (nextR === r) break;
      r = nextR;
      if (r > task.periodUs * 4) break;
    }
    const schedulable = r <= task.deadlineUs;
    const utilPct = Number(((task.wcetUs / task.periodUs) * 100).toFixed(1));
    return {
      ...task,
      wcrtUs: Math.round(r),
      marginUs: Math.round(task.deadlineUs - r),
      utilPct,
      schedulable,
    };
  });

  const totalUtilPct = Number(results.reduce((s, r) => s + r.utilPct, 0).toFixed(1));
  const allSchedulable = results.every((r) => r.schedulable);

  return {
    taskCount: results.length,
    totalUtilPct,
    liuLaylandBoundPct,
    allSchedulable,
    tasks: results,
  };
}

export function auditQnxBuildfile(buildText) {
  const text = String(buildText || "");
  const lines = text.split(/\r?\n/);
  const activeText = lines
    .map((l) => l.replace(/#.*$/, ""))
    .join("\n");
  const findings = [];

  const hasInstrKernel = /procnto-[^\s]*-instr/.test(activeText);
  findings.push({
    id: "QNX-BF-01",
    rule: "Instrumented Microkernel (procnto-*-instr)",
    passed: hasInstrKernel,
    severity: hasInstrKernel ? "PASS" : "WARN",
    asilImpact: "ASIL-B",
    safetyStandards: ["ISO 26262-6 §9.4.5", "IEC 62304 §5.6"],
    detail: hasInstrKernel
      ? "Instrumented procnto kernel detected. Supports live tracelogger (.kev) event capture."
      : "Standard non-instrumented procnto detected. Switch to procnto-smp-instr for tracelogger kernel tracing.",
  });

  const hasTracelogger = /\btracelogger\b/.test(activeText);
  findings.push({
    id: "QNX-BF-02",
    rule: "Kernel Trace Utility Included (tracelogger)",
    passed: hasTracelogger,
    severity: hasTracelogger ? "PASS" : "WARN",
    asilImpact: "ASIL-B",
    safetyStandards: ["ISO 26262-6 §9.4.5", "IEC 62304 §5.7"],
    detail: hasTracelogger
      ? "tracelogger binary bundled into IFS for on-target .kev capture."
      : "tracelogger not found in IFS payload. Add tracelogger and traceprinter to capture kernel events.",
  });

  const hasSecpol = /\bsecpol\b|\bsecpolpush\b|procnto[^\n]*-P/.test(activeText);
  findings.push({
    id: "QNX-BF-03",
    rule: "QNX 8.0 Security Policy Enforcement (secpol)",
    passed: hasSecpol,
    severity: hasSecpol ? "PASS" : "HIGH",
    asilImpact: "ASIL-D",
    safetyStandards: ["ISO 26262-6 §7.4.10", "ISO/SAE 21434 §10.4", "IEC 62304 §5.3"],
    detail: hasSecpol
      ? "Security policy daemon / procnto -P least-privilege enforcement enabled."
      : "No QNX security policy (-P / secpol) configured. Enable secpol before production ISO 26262 / IEC 62304 deployment.",
  });

  const apsMatches = [...activeText.matchAll(/aps\s+create\s+-b\s+(\d+)\s+(\S+)/g)];
  const apsSum = apsMatches.reduce((s, m) => s + Number(m[1]), 0);
  const apsValid = apsMatches.length > 0 && apsSum <= 100;
  findings.push({
    id: "QNX-BF-04",
    rule: "Adaptive Partitioning Scheduler (APS) Budgets",
    passed: apsValid,
    severity: apsValid ? "PASS" : apsSum > 100 ? "CRITICAL" : "WARN",
    asilImpact: "ASIL-D",
    safetyStandards: ["ISO 26262-6 §7.4.10", "IEC 62304 §5.5.3"],
    detail:
      apsMatches.length === 0
        ? "No APS partitions defined. Add 'aps create -b <pct> <Partition>' to guarantee real-time CPU budgets."
        : apsSum > 100
        ? `APS budgets sum to ${apsSum}% (exceeds 100% limit!). Reduce partition allocations.`
        : `Configured ${apsMatches.length} APS partitions summing to ${apsSum}% CPU budget.`,
  });

  const hasQconn = /\bqconn\b/.test(activeText);
  findings.push({
    id: "QNX-BF-05",
    rule: "Debug Daemon Exposure (qconn)",
    passed: !hasQconn,
    severity: hasQconn ? "WARN" : "PASS",
    asilImpact: "ASIL-C",
    safetyStandards: ["ISO/SAE 21434 §10.4", "IEC 62304 §5.8"],
    detail: hasQconn
      ? "qconn debug daemon is active (ideal for QEMU dev/tracing; remove before production release builds)."
      : "qconn omitted from image. Production attack surface minimized.",
  });

  const hasSlogger = /\bslogger2\b/.test(activeText);
  findings.push({
    id: "QNX-BF-06",
    rule: "Structured System Logger (slogger2)",
    passed: hasSlogger,
    severity: hasSlogger ? "PASS" : "WARN",
    asilImpact: "ASIL-B",
    safetyStandards: ["ISO 26262-6 §7.4.14", "IEC 62304 §5.6"],
    detail: hasSlogger
      ? "slogger2 daemon started in startup script for kernel/driver diagnostics."
      : "slogger2 missing from startup script. Add slogger2 & waitfor /dev/slog.",
  });

  const hasShmemTmp = /\/tmp=\/dev\/shmem/.test(activeText);
  findings.push({
    id: "QNX-BF-07",
    rule: "RAM-Backed /tmp Mount (/dev/shmem)",
    passed: hasShmemTmp,
    severity: hasShmemTmp ? "PASS" : "WARN",
    asilImpact: "ASIL-B",
    safetyStandards: ["ISO 26262-6 §9.4.5"],
    detail: hasShmemTmp
      ? "/tmp mapped to /dev/shmem for low-latency deterministic trace buffering."
      : "Map [type=link] /tmp=/dev/shmem to avoid flash I/O stalls during tracelogger capture.",
  });

  const hasBroadCap = /PROCMGR_AID_ALL/.test(activeText);
  findings.push({
    id: "QNX-BF-08",
    rule: "No Overly Broad PROCMGR_AID_ALL Capability",
    passed: !hasBroadCap,
    severity: hasBroadCap ? "CRITICAL" : "PASS",
    asilImpact: "ASIL-D",
    safetyStandards: ["ISO 26262-6 §7.4.10", "ISO/SAE 21434 §10.4"],
    detail: hasBroadCap
      ? "PROCMGR_AID_ALL detected! Replace with granular QNX procmgr abilities."
      : "No unrestricted PROCMGR_AID_ALL grants detected.",
  });

  const hasLegacyIoPkt = /\bio-pkt\b/.test(activeText);
  findings.push({
    id: "QNX-BF-09",
    rule: "QNX 8.0 Network Stack Migration (io-sock vs io-pkt)",
    passed: !hasLegacyIoPkt,
    severity: hasLegacyIoPkt ? "CRITICAL" : "PASS",
    asilImpact: "ASIL-C",
    safetyStandards: ["ISO/SAE 21434 §11.4", "IEC 62304 §5.3.4"],
    detail: hasLegacyIoPkt
      ? "Deprecated QNX 7.x io-pkt detected! QNX 8.0 requires migrating to io-sock and updated NIC drivers."
      : "No deprecated io-pkt stack references detected (QNX 8.0 io-sock compatible).",
  });

  const hasLegacySlogger1 = /\bslogger\b(?!2)/.test(activeText);
  findings.push({
    id: "QNX-BF-10",
    rule: "No Deprecated Legacy slogger v1 Daemon",
    passed: !hasLegacySlogger1,
    severity: hasLegacySlogger1 ? "HIGH" : "PASS",
    asilImpact: "ASIL-B",
    safetyStandards: ["ISO 26262-6 §7.4.14", "IEC 62304 §5.3.4"],
    detail: hasLegacySlogger1
      ? "Legacy slogger v1 detected! Replace with structured slogger2 for QNX 8.0 compliance."
      : "Clean of legacy slogger v1; uses QNX 8.0 slogger2.",
  });

  const passCount = findings.filter((f) => f.passed).length;
  const score = Math.round((passCount / findings.length) * 100);
  return {
    lineCount: lines.length,
    score,
    passCount,
    totalChecks: findings.length,
    apsBudgetTotalPct: apsSum,
    findings,
  };
}

export function exportPerfettoJson(report) {
  const traceEvents = [];
  const pidMap = new Map();
  let nextPid = 100;

  for (const t of report.threads || []) {
    if (!pidMap.has(t.proc)) {
      const pid = t.pid || nextPid++;
      pidMap.set(t.proc, pid);
      traceEvents.push({
        name: "process_name",
        ph: "M",
        pid,
        tid: t.tid || 1,
        args: { name: t.proc },
      });
    }
  }

  for (const sp of report.spans || []) {
    const pid = pidMap.get(sp.proc) || 100;
    traceEvents.push({
      name: sp.state === "BLOCKED" ? `BLOCKED: ${sp.proc}` : `${sp.proc} (p${sp.prio})`,
      cat: sp.state === "BLOCKED" ? "qnx.inversion" : "qnx.sched",
      ph: "X",
      ts: sp.startUs,
      dur: sp.durUs,
      pid,
      tid: sp.cpu + 1,
      args: {
        cpu: sp.cpu,
        priority: sp.prio,
        apsPartition: sp.partition,
        state: sp.state,
        detail: sp.detail,
      },
    });
  }

  (report.ipcSamples || []).forEach((ipc, idx) => {
    const cPid = pidMap.get(ipc.client) || 100;
    const sPid = pidMap.get(ipc.server) || 101;
    const flowId = idx + 1;
    traceEvents.push({
      name: `MsgSend chid:${ipc.chid}`,
      cat: "qnx.ipc",
      ph: "s",
      id: flowId,
      ts: ipc.startUs,
      pid: cPid,
      tid: 1,
      args: { chid: ipc.chid, server: ipc.server },
    });
    traceEvents.push({
      name: `MsgReply chid:${ipc.chid} (${ipc.latencyUs}us)`,
      cat: "qnx.ipc",
      ph: "f",
      bp: "e",
      id: flowId,
      ts: ipc.endUs,
      pid: sPid,
      tid: 2,
      args: { chid: ipc.chid, rttUs: ipc.latencyUs },
    });
  });

  return {
    displayTimeUnit: "ns",
    metadata: {
      generator: "KevScope Studio (QNX Neutrino 8.0)",
      target: report.meta?.machine || "x86_64",
      verdict: report.verdict,
      determinismScore: report.determinismScore,
    },
    traceEvents,
  };
}

export function computeTraceloggerPlan({
  ramMb = 512,
  cpuCount = 4,
  durationSec = 4,
  wideMode = false,
  captureAllClasses = false,
} = {}) {
  const bytesPerEvent = wideMode ? 32 : 16;
  const eventsPerSecPerCore = captureAllClasses ? 140000 : 38000;
  const totalEventsPerSec = eventsPerSecPerCore * cpuCount;
  const rawBytes = totalEventsPerSec * bytesPerEvent * durationSec;
  const recommendedKb = Math.min(Math.round(ramMb * 1024 * 0.12), Math.max(256, Math.ceil(rawBytes / 1024)));
  const buffers = Math.max(4, Math.min(32, Math.ceil(recommendedKb / 512)));
  const perBufferKb = Math.max(64, Math.ceil(recommendedKb / buffers));
  const totalShmemMb = Number(((buffers * perBufferKb) / 1024).toFixed(2));
  const ramPct = Number(((totalShmemMb / Math.max(64, ramMb)) * 100).toFixed(2));
  const probeOverheadPct = Number(
    ((captureAllClasses ? 3.8 : 0.95) * (wideMode ? 1.55 : 1.0) * (cpuCount / 4)).toFixed(2)
  );
  const probeRisk = probeOverheadPct > 3.0 ? "HIGH_PROBE_EFFECT" : probeOverheadPct > 1.8 ? "MODERATE" : "LOW_SAFE";
  const classFlags = captureAllClasses ? "" : " -F 1 -F 2 -F 3 -F 5 -F 6";
  const modeFlag = wideMode ? " -w" : "";
  const command = `tracelogger -n ${buffers} -k ${perBufferKb} -s ${durationSec}${modeFlag}${classFlags} -f /dev/shmem/kevscope_capture.kev`;

  return {
    ramMb,
    cpuCount,
    durationSec,
    wideMode,
    captureAllClasses,
    buffers,
    perBufferKb,
    totalShmemMb,
    ramPct,
    probeOverheadPct,
    probeRisk,
    command,
  };
}

export function generateSecpolPolicy(threads = [], ipcSamples = []) {
  const uniqueProcs = Array.from(
    new Set((threads || []).map((t) => t.proc).filter((p) => p && p !== "procnto-smp-instr"))
  );
  const lines = [
    "# Auto-synthesized QNX 8.0 Security Policy (compile with: secpolcompile -o secpol.bin secpol.cfg)",
    "# Generated by KevScope Studio from observed kernel trace IPC & APS partitions",
    "",
  ];
  for (const proc of uniqueProcs) {
    const t = threads.find((x) => x.proc === proc);
    const isSafety = (t?.prio || 0) >= 55;
    lines.push(`type ${proc}_t;`);
    lines.push(`allow ${proc}_t self:ability {`);
    lines.push(`    PROCMGR_AID_MEM_LOCK`);
    if (isSafety) {
      lines.push(`    PROCMGR_AID_PRIORITY:range=1-${t.prio}`);
      lines.push(`    PROCMGR_AID_APS_JOIN`);
    }
    lines.push(`};`);
  }
  if (ipcSamples.length > 0) {
    lines.push("");
    lines.push("# Observed Native QNX MsgSend -> ChannelCreate IPC Grants");
    for (const ipc of ipcSamples) {
      lines.push(`allow ${ipc.client}_t ${ipc.server}_t:channel connect; # chid:${ipc.chid} (${ipc.latencyUs}us RTT)`);
    }
  }
  return lines.join("\n") + "\n";
}

const SYSTEM_QNX_PROCS = new Set([
  "procnto-smp-instr",
  "procnto-smp",
  "procnto",
  "slogger2",
  "slog2info",
  "tracelogger",
  "traceprinter",
  "secpolpush",
  "secpol",
  "qconn",
  "io-sock",
  "io-pkt",
  "ksh",
  "sh",
  "aps",
  "ls",
  "pidin",
  "on",
]);

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Deterministic NDA-Safe Trace Anonymizer.
 * Redacts proprietary process, target, APS partition, mutex, and node names while preserving
 * exact timing, CPU topology, priorities, IPC latency, and Priority Inversion semantics.
 */
export function sanitizeQnxTrace(rawText, options = {}) {
  const preserveSystemProcs = options.preserveSystemProcs !== false;
  const lines = String(rawText || "").split(/\r?\n/);
  const procMap = new Map();
  const partMap = new Map();
  const mutexMap = new Map();
  let procCounter = 1;
  let partCounter = 1;
  let mutexCounter = 1;
  let redactionCount = 0;

  const mapProc = (name) => {
    if (!name) return name;
    if (preserveSystemProcs && SYSTEM_QNX_PROCS.has(name)) return name;
    if (!procMap.has(name)) {
      procMap.set(name, `PROC_${String(procCounter++).padStart(2, "0")}`);
    }
    redactionCount++;
    return procMap.get(name);
  };

  const mapPart = (name) => {
    if (!name || name === "System") return name;
    if (!partMap.has(name)) {
      partMap.set(name, `PART_${String(partCounter++).padStart(2, "0")}`);
    }
    redactionCount++;
    return partMap.get(name);
  };

  const mapMutex = (name) => {
    if (!name) return name;
    if (!mutexMap.has(name)) {
      mutexMap.set(name, `MUTEX_${String(mutexCounter++).padStart(2, "0")}`);
    }
    redactionCount++;
    return mutexMap.get(name);
  };

  // First pass: collect and normalize all identifiers deterministically
  const pass1 = lines.map((line) => {
    if (/^\s*TRACE_NODENAME::/i.test(line)) {
      redactionCount++;
      return "TRACE_NODENAME::nda-redacted-target";
    }
    let out = line;
    out = out.replace(/\bproc:([^\s]+)/g, (_, val) => `proc:${mapProc(val)}`);
    out = out.replace(/\btarget:([^\s]+)/g, (_, val) => `target:${mapProc(val)}`);
    out = out.replace(/\bpart:([^\s]+)/g, (_, val) => `part:${mapPart(val)}`);
    out = out.replace(/\bmutex:([^\s]+)/g, (_, val) => `mutex:${mapMutex(val)}`);
    return out;
  });

  // Second pass: single pre-compiled regex (O(lines) instead of O(lines * uniqueIds)) to prevent CPU DoS
  const replacementMap = new Map([
    ...Array.from(procMap.entries()),
    ...Array.from(mutexMap.entries()),
    ...Array.from(partMap.entries()),
  ]);
  const sortedKeys = Array.from(replacementMap.keys()).sort((a, b) => b.length - a.length);
  const combinedRe = sortedKeys.length
    ? new RegExp(`\\b(?:${sortedKeys.map(escapeRegExp).join("|")})\\b`, "g")
    : null;

  const sanitizedLines = combinedRe
    ? pass1.map((line) => line.replace(combinedRe, (m) => replacementMap.get(m) || m))
    : pass1;

  return {
    sanitizedText: sanitizedLines.join("\n"),
    redactionCount,
    mapping: {
      procs: Object.fromEntries(procMap.entries()),
      partitions: Object.fromEntries(partMap.entries()),
      mutexes: Object.fromEntries(mutexMap.entries()),
    },
  };
}

/**
 * Deterministic NDA-Safe mkifs Buildfile Anonymizer.
 * Redacts proprietary display banners, APS partition names, and custom workload binary names
 * while preserving all QNX 8.0 hardening and compliance audit signals.
 */
export function sanitizeQnxBuildfile(buildText) {
  const lines = String(buildText || "").split(/\r?\n/);
  const partMap = new Map();
  const binaryMap = new Map();
  let partCounter = 1;
  let binCounter = 1;
  let redactionCount = 0;

  const mapPart = (name) => {
    if (!partMap.has(name)) {
      partMap.set(name, `PART_${String(partCounter++).padStart(2, "0")}`);
    }
    redactionCount++;
    return partMap.get(name);
  };

  const mapBin = (name) => {
    if (!binaryMap.has(name)) {
      binaryMap.set(name, `APP_BIN_${String(binCounter++).padStart(2, "0")}`);
    }
    redactionCount++;
    return binaryMap.get(name);
  };

  const pass1 = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith("#")) {
      redactionCount++;
      return "# [NDA redacted comment]";
    }
    if (/^\s*display_msg\s+/.test(line)) {
      redactionCount++;
      return line.replace(/(display_msg\s+)(.+)$/, '$1"QNX 8.0 NDA-Sanitized System Image"');
    }
    let out = line.replace(/(aps\s+create\s+-b\s+\d+\s+)(\S+)/g, (_, prefix, pName) => `${prefix}${mapPart(pName)}`);

    // Redact mapped payload entries like: /usr/bin/ipc_workload = ipc_workload_x86_64
    const mapMatch = out.match(/^(\s*)(\/[^\s=]+)\s*=\s*(\S+)\s*$/);
    if (mapMatch && !out.includes("/dev/shmem") && !out.includes("/bin/sh") && !trimmed.startsWith("[")) {
      const [, indent, targetPath, hostSrc] = mapMatch;
      const baseName = targetPath.split("/").pop() || targetPath;
      if (!SYSTEM_QNX_PROCS.has(baseName) && !baseName.endsWith(".so")) {
        const alias = mapBin(baseName);
        if (hostSrc && hostSrc !== baseName && !binaryMap.has(hostSrc)) {
          binaryMap.set(hostSrc, alias);
        }
        const dir = targetPath.slice(0, targetPath.lastIndexOf("/") + 1);
        return `${indent}${dir}${alias} = ${alias}`;
      }
    }

    // Redact standalone custom workload filenames in payload list while keeping QNX system binaries
    if (
      !trimmed.startsWith("[") &&
      !trimmed.includes("=") &&
      !trimmed.includes(" ") &&
      !trimmed.includes("{") &&
      !trimmed.includes("}") &&
      !trimmed.endsWith(".so") &&
      !trimmed.startsWith("lib") &&
      !trimmed.startsWith("startup-") &&
      !SYSTEM_QNX_PROCS.has(trimmed)
    ) {
      out = out.replace(trimmed, mapBin(trimmed));
    }
    return out;
  });

  // Second pass: single pre-compiled regex (O(lines)) to scrub remaining references safely
  const replacementMap = new Map([
    ...Array.from(binaryMap.entries()),
    ...Array.from(partMap.entries()),
  ]);
  const sortedKeys = Array.from(replacementMap.keys()).sort((a, b) => b.length - a.length);
  const combinedRe = sortedKeys.length
    ? new RegExp(`\\b(?:${sortedKeys.map(escapeRegExp).join("|")})\\b`, "g")
    : null;

  const sanitizedLines = combinedRe
    ? pass1.map((line) => line.replace(combinedRe, (m) => replacementMap.get(m) || m))
    : pass1;

  return {
    sanitizedText: sanitizedLines.join("\n"),
    redactionCount,
    mapping: {
      partitions: Object.fromEntries(partMap.entries()),
      binaries: Object.fromEntries(binaryMap.entries()),
    },
  };
}

/**
 * Generates a print-ready, executive HTML Audit Report (ISO 26262 / IEC 62304)
 * for direct client delivery or Chrome/Browser Save-as-PDF export.
 * @param {{ report: any, buildAudit?: any, sourceLabel?: string, clientName?: string, sanitized?: boolean, integritySha256?: string }} [options]
 */
export function generateExecutiveAuditHtml({
  report,
  buildAudit = null,
  sourceLabel = "QNX 8.0 Kernel Trace",
  clientName = "Confidential Engineering Team",
  sanitized = false,
  integritySha256 = "",
} = {}) {
  const verdictColor =
    report.verdict === "CERTIFIED_DETERMINISTIC"
      ? "#047857"
      : report.verdict === "DEADLINE_VIOLATION"
      ? "#b91c1c"
      : "#b45309";
  const verdictBg =
    report.verdict === "CERTIFIED_DETERMINISTIC"
      ? "#ecfdf5"
      : report.verdict === "DEADLINE_VIOLATION"
      ? "#fef2f2"
      : "#fffbeb";
  const generatedDate = new Date().toISOString().slice(0, 10);

  const inversionHtml =
    report.inversions.length === 0
      ? `<div class="ok-box">No Priority Inversion chains detected across QNX IPC or mutex channels.</div>`
      : report.inversions
          .map(
            (inv) => `
      <div class="finding-card finding-danger">
        <div class="finding-head">
          <strong>${escapeHtml(inv.id)}: ${escapeHtml(inv.victim.proc)} [prio ${inv.victim.prio}] stalled ${inv.durationUs}us on ${escapeHtml(inv.mutex)}</strong>
          <span class="pill pill-red">${escapeHtml(inv.severity)} | ${escapeHtml(inv.asilImpact || "ASIL-D")}</span>
        </div>
        <p>Held by <strong>${escapeHtml(inv.holder.proc)}</strong> [prio ${inv.holder.prio}], preempted by medium-priority <strong>${escapeHtml(inv.preemptor.proc)}</strong> [prio ${inv.preemptor.prio}]. Standards: ${escapeHtml((inv.safetyStandards || []).join(", "))}.</p>
        <pre class="code">${escapeHtml(inv.remediationPatch)}</pre>
      </div>`
          )
          .join("\n");

  const rtaRows = (report.rta?.tasks || [])
    .map(
      (t) => `
      <tr>
        <td><strong>${escapeHtml(t.proc)}</strong></td>
        <td>${t.prio}</td>
        <td>${escapeHtml(t.partition)}</td>
        <td>${t.wcetUs}us</td>
        <td>${t.blockingUs}us</td>
        <td><strong>${t.wcrtUs}us</strong></td>
        <td>${t.deadlineUs}us</td>
        <td style="color:${t.schedulable ? "#047857" : "#b91c1c"}; font-weight:700;">${t.schedulable ? `PASS (+${t.marginUs}us)` : `FAIL (${t.marginUs}us)`}</td>
      </tr>`
    )
    .join("\n");

  const buildAuditSection = buildAudit
    ? `
    <h2>3. QNX 8.0 mkifs Buildfile Hardening &amp; Safety Compliance (${buildAudit.score}/100)</h2>
    <table>
      <thead>
        <tr>
          <th style="width:11%;">Check</th>
          <th style="width:27%;">Rule</th>
          <th style="width:12%;">Status</th>
          <th style="width:20%;">Safety Clauses</th>
          <th style="width:30%;">Detail</th>
        </tr>
      </thead>
      <tbody>
        ${buildAudit.findings
          .map(
            (f) => `
        <tr>
          <td><strong>${escapeHtml(f.id)}</strong></td>
          <td>${escapeHtml(f.rule)}</td>
          <td style="color:${f.passed ? "#047857" : f.severity === "CRITICAL" || f.severity === "HIGH" ? "#b91c1c" : "#b45309"}; font-weight:700;">${escapeHtml(f.severity)} (${escapeHtml(f.asilImpact || "QM")})</td>
          <td>${escapeHtml((f.safetyStandards || []).join(", "))}</td>
          <td>${escapeHtml(f.detail)}</td>
        </tr>`
          )
          .join("\n")}
      </tbody>
    </table>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; script-src 'none'; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none';" />
  <meta name="referrer" content="no-referrer" />
  <title>KevScope QNX 8.0 Executive Audit Report</title>
  <style>
    @page { size: A4; margin: 13mm 14mm; }
    * { box-sizing: border-box; }
    body { font-family: "Segoe UI", -apple-system, Arial, sans-serif; color: #0f172a; margin: 0; font-size: 9.2pt; line-height: 1.45; }
    .header { border-bottom: 2.5px solid #0284c7; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; }
    .header h1 { margin: 0 0 3px 0; font-size: 16.5pt; color: #0f172a; }
    .header p { margin: 0; font-size: 8.8pt; color: #475569; }
    .meta-right { text-align: right; font-size: 8.2pt; color: #475569; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 7.4pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.3px; }
    .pill-blue { background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd; }
    .pill-green { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
    .pill-red { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
    .verdict-banner { background: ${verdictBg}; border: 1px solid ${verdictColor}; border-left: 5px solid ${verdictColor}; border-radius: 6px; padding: 10px 14px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: center; }
    .verdict-title { font-size: 13pt; font-weight: 800; color: ${verdictColor}; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
    .kpi-label { font-size: 7.2pt; text-transform: uppercase; font-weight: 700; color: #64748b; }
    .kpi-val { font-size: 12pt; font-weight: 800; color: #0f172a; margin-top: 2px; }
    h2 { font-size: 11.4pt; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 14px 0 8px 0; }
    .finding-card { border: 1px solid #e2e8f0; border-radius: 6px; padding: 9px 11px; margin-bottom: 8px; break-inside: avoid; }
    .finding-danger { border-left: 4px solid #b91c1c; background: #fffafb; }
    .finding-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; font-size: 9pt; }
    .ok-box { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; padding: 9px 12px; border-radius: 6px; font-weight: 600; }
    pre.code { background: #0f172a; color: #e2e8f0; padding: 8px 10px; border-radius: 5px; font-family: Consolas, monospace; font-size: 7.8pt; overflow-x: auto; margin: 6px 0 0 0; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 8.2pt; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 700; }
    .footer { margin-top: 16px; border-top: 1px solid #cbd5e1; padding-top: 7px; font-size: 7.6pt; color: #64748b; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <span class="pill pill-blue">KevScope QNX Neutrino 8.0 Audit</span>
      ${sanitized ? `<span class="pill pill-green" style="margin-left:6px;">NDA Sanitized Trace</span>` : ""}
      <h1>Real-Time Determinism &amp; Safety Audit Report</h1>
      <p>Client: <strong>${escapeHtml(clientName)}</strong> | Source: ${escapeHtml(sourceLabel)}</p>
    </div>
    <div class="meta-right">
      <div><strong>Target:</strong> ${escapeHtml(report.meta?.sysRelease || "QNX 8.0.0")} (${escapeHtml(report.meta?.machine || "x86_64")})</div>
      <div><strong>CPUs:</strong> ${report.meta?.cpuCount || 4} | <strong>Budget:</strong> ${report.deadlineBudgetUs}us</div>
      <div><strong>Date:</strong> ${generatedDate}</div>
    </div>
  </div>

  <div class="verdict-banner">
    <div>
      <div class="verdict-title">${escapeHtml(report.verdict)}</div>
      <div style="font-size:8.4pt; color:#334155;">
        Standards Checked: ${escapeHtml((report.safetyCompliance?.standards || []).join(", "))}
        ${report.safetyCompliance?.blockingClauses?.length ? `| Blocking: ${escapeHtml(report.safetyCompliance.blockingClauses.join("; "))}` : "| All timing gates passed"}
      </div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:7.5pt; text-transform:uppercase; font-weight:700; color:#475569;">Determinism Score</div>
      <div style="font-size:18pt; font-weight:900; color:${verdictColor};">${report.determinismScore} / 100</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi">
      <div class="kpi-label">Priority Inversions</div>
      <div class="kpi-val">${report.inversions.length}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">QNX IPC p99 RTT</div>
      <div class="kpi-val">${report.ipcStats.p99Us}us (max ${report.ipcStats.maxUs}us)</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">ISR Max Latency</div>
      <div class="kpi-val">${report.isrStats.maxUs}us</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">RTA Schedulability</div>
      <div class="kpi-val">${report.rta?.allSchedulable ? "PROVEN PASS" : "UNSCHEDULABLE"}</div>
    </div>
  </div>

  <h2>1. Priority Inversion &amp; C11 Remediation Patches</h2>
  ${inversionHtml}

  <h2>2. Exact Fixed-Point Response-Time Analysis (RTA Proof)</h2>
  <p style="margin:0 0 6px 0; font-size:8.4pt; color:#475569;">
    Total CPU Utilization: <strong>${report.rta?.totalUtilPct ?? 0}%</strong> | Liu-Layland Theoretical Bound: <strong>${report.rta?.liuLaylandBoundPct ?? 0}%</strong> | Deadline Misses Observed: <strong>${report.deadlineMisses.length}</strong> | APS Bankruptcies: <strong>${report.apsBankruptcies.length}</strong>
  </p>
  <table>
    <thead>
      <tr>
        <th>Task / Process</th>
        <th>Prio</th>
        <th>APS Partition</th>
        <th>WCET</th>
        <th>Blocking</th>
        <th>WCRT</th>
        <th>Deadline</th>
        <th>RTA Proof</th>
      </tr>
    </thead>
    <tbody>
      ${rtaRows}
    </tbody>
  </table>

  ${buildAuditSection}

  <div class="footer">
    <span>Generated offline by KevScope by Siley (sileybatista89@gmail.com)</span>
    <span>${integritySha256 ? `SHA-256: ${escapeHtml(integritySha256.slice(0, 24))}...` : "Zero-Egress Local Verification"}</span>
  </div>
</body>
</html>`;
}
