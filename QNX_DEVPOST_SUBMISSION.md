# QNX Global Hackathon 2026 Submission Pack: KevScope

## Quick Copy Fields

* **Project Name:** `KevScope Studio`
* **Tagline (Short Description):** `Zero-install QNX 8.0 kernel trace oscilloscope, ISO 26262 RTA prover, C11 auto-patcher, tracelogger probe-effect planner, 10-rule mkifs/secpol auditor & Codelab.`
* **Primary Track:** `Developer Tooling & Host Tools`
* **Bonus Prize:** `Best Codelab / Tutorial`
* **Codelab URL:** `https://kevscope-qnx.netlify.app/codelab`
* **Live Try-It-Out URL:** `https://kevscope-qnx.netlify.app`
* **Public GitHub Repo (MIT License visible at top):** `https://github.com/sileybatista89/KevScope`
* **Built With Tags:** `qnx, qnx-8, c, c11, qemu, mkifs, tracelogger, nodejs, react, typescript, tailwind-css, framer-motion`

---

## About the Project (Devpost Story in English, zero em-dashes)

### Inspiration

In automotive ADAS emergency braking, surgical robotics, and industrial control systems running on **QNX Neutrino RTOS 8.0**, a single unbounded **Priority Inversion** lasting 385 microseconds can silently violate an ISO 26262 or IEC 62304 real-time safety deadline. Today, diagnosing why a high-priority thread missed its deadline typically requires installing multi-gigabyte desktop IDE suites or manually grepping tens of thousands of lines of `traceprinter` logs.

We built **KevScope** to give QNX 8.0 engineers an instant, zero-install aerospace logic analyzer in the browser, paired with a zero-dependency CI/CD CLI gate and a complete hands-on QNX 8.0 Codelab.

### Where QNX 8.0 Runs in This Project (Exact Code Pointers for Judges)

Every layer of KevScope is built specifically around **QNX Neutrino RTOS 8.0 (QNX SDP 8.0)** targeting **QEMU x86_64** and **Raspberry Pi 5 aarch64le**:

1. **Native QNX 8.0 C11 Target Workload ([target/qnx8/ipc_workload.c](https://github.com/sileybatista89/KevScope/blob/main/target/qnx8/ipc_workload.c)):**
   * Uses native QNX headers `<sys/neutrino.h>`, `<sys/trace.h>`, and `<sys/sched_aps.h>`.
   * Implements `ChannelCreate(_NTO_CHF_FIXED_PRIORITY)`, `ConnectAttach()`, `MsgSend()`, `MsgReceive()`, and `MsgReply()` for real-time microkernel message passing.
   * Emits custom kernel markers via `TraceEvent(_NTO_TRACE_INSERTUSRSTREVENT, ...)` straight into the `tracelogger` `.kev` ring buffer.
   * Supports `--mode inversion` (reproducing a deterministic 385us Priority Inversion on `g_can_bus_lock` across `adas_aeb_ctrl` at prio 63, `telemetry_tx` at prio 30, and `can_bus_logger` at prio 10) vs `--mode fixed` (enabling `pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT)`).
2. **Instrumented QNX 8.0 QEMU Buildfile & Build Toolchain ([target/qnx8/qnx8-qemu.build](https://github.com/sileybatista89/KevScope/blob/main/target/qnx8/qnx8-qemu.build), [target/qnx8/Makefile](https://github.com/sileybatista89/KevScope/blob/main/target/qnx8/Makefile), [target/qnx8/run_capture.sh](https://github.com/sileybatista89/KevScope/blob/main/target/qnx8/run_capture.sh)):**
   * Cross-compiles via `qcc -Vgcc_ntox86_64` and builds a bootable `.ifs` via `mkifs` bundling `procnto-smp-instr`, `aps` CPU partitions, `slogger2`, `tracelogger`, and `traceprinter`.
   * On-target `run_capture.sh` records live `.kev` kernel traces and converts them with `traceprinter`.
3. **Zero-Dependency Host Trace Engine & CI CLI ([core/qnxTraceAnalyzer.mjs](https://github.com/sileybatista89/KevScope/blob/main/core/qnxTraceAnalyzer.mjs), [cli/kevscope.mjs](https://github.com/sileybatista89/KevScope/blob/main/cli/kevscope.mjs)):**
   * `parseKevBinaryHeader()` & `generateSampleKevBinary()` parse and generate native binary QNX `.kev` header metadata (`TRACE_SYS_RELEASE`, `TRACE_CPU_NUM`, `TRACE_CYCLES_PER_SEC`) directly in Node.js and the browser with live hex inspection.
   * `analyzeTrace()` & `computeSchedulabilityRTA()` reconstruct 4-CPU execution swimlanes, detect Priority Inversion chains, compute exact ISO 26262 Worst-Case Response Time (WCRT) and Liu-Layland schedulability proofs, profile native QNX `MsgSend -> chid -> MsgReply` p50/p95/p99 RTT latency, flag APS budget bankruptcies, and synthesize ready-to-apply C11 remediation patches.
   * `auditQnxBuildfile()` statically lints `mkifs` `.build` files across 8 production safety and security checks (`procnto-smp-instr`, `secpol`, `aps` budget sum, `qconn` removal, `slogger2`, `/tmp=/dev/shmem`, `PROCMGR_AID_ALL`), backed by a live GitHub Actions workflow (`.github/workflows/qnx-safety-gate.yml`).
   * `cli/kevscope.mjs` exits with code 1 when a trace or buildfile violates safety budgets, gating GitHub Actions CI automatically.
4. **Aerospace Logic Analyzer Web Studio & 7-Step Interactive QNX 8.0 Codelab ([web/src/App.tsx](https://github.com/sileybatista89/KevScope/blob/main/web/src/App.tsx)):**
   * Live 60fps HTML5 phosphor latency oscilloscope synced with a microsecond replay playhead (`0.25x / 0.5x / 1x`), 4-core SMP radial execution rings, live mutex contention monitor, Before vs After `PTHREAD_PRIO_INHERIT` simulator with C11 `.patch` export, filterable `traceprinter` console with JSON safety certificate export, animated `MsgSend -> chid -> MsgReply` packet topology, and an interactive 7-step Codelab at `https://kevscope-qnx.netlify.app/codelab`.

### Video Walkthrough Timestamps (QNX Connection)

* **0:00 to 0:21:** Overview of KevScope for QNX Neutrino RTOS 8.0.
* **0:21 to 0:50:** Live 4-CPU SMP kernel swimlane replay showing the 385us Priority Inversion on `g_can_bus_lock` captured from `target/qnx8/ipc_workload.c`.
* **0:50 to 1:07:** Native QNX `MsgSend -> ChannelCreate -> MsgReply` IPC topology and RTT latency histogram.
* **1:07 to 1:31:** One-click `PTHREAD_PRIO_INHERIT` simulation and C11 diff reducing worst-case latency by 95% down to 19us and raising Determinism Score from 41 to 99.
* **1:31 to 1:50:** 8-rule `mkifs` and `secpol` buildfile auditor (score 75 to 100), automated KevScope CLI CI gating, and the 7-step interactive QNX 8.0 Codelab (`/codelab`).

### How We Built It & Challenges We Solved

* **Binary `.kev` & `traceprinter` Parsing Without Heavy Dependencies:** We engineered a clean, dependency-free ES module engine (`core/qnxTraceAnalyzer.mjs`) verified by Node's native test runner (`npm test`, 4/4 tests passing in ~60ms) so the exact same parser powers both the browser Web Studio and headless CI pipelines.
* **Non-Overlapping Multi-Core Fault Visualization:** Standard flamegraphs hide blocked threads underneath running threads. KevScope splits each CPU swimlane into a primary active rail and a dedicated crimson blocked sub-rail so engineers immediately see `telemetry_tx` (prio 30) preempting CPU 0 while `adas_aeb_ctrl` (prio 63) stalls directly beneath it.
* **Interactive End-to-End QNX 8.0 Codelab:** To help developers adopt QNX 8.0 rapidly without physical hardware, we built both an interactive web Codelab (`https://kevscope-qnx.netlify.app/codelab` with copyable `qcc`/`mkifs`/`tracelogger` commands and verification checkpoints) and a companion Markdown guide (`docs/CODELAB.md`).

### What's Next for KevScope

* Live WebSocket streaming bridge from `qconn` / `tracelogger` directly into the KevScope browser oscilloscope for continuous hardware-in-the-loop (HIL) automotive and robotics test benches.
* Full binary `.kev` event stream decoding in WebAssembly for multi-gigabyte endurance captures.
