import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import {
  analyzeTrace,
  auditQnxBuildfile,
  parseKevBinaryHeader,
  generateSampleKevBinary,
  computeSchedulabilityRTA,
  exportPerfettoJson,
  computeTraceloggerPlan,
  generateSecpolPolicy,
  sanitizeQnxTrace,
  sanitizeQnxBuildfile,
  generateExecutiveAuditHtml,
} from "../core/qnxTraceAnalyzer.mjs";
import { SAMPLE_TRACES } from "../core/sampleTraces.mjs";

test("detects priority inversion and deadline miss in QNX 8.0 ADAS trace", () => {
  const report = analyzeTrace(SAMPLE_TRACES.automotive_adas_inversion.content, { deadlineBudgetUs: 250 });
  assert.equal(report.verdict, "DEADLINE_VIOLATION");
  assert.equal(report.inversions.length, 1);
  assert.equal(report.inversions[0].victim.proc, "adas_aeb_ctrl");
  assert.equal(report.inversions[0].preemptor.proc, "telemetry_tx");
  assert.ok(report.inversions[0].durationUs >= 350);
  assert.ok(report.inversions[0].remediationPatch.includes("PTHREAD_PRIO_INHERIT"));
  assert.equal(report.deadlineMisses.length, 1);
});

test("certifies deterministic clean QNX 8.0 surgical robotics trace", () => {
  const report = analyzeTrace(SAMPLE_TRACES.robotics_arm_certified_clean.content, { deadlineBudgetUs: 250 });
  assert.equal(report.verdict, "CERTIFIED_DETERMINISTIC");
  assert.equal(report.inversions.length, 0);
  assert.equal(report.deadlineMisses.length, 0);
  assert.ok(report.ipcStats.p99Us < 25);
  assert.ok(report.determinismScore >= 95);
});

test("parses QNX .kev binary header metadata accurately", () => {
  const fakeKev = Buffer.from(
    "TRACE_HEADER_BEGIN\nTRACE_VER_MAJOR::1\nTRACE_SYS_RELEASE::QNX 8.0.0\nTRACE_MACHINE::aarch64le\nTRACE_CPU_NUM::4\nTRACE_CYCLES_PER_SEC::54000000\nTRACE_HEADER_END\x00\x01\x02",
    "latin1"
  );
  const res = parseKevBinaryHeader(fakeKev);
  assert.equal(res.isKev, true);
  assert.equal(res.meta.machine, "aarch64le");
  assert.equal(res.meta.cpuCount, 4);
});

test("audits real QNX 8.0 QEMU mkifs buildfile accurately", () => {
  const bf = fs.readFileSync(path.resolve("target/qnx8/qnx8-qemu.build"), "utf-8");
  const audit = auditQnxBuildfile(bf);
  assert.equal(audit.apsBudgetTotalPct, 100);
  assert.ok(audit.findings.find((f) => f.id === "QNX-BF-01").passed);
  assert.ok(audit.findings.find((f) => f.id === "QNX-BF-02").passed);
  assert.ok(audit.findings.find((f) => f.id === "QNX-BF-04").passed);
});

test("proves RTA unschedulability on ADAS inversion and schedulability after PTHREAD_PRIO_INHERIT", () => {
  const faulty = analyzeTrace(SAMPLE_TRACES.automotive_adas_inversion.content, { deadlineBudgetUs: 250 });
  assert.equal(faulty.rta.allSchedulable, false);
  const victim = faulty.rta.tasks.find((t) => t.proc === "adas_aeb_ctrl");
  assert.ok(victim && victim.wcrtUs > victim.deadlineUs);

  const clean = analyzeTrace(SAMPLE_TRACES.robotics_arm_certified_clean.content, { deadlineBudgetUs: 250 });
  assert.equal(clean.rta.allSchedulable, true);
  assert.ok(clean.rta.liuLaylandBoundPct > 65);
  assert.ok(computeSchedulabilityRTA(clean.threads, [], 250).allSchedulable);
});

test("generates and round-trip parses authentic binary QNX 8.0 .kev header + payload", () => {
  const bytes = generateSampleKevBinary({ machine: "x86_64 (QEMU virt-8.0)", cpuCount: 4 });
  assert.ok(bytes.length > 350);
  const parsed = parseKevBinaryHeader(bytes);
  assert.equal(parsed.isKev, true);
  assert.equal(parsed.meta.sysRelease, "QNX 8.0.0");
  assert.equal(parsed.meta.cpuCount, 4);
  assert.equal(parsed.meta.cyclesPerSec, 2400000000);
});

test("exports Perfetto Trace Event JSON with CPU spans and MsgSend/MsgReply flows", () => {
  const report = analyzeTrace(SAMPLE_TRACES.automotive_adas_inversion.content, { deadlineBudgetUs: 250 });
  const pf = exportPerfettoJson(report);
  assert.ok(Array.isArray(pf.traceEvents) && pf.traceEvents.length > 10);
  assert.ok(pf.traceEvents.some((e) => e.cat === "qnx.ipc" && e.ph === "s"));
  assert.ok(pf.traceEvents.some((e) => e.cat === "qnx.inversion"));
});

test("computes safe tracelogger /dev/shmem plan and flags high probe effect", () => {
  const safe = computeTraceloggerPlan({ ramMb: 512, cpuCount: 4, wideMode: false, captureAllClasses: false });
  assert.equal(safe.probeRisk, "LOW_SAFE");
  assert.ok(safe.command.includes("-F 1 -F 2"));
  const risky = computeTraceloggerPlan({ ramMb: 256, cpuCount: 8, wideMode: true, captureAllClasses: true });
  assert.equal(risky.probeRisk, "HIGH_PROBE_EFFECT");
});

test("flags deprecated QNX 7.x io-pkt and synthesizes least-privilege secpol.cfg", () => {
  const legacyAudit = auditQnxBuildfile("procnto-smp-instr\nio-pkt-v6-hc &\nslogger &\n");
  assert.equal(legacyAudit.findings.find((f) => f.id === "QNX-BF-09").passed, false);
  assert.equal(legacyAudit.findings.find((f) => f.id === "QNX-BF-10").passed, false);
  const report = analyzeTrace(SAMPLE_TRACES.automotive_adas_inversion.content);
  const cfg = generateSecpolPolicy(report.threads, report.ipcSamples);
  assert.ok(cfg.includes("PROCMGR_AID_MEM_LOCK"));
  assert.ok(cfg.includes("channel connect;"));
});

test("NDA trace sanitizer redacts proprietary identifiers while preserving exact analysis parity", () => {
  const raw = SAMPLE_TRACES.automotive_adas_inversion.content;
  const orig = analyzeTrace(raw, { deadlineBudgetUs: 250 });
  const sanitized = sanitizeQnxTrace(raw);

  assert.ok(sanitized.redactionCount > 5);
  assert.equal(sanitized.sanitizedText.includes("adas_aeb_ctrl"), false);
  assert.equal(sanitized.sanitizedText.includes("telemetry_tx"), false);
  assert.equal(sanitized.sanitizedText.includes("g_can_bus_lock"), false);
  assert.ok(sanitized.sanitizedText.includes("PROC_01"));
  assert.ok(sanitized.sanitizedText.includes("MUTEX_01"));

  const post = analyzeTrace(sanitized.sanitizedText, { deadlineBudgetUs: 250 });
  assert.equal(post.verdict, orig.verdict);
  assert.equal(post.determinismScore, orig.determinismScore);
  assert.equal(post.inversions.length, orig.inversions.length);
  assert.equal(post.inversions[0].durationUs, orig.inversions[0].durationUs);
  assert.equal(post.ipcStats.p99Us, orig.ipcStats.p99Us);
  assert.equal(post.rta.allSchedulable, orig.rta.allSchedulable);
});

test("NDA buildfile sanitizer redacts proprietary banners and binaries while preserving audit score", () => {
  const bf = fs.readFileSync(path.resolve("target/qnx8/qnx8-qemu.build"), "utf-8");
  const origAudit = auditQnxBuildfile(bf);
  const sanitized = sanitizeQnxBuildfile(bf);

  assert.ok(sanitized.redactionCount > 0);
  assert.equal(sanitized.sanitizedText.includes("ipc_workload"), false);
  assert.ok(sanitized.sanitizedText.includes("APP_BIN_01"));

  const postAudit = auditQnxBuildfile(sanitized.sanitizedText);
  assert.equal(postAudit.score, origAudit.score);
  assert.equal(postAudit.passCount, origAudit.passCount);
  assert.equal(postAudit.apsBudgetTotalPct, origAudit.apsBudgetTotalPct);
});

test("attaches ISO 26262 and IEC 62304 functional safety compliance tags to buildfile and trace audits", () => {
  const bf = fs.readFileSync(path.resolve("target/qnx8/qnx8-qemu.build"), "utf-8");
  const audit = auditQnxBuildfile(bf);
  for (const finding of audit.findings) {
    assert.ok(Array.isArray(finding.safetyStandards) && finding.safetyStandards.length > 0);
    assert.ok(finding.asilImpact);
  }
  const report = analyzeTrace(SAMPLE_TRACES.automotive_adas_inversion.content, { deadlineBudgetUs: 250 });
  assert.equal(report.safetyCompliance.readyForCertification, false);
  assert.ok(report.safetyCompliance.blockingClauses.some((c) => c.includes("ISO 26262-6")));
  assert.ok(report.inversions[0].safetyStandards.some((s) => s.includes("ISO 26262-6")));
});

test("generates clean executive HTML audit report with RTA table, C11 patch, and zero em/en-dashes", () => {
  const report = analyzeTrace(SAMPLE_TRACES.automotive_adas_inversion.content, { deadlineBudgetUs: 250 });
  const bf = fs.readFileSync(path.resolve("target/qnx8/qnx8-qemu.build"), "utf-8");
  const buildAudit = auditQnxBuildfile(bf);
  const html = generateExecutiveAuditHtml({
    report,
    buildAudit,
    sourceLabel: "ADAS Trace",
    clientName: "Tier-1 OEM Pilot",
    sanitized: true,
    integritySha256: "abcdef1234567890abcdef1234567890",
  });

  assert.ok(html.includes("DEADLINE_VIOLATION"));
  assert.ok(html.includes("PTHREAD_PRIO_INHERIT"));
  assert.ok(html.includes("ISO 26262-6"));
  assert.ok(html.includes("NDA Sanitized Trace"));
  assert.ok(html.includes("Tier-1 OEM Pilot"));
  assert.equal(/[\u2013\u2014]/.test(html), false);
});

test("security: escapes XSS / HTML payloads in exported audit report and enforces default-src none CSP", () => {
  const hostileTrace = [
    "t:000010us CPU:00 CLASS:SYNC EVENT:MUTEX_LOCK pid:1 tid:1 prio:10 proc:<script>alert(1)</script> part:P1 mutex:m\"><img/src=x/onerror=alert(1)> dur:10",
    "t:000020us CPU:01 CLASS:SYNC EVENT:MUTEX_WAIT pid:2 tid:1 prio:60 proc:victim_task part:P1 mutex:m\"><img/src=x/onerror=alert(1)> dur:300",
    "t:000030us CPU:00 CLASS:THREAD EVENT:PREEMPT_MED pid:3 tid:1 prio:35 proc:med_task part:P2 dur:290",
  ].join("\n");
  const report = analyzeTrace(hostileTrace, { deadlineBudgetUs: 250 });
  const html = generateExecutiveAuditHtml({
    report,
    sourceLabel: "\"><script>evil()</script>",
    clientName: "<img src=x onerror=alert(2)>",
    sanitized: false,
  });

  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes("script-src 'none'"));
  assert.equal(html.includes("<script>alert(1)</script>"), false);
  assert.equal(html.includes("<script>evil()</script>"), false);
  assert.equal(html.includes("<img src=x onerror=alert(2)>"), false);
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});

test("security: NDA sanitizer resists quadratic ReDoS / CPU exhaustion on 1,500 unique identifiers", () => {
  const lines = [];
  for (let i = 0; i < 1500; i++) {
    lines.push(
      `t:${String(i * 10).padStart(6, "0")}us CPU:${i % 4} CLASS:THREAD EVENT:THRUNNING pid:${1000 + i} tid:1 prio:20 proc:secret_proc_${i} part:part_${i % 10} dur:8 detail:running secret_proc_${i}`
    );
  }
  const t0 = performance.now();
  const res = sanitizeQnxTrace(lines.join("\n"));
  const elapsedMs = performance.now() - t0;

  assert.ok(res.redactionCount >= 1500);
  assert.equal(res.sanitizedText.includes("secret_proc_1499"), false);
  assert.ok(elapsedMs < 1000, `Expected <1000ms, got ${elapsedMs.toFixed(1)}ms`);
});
