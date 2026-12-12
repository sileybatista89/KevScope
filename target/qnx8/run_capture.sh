#!/bin/ksh
# KevScope QNX 8.0 Target Trace Capture Script (runs inside QNX 8.0 QEMU or Raspberry Pi 5)
# Usage: ./run_capture.sh [inversion|fixed]

MODE="${1:-inversion}"
OUT_KEV="/tmp/kevscope_${MODE}.kev"
OUT_TXT="/tmp/kevscope_${MODE}.txt"

echo "[KevScope] Starting QNX 8.0 tracelogger (ring capture -> ${OUT_KEV})..."
tracelogger -n 0 -s 4 -f "${OUT_KEV}" -F 1 -F 2 -F 3 -F 5 -F 6 &
TL_PID=$!
sleep 1

echo "[KevScope] Running native QNX IPC workload (mode=${MODE})..."
/usr/bin/ipc_workload --mode "${MODE}"

wait ${TL_PID}
echo "[KevScope] Exporting human-readable traceprinter log -> ${OUT_TXT}..."
traceprinter -f "${OUT_KEV}" -o "${OUT_TXT}"
echo "[KevScope] Capture complete. Transfer ${OUT_TXT} or ${OUT_KEV} to KevScope Host Studio."
