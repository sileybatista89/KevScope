# KevScope: QNX Neutrino 8.0 Kernel Trace Analyzer, IPC Profiler & Buildfile Auditor

[![License: MIT](https://img.shields.io/badge/License-MIT-00E5FF.svg)](./LICENSE)
[![QNX Version](https://img.shields.io/badge/QNX%20RTOS-8.0%20(SDP%208.0)-0B0E14.svg)](#qnx-80-environment--toolchain)
[![Target](https://img.shields.io/badge/Target-QEMU%20x86__64%20%7C%20RPi5%20aarch64le-10B981.svg)](#building-and-running-on-qnx-80-qemu)

**KevScope** is a zero-install, browser-based and CLI-ready aerospace logic analyzer for **QNX Neutrino RTOS 8.0** kernel traces (`tracelogger` / `traceprinter` / binary `.kev` headers) and `mkifs` system buildfiles.

It turns raw QNX kernel event streams into an interactive multi-CPU microsecond oscilloscope, automatically detects **Priority Inversion** chains across `MsgSend` / `MsgReceive` / `MsgReply` IPC channels, measures **ISR jitter** and **Adaptive Partitioning Scheduler (APS)** starvation, lints `mkifs` buildfiles for production hardening, and generates drop-in C11 remediation patches (`PTHREAD_PRIO_INHERIT`, `_NTO_CHF_FIXED_PRIORITY`, `secpol`).

* **Live Web Studio:** https://kevscope-qnx.netlify.app
* **Interactive 7-Step QNX 8.0 Codelab:** https://kevscope-qnx.netlify.app/codelab
* **Markdown Codelab Companion:** [docs/CODELAB.md](./docs/CODELAB.md)
* **License:** [MIT License](./LICENSE) (Copyright 2026 Siley)

---

## Why KevScope Matters for QNX Developers

Debugging real-time determinism failures on QNX Neutrino 8.0 traditionally requires installing heavy Eclipse-based IDE suites or parsing tens of thousands of lines of `traceprinter` output by hand. In automotive ADAS, medical devices, and industrial robotics, a single unbounded priority inversion or misconfigured `mkifs` image can violate safety deadlines.

KevScope solves this with three integrated capabilities:

1. **Multi-CPU Microsecond Swimlane Oscilloscope:** Visualizes CPU 0 to CPU 3 execution spans, `PROCCREATE_NAME`, `THREAD_STATE`, `COMM_SEND_MESSAGE`, `COMM_REPLY_MESSAGE`, `INT_ENTR` / `INT_EXIT`, and `APS` budget windows with zoom (1x to 3x), live crosshair telemetry, and crimson Priority Inversion fault highlighting.
2. **Native QNX IPC Topology & Latency Profiler:** Maps `MsgSend -> chid -> MsgReceive -> MsgReply` channels, computes per-channel p50 / p95 / p99 round-trip latency in microseconds, flags server contention, and synthesizes ready-to-apply C11 fixes.
3. **QNX 8.0 `mkifs` Buildfile & Security Policy Auditor + CI CLI:** Runs an 8-rule static compliance linter (`procnto-smp-instr` vs production kernel, `secpol`, `slogger2`, APS partitions, `qconn` exposure, `uid`/`gid` privilege dropping) in both the browser and CI pipelines (`kevscope lint-buildfile`).

---

## QNX 8.0 Environment & Toolchain

* **QNX Version:** QNX Neutrino RTOS 8.0 / QNX Software Development Platform (SDP) 8.0
* **Supported Targets:** QEMU `x86_64` (primary Codelab target) and Raspberry Pi 5 `aarch64le`
* **Target Toolchain:** `qcc` (`-Vgcc_ntox86_64` or `-Vgcc_ntoaarch64le`), `mkifs`, `procnto-smp-instr`, `tracelogger`, `traceprinter`, `aps`, `slogger2`
* **Host Runtime:** Node.js 20+ (zero external runtime dependencies for `core/` and `cli/`), React 18 + Vite 6 + TypeScript 5 for `web/`

---

## Key Code Pointers for Judges

| Component | File Path | QNX 8.0 APIs & Core Functions |
| :--- | :--- | :--- |
| **QNX 8.0 Target C11 Workload** | [target/qnx8/ipc_workload.c](./target/qnx8/ipc_workload.c) | `<sys/neutrino.h>`, `<sys/trace.h>`, `<sys/sched_aps.h>`, `ChannelCreate(_NTO_CHF_FIXED_PRIORITY)`, `ConnectAttach()`, `MsgSend()`, `MsgReceive()`, `MsgReply()`, `TraceEvent(_NTO_TRACE_INSERTUSRSTREVENT, ...)`, `pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT)` |
| **Instrumented QNX 8.0 QEMU Buildfile** | [target/qnx8/qnx8-qemu.build](./target/qnx8/qnx8-qemu.build) | `procnto-smp-instr`, `aps create -b 60 safety_crit`, `slogger2`, `tracelogger`, `traceprinter`, `qconn`, `ipc_workload` |
| **Target Makefile** | [target/qnx8/Makefile](./target/qnx8/Makefile) | Cross-compiles `ipc_workload.c` with `qcc -Vgcc_ntox86_64` and builds bootable `.ifs` via `mkifs` |
| **On-Target Capture Script** | [target/qnx8/run_capture.sh](./target/qnx8/run_capture.sh) | Captures `.kev` via `tracelogger -f /tmp/trace_inversion.kev -n 2 -s 3` and exports text via `traceprinter` |
| **Trace, Binary `.kev`, RTA & Buildfile Engine** | [core/qnxTraceAnalyzer.mjs](./core/qnxTraceAnalyzer.mjs) | `parseKevBinaryHeader()`, `generateSampleKevBinary()`, `parseQnxTraceText()`, `analyzeTrace()`, `computeSchedulabilityRTA()`, `auditQnxBuildfile()` |
| **CI/CD Safety Gate Workflow** | [.github/workflows/qnx-safety-gate.yml](./.github/workflows/qnx-safety-gate.yml) | Automated GitHub Actions gate running `npm test`, `kevscope analyze`, and `kevscope lint-buildfile` |
| **Real-World QNX 8.0 Trace Fixtures** | [core/sampleTraces.mjs](./core/sampleTraces.mjs) | `automotive_adas_inversion`, `medical_infusion_ipc_jitter`, `robotics_arm_certified_clean` |
| **CI/CD Command-Line Tool** | [cli/kevscope.mjs](./cli/kevscope.mjs) | `analyze` (trace grading & JSON/text output) and `lint-buildfile` (CI exit codes on errors) |
| **Web Studio & Interactive Codelab** | [web/src/App.tsx](./web/src/App.tsx) | Aerospace Logic Analyzer UI, `SwimlaneOscilloscope.tsx`, `IpcTopologyGraph.tsx`, `BuildfileAuditor.tsx`, `QnxCodelabView.tsx` |

---

## Building and Running on QNX 8.0 (QEMU)

### 1. Source QNX SDP 8.0 and Build the Target Image

```bash
source ~/qnx800/qnxsdp-env.sh
cd target/qnx8
make all
make ifs
```

### 2. Boot the Instrumented QNX 8.0 Image in QEMU

```bash
qemu-system-x86_64 \
  -m 1024 -smp 4 \
  -kernel build/qnx8-kevscope.ifs \
  -nographic -serial mon:stdio
```

### 3. Capture Before & After Traces Inside QNX

```sh
# Inside the QNX 8.0 QEMU shell:
/bin/run_capture.sh
```

This runs `/bin/ipc_workload --mode inversion` (reproducing a deterministic Priority Inversion across `brake_ctrl` at priority 55, `lidar_fusion` at priority 35, and `diag_logger` at priority 12) and `/bin/ipc_workload --mode fixed` (enabling `PTHREAD_PRIO_INHERIT`), capturing both `.kev` and `traceprinter` `.txt` traces.

---

## Running KevScope Locally (Host CLI & Web Studio)

### 1. Run Unit Tests & CLI Verification

```bash
# From repo root (Node.js 20+, zero dependencies required for core + CLI)
npm test

# Analyze a built-in or exported traceprinter file
node cli/kevscope.mjs analyze --sample automotive_adas_inversion

# Audit the QNX 8.0 mkifs buildfile in CI
node cli/kevscope.mjs lint-buildfile target/qnx8/qnx8-qemu.build
```

### 2. Run the Web Studio & Interactive Codelab Locally

```bash
cd web
npm install
npm run dev
```

Open `http://localhost:5173` for the Logic Analyzer Studio and `http://localhost:5173/codelab` for the interactive 7-step QNX 8.0 Codelab.

---

## Drag-and-Drop Support

KevScope accepts real files directly in the browser (100% client-side, zero telemetry uploaded):
* **`traceprinter` text exports (`.txt`, `.log`)**: Full multi-CPU swimlane reconstruction, IPC p50/p95/p99 latency breakdown, Priority Inversion detection, ISR jitter, and APS budget checks.
* **Binary QNX `.kev` files**: Parses the native `TRACE_HEADER` metadata block (`TRACE_SYSNAME`, `TRACE_NODENAME`, `TRACE_SYS_RELEASE`, `TRACE_CPU_NUM`, `TRACE_CYCLES_PER_SEC`) right in the browser and guides `traceprinter` export for deep timeline inspection.

---

## Author & License

Created by **Siley** (`sileybatista@sblinnovation.com`) for the **QNX Global Hackathon 2026**.
Released under the [MIT License](./LICENSE).
