# QNX Neutrino 8.0 Codelab: Hunting Priority Inversion & Hardening `mkifs` Images with KevScope

**Estimated Time:** 25 minutes  
**Target Environment:** QNX SDP 8.0 + QEMU `x86_64` (or Raspberry Pi 5 `aarch64le`)  
**Interactive Version:** https://kevscope-qnx.netlify.app/codelab  

This hands-on tutorial walks you end-to-end through building a real instrumented QNX Neutrino 8.0 kernel image, reproducing a classic safety-critical **Priority Inversion** across native QNX `MsgSend` / `MsgReceive` / `MsgReply` IPC channels, capturing a `.kev` kernel trace with `tracelogger`, diagnosing the root cause in **KevScope**, applying `PTHREAD_PRIO_INHERIT`, and hardening the `mkifs` buildfile for production deployment.

---

## Step 1: Verify Your QNX SDP 8.0 Toolchain

Source the QNX Software Development Platform 8.0 environment on your host machine and confirm `qcc`, `mkifs`, and `qemu-system-x86_64` are available:

```bash
source ~/qnx800/qnxsdp-env.sh
qcc -V
which mkifs qemu-system-x86_64
```

Expected output confirms `gcc_ntox86_64` (or `gcc_ntoaarch64le` for Raspberry Pi 5) and QNX SDP 8.0 host binaries.

---

## Step 2: Inspect the QNX 8.0 IPC Workload (`target/qnx8/ipc_workload.c`)

Our target program uses native QNX Neutrino 8.0 primitives:
* `ChannelCreate(_NTO_CHF_FIXED_PRIORITY)` to expose deterministic scheduling behavior when priority inheritance is disabled.
* `ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0)` and `MsgSend()` / `MsgReceive()` / `MsgReply()` for synchronous real-time message passing.
* `TraceEvent(_NTO_TRACE_INSERTUSRSTREVENT, 101, "BRAKE_DEADLINE_START")` to stamp custom application markers into the kernel trace ring buffer.

Three real-time threads run concurrently:
1. `brake_ctrl` (Priority 55, `SCHED_FIFO`): Must complete an emergency braking IPC transaction within 800 microseconds.
2. `lidar_fusion` (Priority 35, `SCHED_FIFO`): CPU-intensive point-cloud filter that preempts lower-priority threads.
3. `diag_logger` (Priority 12, `SCHED_FIFO`): Holds a shared sensor bus mutex (`pthread_mutex_t`) during an IPC diagnostic flush.

---

## Step 3: Cross-Compile and Build the Instrumented QNX 8.0 IFS Image

Compile `ipc_workload.c` and assemble the bootable QEMU image containing `procnto-smp-instr`, `tracelogger`, `traceprinter`, `slogger2`, and Adaptive Partitioning (`aps`):

```bash
cd target/qnx8
make all
make ifs
```

Look closely at [target/qnx8/qnx8-qemu.build](../target/qnx8/qnx8-qemu.build):
* `procnto-smp-instr` enables the kernel instrumentation ring buffer needed by `tracelogger`.
* `aps create -b 60 safety_crit` reserves 60% guaranteed CPU budget for safety-critical threads.

---

## Step 4: Boot QNX 8.0 in QEMU and Capture the Faulty Trace

Launch the 4-core QEMU target:

```bash
qemu-system-x86_64 \
  -m 1024 -smp 4 \
  -kernel build/qnx8-kevscope.ifs \
  -nographic -serial mon:stdio
```

Once inside the QNX shell (`#`), capture the unmitigated Priority Inversion trace:

```sh
tracelogger -f /tmp/trace_inversion.kev -n 2 -s 3 &
/bin/ipc_workload --mode inversion
wait
traceprinter -f /tmp/trace_inversion.kev -o /tmp/trace_inversion.txt
```

Transfer `/tmp/trace_inversion.txt` (or `/tmp/trace_inversion.kev`) to your host via `scp` or `qconn`.

---

## Step 5: Diagnose the Root Cause in KevScope

Run the KevScope CLI or open https://kevscope-qnx.netlify.app and drop `/tmp/trace_inversion.txt` onto the analyzer:

```bash
node cli/kevscope.mjs analyze /tmp/trace_inversion.txt
```

What KevScope reveals immediately:
* **Crimson Inversion Band on CPU 0:** `brake_ctrl` (Priority 55) blocks on `diag_logger` (Priority 12), while `lidar_fusion` (Priority 35) preempts `diag_logger` for 1,640 microseconds.
* **IPC Topology Bottleneck:** Channel `chid=4` (`brake_ctrl -> sensor_bus_srv`) exhibits p99 latency of 1,890 us against an 800 us safety budget.
* **Generated C11 Patch:** KevScope outputs the exact `pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT)` and channel flag remediation.

---

## Step 6: Apply the Fix and Verify Determinism

Re-run the target workload with Priority Inheritance enabled (`--mode fixed`):

```sh
tracelogger -f /tmp/trace_fixed.kev -n 2 -s 3 &
/bin/ipc_workload --mode fixed
wait
traceprinter -f /tmp/trace_fixed.kev -o /tmp/trace_fixed.txt
```

Inspect `/tmp/trace_fixed.txt` in KevScope:
* `diag_logger` temporarily inherits Priority 55 the moment `brake_ctrl` waits on the mutex.
* `lidar_fusion` (Priority 35) can no longer preempt the critical section.
* `brake_ctrl` IPC p99 latency drops from **1,890 us** down to **142 us** (0 Priority Inversions, 100/100 Determinism Score).

---

## Step 7: Harden Your `mkifs` Buildfile Before Production

Before shipping to hardware, run KevScope's 8-rule static buildfile auditor in your CI pipeline:

```bash
node cli/kevscope.mjs lint-buildfile target/qnx8/qnx8-qemu.build
```

The auditor automatically catches development-only settings that must never ship in production:
1. Replacing `procnto-smp-instr` with production `procnto-smp`.
2. Removing `qconn` remote debug daemon.
3. Enforcing a QNX Security Policy (`secpolpush -f /etc/system/secpol.bin`).
4. Dropping root privileges (`on -u 1000:1000`) for non-privileged services.
5. Validating APS partition budgets sum cleanly and keep safety partitions isolated.

In the KevScope Web Studio (`Buildfile Auditor` tab), click **Apply Production Hardening Patch** to transform the development buildfile into a compliant QNX 8.0 production configuration with one click.
