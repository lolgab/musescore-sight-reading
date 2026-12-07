// End-to-end smoke test against a real MuseScore Studio 4.7+ binary.
// Runs the score writer headlessly through `--extension`, exports MusicXML
// and checks that the score holds exactly the generated exercise.
//
//   MSCORE=/path/to/mscore node --test tests/musescore/smoke.mjs
//
// Env: MSCORE (binary), MSCORE_PLUGINS_DIR (defaults to ~/Documents/MuseScore4/Plugins).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const MSCORE = process.env.MSCORE || "/Applications/MuseScore 4.app/Contents/MacOS/mscore";
const PLUGINS = process.env.MSCORE_PLUGINS_DIR || path.join(os.homedir(), "Documents/MuseScore4/Plugins");
const PLUGIN_DIR = path.join(PLUGINS, "SrtSmokeTest");
const URI = "musescore://extensions/v1/srtsmoketest/smoketest.qml";
const TMP = os.tmpdir();

const available = fs.existsSync(MSCORE);
if (process.env.MSCORE && !available) throw new Error(`MSCORE=${MSCORE} does not exist`);

function install() {
  fs.rmSync(PLUGIN_DIR, { recursive: true, force: true });
  fs.mkdirSync(PLUGIN_DIR, { recursive: true });
  fs.cpSync(path.join(root, "src/SightReadingTrainer/lib"), path.join(PLUGIN_DIR, "lib"), { recursive: true });
  fs.copyFileSync(path.join(here, "SmokeTest.qml"), path.join(PLUGIN_DIR, "SmokeTest.qml"));
  fs.cpSync(path.join(root, "src/SightReadingTrainer/ui"), path.join(PLUGIN_DIR, "ui"), { recursive: true });
  fs.copyFileSync(path.join(root, "src/SightReadingTrainer/SightReadingTrainer.qml"), path.join(PLUGIN_DIR, "SightReadingTrainer.qml"));
}

function runScenario(name, runs, extra = {}) {
  const scenarioPath = path.join(TMP, "srt-smoke-scenario.json");
  const resultPath = path.join(PLUGIN_DIR, "result.json");
  fs.writeFileSync(scenarioPath, JSON.stringify({ runs, ...extra }));
  fs.rmSync(resultPath, { force: true });
  const out = path.join(TMP, `srt-smoke-${name}.musicxml`);
  fs.rmSync(out, { force: true });
  const proc = spawnSync(MSCORE, ["-o", out, path.join(here, "fixtures/grand-staff.mscx"), "--extension", URI], {
    encoding: "utf8",
    timeout: 120000,
    env: process.platform === "linux" ? { QT_QPA_PLATFORM: "offscreen", MU_QT_QPA_PLATFORM: "offscreen", ...process.env } : process.env,
  });
  assert.ok(fs.existsSync(resultPath), `plugin wrote no result (exit ${proc.status})\n${proc.stderr}`);
  const result = JSON.parse(fs.readFileSync(resultPath, "utf8"));
  assert.equal(result.error, undefined, result.error);
  assert.ok(result.ok);
  assert.ok(fs.existsSync(out), "MusicXML exported");
  return { result, xml: fs.readFileSync(out, "utf8") };
}

// --- tiny MusicXML reader ---------------------------------------------------
const STEP_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const LETTERS = "CDEFGAB";

function parseMusicXml(xml) {
  const parts = [];
  for (const pm of xml.matchAll(/<part id="([^"]+)">([\s\S]*?)<\/part>/g)) {
    const body = pm[2];
    const part = { id: pm[1], measures: 0, staves: {}, fifths: [], clefs: [], beats: null, beatType: null, colors: [] };
    part.measures = (body.match(/<measure\b/g) || []).length;
    for (const f of body.matchAll(/<fifths>(-?\d+)<\/fifths>/g)) part.fifths.push(+f[1]);
    for (const c of body.matchAll(/<clef(?: number="(\d)")?>\s*<sign>(\w)<\/sign>\s*<line>(\d)<\/line>/g)) part.clefs.push({ staff: +(c[1] || 1), sign: c[2], line: +c[3] });
    const b = body.match(/<beats>(\d+)<\/beats>\s*<beat-type>(\d+)<\/beat-type>/);
    if (b) [part.beats, part.beatType] = [+b[1], +b[2]];
    for (const nm of body.matchAll(/<note\b[^>]*>([\s\S]*?)<\/note>/g)) {
      const n = nm[1];
      const staff = +(n.match(/<staff>(\d)<\/staff>/)?.[1] || 1);
      const events = (part.staves[staff] ||= []);
      const color = nm[0].match(/color="(#[0-9A-Fa-f]+)"/)?.[1];
      if (/<rest\b/.test(n)) {
        events.push({ rest: true, notes: [] });
        continue;
      }
      const step = n.match(/<step>([A-G])<\/step>/)[1];
      const alter = +(n.match(/<alter>(-?\d+)<\/alter>/)?.[1] || 0);
      const octave = +n.match(/<octave>(-?\d+)<\/octave>/)[1];
      const note = { pitch: 12 * (octave + 1) + STEP_SEMI[step] + alter, step: octave * 7 + LETTERS.indexOf(step), alter, color };
      if (/<chord\/>/.test(n)) events[events.length - 1].notes.push(note);
      else events.push({ rest: false, notes: [note] });
    }
    parts.push(part);
  }
  return parts;
}

function assertStaffMatches(actualEvents, expectedEvents, label) {
  assert.equal(actualEvents.length, expectedEvents.length, `${label}: event count`);
  expectedEvents.forEach((exp, i) => {
    const act = actualEvents[i];
    assert.equal(act.rest, exp.rest, `${label}[${i}] rest`);
    const ap = act.notes.map((n) => `${n.pitch}/${n.step}/${n.alter}`).sort();
    const ep = exp.notes.map((n) => `${n.pitch}/${n.step}/${n.alter}`).sort();
    assert.deepEqual(ap, ep, `${label}[${i}] pitches and spelling`);
  });
}

const CLEF_SIGN = { treble: ["G", 2], bass: ["F", 4], alto: ["C", 3], tenor: ["C", 4] };

test("MuseScore smoke tests", { skip: !available && `mscore not found at ${MSCORE}` }, async (t) => {
  install();
  t.after(() => fs.rmSync(PLUGIN_DIR, { recursive: true, force: true }));

  const scenarios = [
    { name: "treble", runs: [{ level: 4, seed: 3 }] },
    { name: "bass-after-grand", runs: [{ level: 14, seed: 5 }, { level: 5, seed: 6 }] },
    { name: "grand-with-answer", runs: [{ level: 17, seed: 7, answerStaff: true }] },
    { name: "minor-key-6-8", runs: [{ opts: { timeSig: "6/8", keyFifths: -2, minor: true, durations: ["2.", "4.", "4", "8"], measures: 6, staves: [{ clef: "treble", low: 30, high: 38 }] }, seed: 9 }] },
    { name: "alto-accidentals", runs: [{ level: 23, seed: 11, answerStaff: true }, { opts: { accidentalRate: 0.4, keyFifths: 3, chordRate: 0.3, staves: [{ clef: "alto", low: 24, high: 32 }], durations: ["2", "4", "8"], measures: 4 }, seed: 12, answerStaff: true }] },
    { name: "tenor", runs: [{ level: 24, seed: 13 }] },
    { name: "transitions", runs: [{ level: 14, seed: 1, answerStaff: true }, { level: 4, seed: 2, answerStaff: true }, { level: 17, seed: 3 }, { level: 5, seed: 4, answerStaff: true }, { level: 7, seed: 5, answerStaff: true }] },
    { name: "flash", runs: [{ level: 0, seed: 1 }, { flash: { clef: "bass", fifths: -1, note: { pitch: 46, tpc: 12, step: 20, alter: -1 } } }] },
  ];

  for (const sc of scenarios) {
    await t.test(sc.name, () => {
      const { result, xml } = runScenario(sc.name, sc.runs);
      const parts = parseMusicXml(xml);
      const last = sc.runs[sc.runs.length - 1];
      if (last.flash) {
        assert.equal(parts.length, 1);
        assert.equal(parts[0].measures, 1);
        assert.deepEqual(parts[0].fifths, [last.flash.fifths]);
        const ev = parts[0].staves[1];
        assert.equal(ev.length, 1);
        assert.equal(ev[0].notes[0].pitch, last.flash.note.pitch);
        assert.equal(ev[0].notes[0].alter, -1);
        return;
      }
      const ex = result.exercise;
      assert.equal(parts.length, last.answerStaff ? 2 : 1, "part count");
      const main = parts[0];
      assert.equal(main.measures, ex.measures, "measure count");
      assert.equal(main.beats, ex.timeSig.num);
      assert.equal(main.beatType, ex.timeSig.den);
      assert.ok(main.fifths.every((f) => f === ex.keyFifths), `key ${main.fifths} vs ${ex.keyFifths}`);
      ex.staves.forEach((st, s) => {
        const clefs = main.clefs.filter((c) => c.staff === s + 1);
        const [sign, line] = CLEF_SIGN[st.clef];
        assert.ok(clefs.length > 0, `clef on staff ${s + 1}`);
        assert.equal(clefs[clefs.length - 1].sign, sign, `clef sign staff ${s + 1}`);
        assert.equal(clefs[clefs.length - 1].line, line, `clef line staff ${s + 1}`);
        assertStaffMatches(main.staves[s + 1], st.events, `${sc.name} staff ${s + 1}`);
      });
      if (last.answerStaff) {
        const answer = parts[1];
        assert.ok(Object.values(answer.staves).flat().every((e) => e.rest), "answer staff empty");
        assert.equal(Object.keys(answer.staves).length, 1, "answer part has one staff");
      }
      // first onset coloured green
      const firstColored = Object.values(main.staves).flat().find((e) => !e.rest).notes[0];
      assert.equal(firstColored.color?.toLowerCase(), "#1a9e3f", "colour applied");
      assert.equal(result.isPractice, true);
    });
  }
});

test("MuseScore plugin UI flows", { skip: !available && `mscore not found at ${MSCORE}` }, async (t) => {
  install();
  t.after(() => fs.rmSync(PLUGIN_DIR, { recursive: true, force: true }));
  const { result } = runScenario("ui", [], { ui: true });
  assert.equal(result.componentStatus, 1, result.componentError);
  assert.ok(result.hasScore, "plugin sees curScore");
  assert.equal(result.afterNew.mode, "waiting");
  assert.ok(result.afterNew.answerStaff >= 1);
  const [wrong, ...right] = result.played;
  assert.ok(wrong.wrong && wrong.index === 0 && wrong.status.startsWith("\u2717"), "wrong note detected, retry");
  right.forEach((p, i) => assert.equal(p.index, i + 1, `note ${i} accepted`));
  assert.equal(right.length, result.afterNew.onsets);
  assert.equal(result.afterPlay.mode, "idle", "exercise finished");
  assert.equal(result.afterPlay.sessions, 1, "session recorded");
  assert.match(result.afterPlay.result, /Accuracy/);
  assert.equal(result.flashStart.mode, "flash");
  assert.deepEqual([result.flashAfterRight.correct, result.flashAfterRight.total], [1, 1]);
  assert.deepEqual([result.flashAfterWrong.correct, result.flashAfterWrong.total], [1, 2]);
  assert.match(result.flashResult, /1\/2 correct/);
});
