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
