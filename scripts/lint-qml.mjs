// Runs qmllint on the plugin and fails only on critical problems (syntax
// errors, broken JavaScript). MuseScore's own QML modules are not available
// outside the app, so import/type warnings are expected and only printed.
//
// Usage: node scripts/lint-qml.mjs [path/to/qmllint]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pluginDir = path.join(root, "src/SightReadingTrainer");
const qmllint = process.argv[2] || process.env.QMLLINT || "qmllint";

const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (/\.(qml|js)$/.test(entry.name)) files.push(p);
  }
})(pluginDir);

const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "qmllint-")), "report.json");
const run = spawnSync(qmllint, ["--json", out, ...files], { encoding: "utf8" });
if (run.error) {
  console.error(`cannot run ${qmllint}: ${run.error.message}`);
  process.exit(2);
}

const report = JSON.parse(fs.readFileSync(out, "utf8"));
let critical = 0;
for (const file of report.files || []) {
  for (const w of file.warnings || []) {
    const where = `${path.relative(root, file.filename)}:${w.line ?? "?"}:${w.column ?? "?"}`;
    if (w.type === "critical" || w.id === "syntax" || /shadows final member/.test(w.message || "")) {
      critical++;
      console.error(`ERROR ${where} ${w.message}`);
    } else if (process.env.VERBOSE) {
      console.log(`${w.type} ${where} ${w.message}`);
    }
  }
}
console.log(`qmllint: ${files.length} files, ${critical} critical problems`);
process.exit(critical ? 1 : 0);
