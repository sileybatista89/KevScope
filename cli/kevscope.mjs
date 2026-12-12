#!/usr/bin/env node
/**
 * KevScope CLI for QNX Neutrino RTOS 8.0 CI/CD Pipelines
 * Commands:
 *   kevscope analyze <trace.txt|capture.kev> [--budget-us 250] [--json]
 *   kevscope analyze --sample <automotive_adas_inversion|medical_infusion_ipc_jitter|robotics_arm_certified_clean>
 *   kevscope lint-buildfile <path/to/qnx8.build> [--json]
 */

import fs from "fs";
import path from "path";
import { analyzeTrace, auditQnxBuildfile, parseKevBinaryHeader } from "../core/qnxTraceAnalyzer.mjs";
import { SAMPLE_TRACES } from "../core/sampleTraces.mjs";

const args = process.argv.slice(2);
const cmd = args[0] || "help";
const asJson = args.includes("--json");

function getFlag(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
}

if (cmd === "analyze") {
  const sampleId = getFlag("--sample", "");
  const budgetUs = Number(getFlag("--budget-us", "250"));
  let rawText = "";
  let sourceLabel = "";

  if (sampleId && SAMPLE_TRACES[sampleId]) {
    rawText = SAMPLE_TRACES[sampleId].content;
    sourceLabel = `Built-in QNX 8.0 Sample (${sampleId})`;
  } else {
    const filePath = args[1];
    if (!filePath || filePath.startsWith("--")) {
      console.error("Usage: kevscope analyze <trace.txt|capture.kev> [--budget-us 250] [--json]");
      process.exit(2);
    }
    const resolved = path.resolve(filePath);
    const buf = fs.readFileSync(resolved);
    sourceLabel = resolved;
    if (resolved.toLowerCase().endsWith(".kev")) {
      const bin = parseKevBinaryHeader(buf);
      if (asJson) {
        console.log(JSON.stringify({ source: sourceLabel, binaryHeader: bin }, null, 2));
        process.exit(bin.isKev ? 0 : 1);
      }
      console.log(`[KevScope] QNX .kev Binary Header Parsed: ${bin.meta.sysRelease} | ${bin.meta.machine} | CPUs=${bin.meta.cpuCount}`);
      process.exit(bin.isKev ? 0 : 1);
    }
    rawText = buf.toString("utf-8");
  }

  const report = analyzeTrace(rawText, { deadlineBudgetUs: budgetUs });
  if (asJson) {
    console.log(JSON.stringify({ source: sourceLabel, ...report }, null, 2));
  } else {
    console.log(`\n=== KevScope QNX 8.0 Real-Time Trace Audit ===`);
    console.log(`Source:            ${sourceLabel}`);
    console.log(`Target OS:         ${report.meta.sysRelease} (${report.meta.machine}, ${report.meta.cpuCount} CPUs)`);
    console.log(`Verdict:           ${report.verdict} (Score: ${report.determinismScore}/100)`);
    console.log(`Events Parsed:     ${report.eventCount}`);
    console.log(`Priority Invers.:  ${report.inversions.length}`);
    console.log(`QNX IPC Latency:   p50=${report.ipcStats.p50Us}us | p95=${report.ipcStats.p95Us}us | p99=${report.ipcStats.p99Us}us | max=${report.ipcStats.maxUs}us`);
    console.log(`Deadline Misses:   ${report.deadlineMisses.length} (Budget: ${report.deadlineBudgetUs}us)`);
    console.log(`APS Bankruptcies:  ${report.apsBankruptcies.length}`);
    if (report.inversions.length > 0) {
      console.log(`\n[CRITICAL] Priority Inversion Chains Detected:`);
      for (const inv of report.inversions) {
        console.log(
          `  - ${inv.id}: ${inv.victim.proc} [prio ${inv.victim.prio}] blocked ${inv.durationUs}us on ${inv.mutex} (held by ${inv.holder.proc} [prio ${inv.holder.prio}], preempted by ${inv.preemptor.proc} [prio ${inv.preemptor.prio}])`
        );
      }
    }
  }
  process.exit(report.verdict === "DEADLINE_VIOLATION" ? 1 : 0);
}

if (cmd === "lint-buildfile") {
  const filePath = args[1];
  if (!filePath) {
    console.error("Usage: kevscope lint-buildfile <qnx8.build> [--json]");
    process.exit(2);
  }
  const resolved = path.resolve(filePath);
  const content = fs.readFileSync(resolved, "utf-8");
  const audit = auditQnxBuildfile(content);
  if (asJson) {
    console.log(JSON.stringify({ file: resolved, ...audit }, null, 2));
  } else {
    console.log(`\n=== KevScope QNX 8.0 mkifs Buildfile Audit ===`);
    console.log(`File:   ${resolved} (${audit.lineCount} lines)`);
    console.log(`Score:  ${audit.score}/100 (${audit.passCount}/${audit.totalChecks} checks passed | APS sum: ${audit.apsBudgetTotalPct}%)`);
    for (const f of audit.findings) {
      console.log(`  [${f.severity}] ${f.id} ${f.rule}: ${f.detail}`);
    }
  }
  process.exit(audit.findings.some((f) => f.severity === "CRITICAL") ? 1 : 0);
}

console.log(`KevScope CLI v1.0.0 (QNX Neutrino RTOS 8.0 Host Tool)
Commands:
  node cli/kevscope.mjs analyze <trace.txt|capture.kev> [--budget-us 250] [--json]
  node cli/kevscope.mjs analyze --sample automotive_adas_inversion
  node cli/kevscope.mjs lint-buildfile target/qnx8/qnx8-qemu.build`);
