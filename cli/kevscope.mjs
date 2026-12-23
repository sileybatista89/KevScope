#!/usr/bin/env node
/**
 * KevScope CLI for QNX Neutrino RTOS 8.0 CI/CD Pipelines & Commercial Audits
 * Commands:
 *   kevscope analyze <trace.txt|capture.kev> [--budget-us 250] [--json]
 *   kevscope analyze --sample <automotive_adas_inversion|medical_infusion_ipc_jitter|robotics_arm_certified_clean>
 *   kevscope lint-buildfile <path/to/qnx8.build> [--json]
 *   kevscope sanitize <trace.txt|qnx8.build> [--type trace|buildfile] [--out <file>] [--map <mapping.json>]
 *   kevscope report <trace.txt|--sample id> [--buildfile <qnx8.build>] [--budget-us 250] [--client "Name"] [--sanitize] [--out <report.html|report.pdf>]
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";
import { spawnSync } from "child_process";
import { pathToFileURL } from "url";
import {
  analyzeTrace,
  auditQnxBuildfile,
  parseKevBinaryHeader,
  sanitizeQnxTrace,
  sanitizeQnxBuildfile,
  generateExecutiveAuditHtml,
} from "../core/qnxTraceAnalyzer.mjs";
import { SAMPLE_TRACES } from "../core/sampleTraces.mjs";

const args = process.argv.slice(2);
const cmd = args[0] || "help";
const asJson = args.includes("--json");

function getFlag(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
}

const ALLOWED_BROWSER_BASENAMES = new Set([
  "chrome.exe",
  "msedge.exe",
  "google-chrome",
  "chromium",
  "chromium-browser",
  "google chrome",
]);

function findHeadlessBrowser() {
  const envBrowser = process.env.KEVSCOPE_CHROME_PATH;
  const safeEnvBrowser =
    envBrowser && ALLOWED_BROWSER_BASENAMES.has(path.basename(envBrowser).toLowerCase())
      ? envBrowser
      : null;
  const candidates = [
    safeEnvBrowser,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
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
    console.log(`Safety Gate:       ${report.safetyCompliance.readyForCertification ? "CERTIFICATION READY" : "BLOCKED"} (${report.safetyCompliance.standards.join(", ")})`);
    if (report.inversions.length > 0) {
      console.log(`\n[CRITICAL] Priority Inversion Chains Detected:`);
      for (const inv of report.inversions) {
        console.log(
          `  - ${inv.id} [${inv.asilImpact} | ${(inv.safetyStandards || []).join(", ")}]: ${inv.victim.proc} [prio ${inv.victim.prio}] blocked ${inv.durationUs}us on ${inv.mutex} (held by ${inv.holder.proc} [prio ${inv.holder.prio}], preempted by ${inv.preemptor.proc} [prio ${inv.preemptor.prio}])`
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
      const stds = (f.safetyStandards || []).join(", ");
      console.log(`  [${f.severity} | ${f.asilImpact}] ${f.id} ${f.rule} (${stds}): ${f.detail}`);
    }
  }
  process.exit(audit.findings.some((f) => f.severity === "CRITICAL") ? 1 : 0);
}

if (cmd === "sanitize") {
  const sampleId = getFlag("--sample", "");
  const outPath = getFlag("--out", "");
  const mapPath = getFlag("--map", "");
  let mode = getFlag("--type", "");
  let rawText = "";
  let sourceLabel = "";

  if (sampleId && SAMPLE_TRACES[sampleId]) {
    rawText = SAMPLE_TRACES[sampleId].content;
    sourceLabel = `sample:${sampleId}`;
    mode = mode || "trace";
  } else {
    const filePath = args[1];
    if (!filePath || filePath.startsWith("--")) {
      console.error("Usage: kevscope sanitize <trace.txt|qnx8.build> [--type trace|buildfile] [--out <file>] [--map <mapping.json>]");
      process.exit(2);
    }
    const resolved = path.resolve(filePath);
    rawText = fs.readFileSync(resolved, "utf-8");
    sourceLabel = resolved;
    if (!mode) {
      mode = resolved.toLowerCase().endsWith(".build") ? "buildfile" : "trace";
    }
  }

  const result = mode === "buildfile" ? sanitizeQnxBuildfile(rawText) : sanitizeQnxTrace(rawText);

  if (mapPath) {
    fs.mkdirSync(path.dirname(path.resolve(mapPath)), { recursive: true });
    fs.writeFileSync(path.resolve(mapPath), JSON.stringify({ source: sourceLabel, type: mode, mapping: result.mapping }, null, 2), "utf-8");
  }

  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(path.resolve(outPath), result.sanitizedText, "utf-8");
  }

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          source: sourceLabel,
          type: mode,
          redactionCount: result.redactionCount,
          outPath: outPath ? path.resolve(outPath) : null,
          mapPath: mapPath ? path.resolve(mapPath) : null,
          mapping: result.mapping,
        },
        null,
        2
      )
    );
  } else if (!outPath) {
    console.log(result.sanitizedText);
  } else {
    console.log(`[KevScope] NDA Sanitization Complete (${mode})`);
    console.log(`  Redactions:     ${result.redactionCount}`);
    console.log(`  Sanitized File: ${path.resolve(outPath)}`);
    if (mapPath) console.log(`  Local NDA Map:  ${path.resolve(mapPath)} (keep strictly internal)`);
  }
  process.exit(0);
}

if (cmd === "report") {
  const sampleId = getFlag("--sample", "");
  const buildfilePath = getFlag("--buildfile", "");
  const budgetUs = Number(getFlag("--budget-us", "250"));
  const clientName = getFlag("--client", "Confidential Engineering Team");
  const outPath = getFlag("--out", "kevscope-audit-report.html");
  const shouldSanitize = args.includes("--sanitize");

  let rawText = "";
  let sourceLabel = "";

  if (sampleId && SAMPLE_TRACES[sampleId]) {
    rawText = SAMPLE_TRACES[sampleId].content;
    sourceLabel = `QNX 8.0 Sample (${sampleId})`;
  } else {
    const filePath = args[1];
    if (!filePath || filePath.startsWith("--")) {
      console.error("Usage: kevscope report <trace.txt|--sample id> [--buildfile <qnx8.build>] [--budget-us 250] [--client \"Name\"] [--sanitize] [--out <report.html|report.pdf>]");
      process.exit(2);
    }
    const resolved = path.resolve(filePath);
    rawText = fs.readFileSync(resolved, "utf-8");
    sourceLabel = path.basename(resolved);
  }

  if (shouldSanitize) {
    rawText = sanitizeQnxTrace(rawText).sanitizedText;
  }

  const report = analyzeTrace(rawText, { deadlineBudgetUs: budgetUs });
  let buildAudit = null;
  if (buildfilePath) {
    let bfText = fs.readFileSync(path.resolve(buildfilePath), "utf-8");
    if (shouldSanitize) bfText = sanitizeQnxBuildfile(bfText).sanitizedText;
    buildAudit = auditQnxBuildfile(bfText);
  }

  const integritySha256 = crypto
    .createHash("sha256")
    .update(JSON.stringify({ sourceLabel, verdict: report.verdict, score: report.determinismScore, inversions: report.inversions.length, buildScore: buildAudit?.score ?? null }))
    .digest("hex");

  const html = generateExecutiveAuditHtml({
    report,
    buildAudit,
    sourceLabel,
    clientName,
    sanitized: shouldSanitize,
    integritySha256,
  });

  const resolvedOut = path.resolve(outPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });

  if (resolvedOut.toLowerCase().endsWith(".pdf")) {
    const nonce = crypto.randomBytes(6).toString("hex");
    const tmpHtml = resolvedOut.replace(/\.pdf$/i, `.${nonce}.tmp.html`);
    fs.writeFileSync(tmpHtml, html, { encoding: "utf-8", flag: "wx" });
    const browser = findHeadlessBrowser();
    if (browser) {
      const res = spawnSync(
        browser,
        ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--disable-extensions", `--print-to-pdf=${resolvedOut}`, pathToFileURL(tmpHtml).href],
        { stdio: "pipe", shell: false, timeout: 30000 }
      );
      if (res.status === 0 && fs.existsSync(resolvedOut)) {
        fs.unlinkSync(tmpHtml);
        console.log(`[KevScope] Executive PDF Audit Report Generated: ${resolvedOut}`);
        console.log(`  Verdict: ${report.verdict} (${report.determinismScore}/100) | SHA-256: ${integritySha256.slice(0, 16)}...`);
        process.exit(0);
      }
    }
    console.log(`[KevScope] Headless Chrome/Edge not available; saved print-ready HTML instead: ${tmpHtml}`);
    process.exit(0);
  } else {
    fs.writeFileSync(resolvedOut, html, "utf-8");
    console.log(`[KevScope] Executive HTML Audit Report Generated: ${resolvedOut}`);
    console.log(`  Verdict: ${report.verdict} (${report.determinismScore}/100) | SHA-256: ${integritySha256.slice(0, 16)}...`);
    process.exit(0);
  }
}

console.log(`KevScope CLI v1.1.0 (QNX Neutrino RTOS 8.0 Host Tool)
Commands:
  node cli/kevscope.mjs analyze <trace.txt|capture.kev> [--budget-us 250] [--json]
  node cli/kevscope.mjs analyze --sample automotive_adas_inversion
  node cli/kevscope.mjs lint-buildfile target/qnx8/qnx8-qemu.build [--json]
  node cli/kevscope.mjs sanitize <trace.txt|qnx8.build> [--out clean.txt] [--map nda-map.json]
  node cli/kevscope.mjs report --sample automotive_adas_inversion --buildfile target/qnx8/qnx8-qemu.build --sanitize --out audit-report.pdf`);
