import test from "node:test";
import assert from "node:assert/strict";
import { loadQmlJs, seededMath } from "./qmljs-loader.mjs";

const Theory = loadQmlJs("theory.js");
const Gen = loadQmlJs("generator.js");
const Levels = loadQmlJs("levels.js");
const Stats = loadQmlJs("stats.js");
const Checker = loadQmlJs("checker.js");
const Presets = loadQmlJs("presets.js");
const Instruments = loadQmlJs("instruments.js");

test("theory: midi pitch and tpc", () => {
  assert.equal(Theory.midiPitch(28, 0), 60); // C4
  assert.equal(Theory.midiPitch(33, 0), 69); // A4
  assert.equal(Theory.midiPitch(31, 1), 66); // F#4
  assert.equal(Theory.tpc(0, 0), 14); // C
  assert.equal(Theory.tpc(3, 1), 20); // F#
  assert.equal(Theory.tpc(6, -1), 12); // Bb
});

test("theory: tpc round trip and spelling across octave boundary", () => {
  for (let t = 6; t <= 26; t++) {
    const { letter, alter } = Theory.fromTpc(t);
    assert.equal(Theory.tpc(letter, alter), t);
  }
  const bSharp3 = Theory.parseNote("B#3");
  assert.equal(Theory.midiPitch(bSharp3.step, bSharp3.alter), 60);
  assert.equal(Theory.stepFromPitchTpc(60, Theory.tpc(6, 1)), bSharp3.step);
  const cFlat4 = Theory.parseNote("Cb4");
  assert.equal(Theory.stepFromPitchTpc(59, Theory.tpc(0, -1)), cFlat4.step);
});

test("theory: key signatures", () => {
  assert.equal(Theory.keyAlter(1, 3), 1); // F# in G major
  assert.equal(Theory.keyAlter(1, 0), 0);
  assert.equal(Theory.keyAlter(-2, 2), -1); // Eb in Bb major
  assert.equal(Theory.keyAlter(-1, 2), 0);
  assert.equal(Theory.keyName(0, false), "C major");
  assert.equal(Theory.keyName(-3, true), "C minor");
});

test("theory: names and ledger lines", () => {
  assert.equal(Theory.noteName(28, 0, "english", true), "C4");
  assert.equal(Theory.noteName(34, 0, "solfege", false), "Si");
  assert.equal(Theory.noteName(34, -1, "german", false), "B");
  assert.equal(Theory.noteName(34, 0, "german", false), "H");
  assert.equal(Theory.ledgerLines(28, "treble"), 1); // middle C
  assert.equal(Theory.ledgerLines(34, "treble"), 0);
  assert.equal(Theory.ledgerLines(40, "treble"), 1); // A5
  assert.equal(Theory.ledgerLines(28, "bass"), 1);
});

function measureTicks(staff, exercise) {
  const sums = new Map();
  for (const ev of staff.events) sums.set(ev.measure, (sums.get(ev.measure) || 0) + ev.ticks);
  for (const [m, t] of sums) assert.equal(t, exercise.measureTicks, `measure ${m}`);
  assert.equal(sums.size, exercise.measures);
}

test("generator: every level fills every measure exactly and stays in range", () => {
  for (let level = 0; level < Levels.count(); level++) {
    for (let seed = 1; seed <= 25; seed++) {
      const opts = Levels.get(level).opts;
      const ex = Gen.generate(opts, seededMath(seed * 97 + level));
      assert.equal(ex.staves.length, opts.staves.length);
      ex.staves.forEach((staff, i) => {
        measureTicks(staff, ex);
        const range = opts.staves[i];
        for (const ev of staff.events) {
          for (const n of ev.notes) {
            assert.ok(n.step >= range.low && n.step <= range.high, `level ${level} step ${n.step}`);
            assert.equal(n.pitch, Theory.midiPitch(n.step, n.alter));
          }
        }
        const first = staff.events[0];
        assert.equal(first.rest, false, "exercise starts with a note");
      });
    }
  }
});

test("generator: all time signatures and duration mixes fill measures", () => {
  const sets = [["1"], ["2"], ["4"], ["8"], ["16"], ["2.", "4"], ["4.", "8"], ["8.", "16"], ["2", "4", "8", "16", "4.", "8."]];
  for (const ts of Gen.TIME_SIGNATURES) {
    for (const durations of sets) {
      for (const syncopation of [false, true]) {
        const ex = Gen.generate({ timeSig: ts, durations, syncopation, measures: 4 }, seededMath(7));
        measureTicks(ex.staves[0], ex);
      }
    }
  }
});

test("generator: respects max interval", () => {
  const ex = Gen.generate({ maxInterval: 2, restRate: 0, durations: ["4"], measures: 16, staves: [{ clef: "treble", low: 28, high: 40 }] }, seededMath(3));
  const steps = ex.staves[0].events.map((e) => e.notes[0].step);
  for (let i = 1; i < steps.length; i++) assert.ok(Math.abs(steps[i] - steps[i - 1]) <= 2);
});

test("generator: key signature spelling", () => {
  const ex = Gen.generate({ keyFifths: 2, durations: ["4"], restRate: 0, measures: 8 }, seededMath(11));
  for (const ev of ex.staves[0].events) {
    for (const n of ev.notes) {
      const letter = Theory.letterOf(n.step);
      assert.equal(n.alter, letter === 3 || letter === 0 ? 1 : 0, "F# and C# in D major");
    }
  }
});

test("generator: five-finger position", () => {
  const ex = Gen.generate({ fiveFinger: true, keyFifths: 1, durations: ["4"], measures: 8, staves: [{ clef: "treble", low: 26, high: 40 }] }, seededMath(5));
  const steps = new Set(ex.staves[0].events.flatMap((e) => e.notes.map((n) => n.step)));
  const min = Math.min(...steps);
  assert.ok(Math.max(...steps) - min <= 4);
});

test("generator: flash note honours weights", () => {
  const staff = { clef: "treble", low: 30, high: 31 };
  const rand = seededMath(9);
  let high = 0;
  for (let i = 0; i < 200; i++) {
    const n = Gen.flashNote(staff, {}, rand, (step) => (step === 31 ? 9 : 1));
    if (n.step === 31) high++;
  }
  assert.ok(high > 150, `weighted pick favoured: ${high}`);
});

test("levels: recommendation", () => {
  assert.equal(Levels.recommend(2, [0.95, 0.92, 1]).action, "advance");
  assert.equal(Levels.recommend(2, [0.95, 0.5, 1]).action, "stay");
  assert.equal(Levels.recommend(2, [0.5, 0.4]).action, "back");
  assert.equal(Levels.recommend(0, [0.5, 0.4]).action, "stay");
});

test("stats: answers, weights, streak", () => {
  const s = Stats.empty();
  for (let i = 0; i < 10; i++) Stats.recordAnswer(s, "treble:E4", i < 5, 1000, "G4");
  for (let i = 0; i < 10; i++) Stats.recordAnswer(s, "treble:F4", true, 1000);
  assert.ok(Stats.weight(s, "treble:E4") > Stats.weight(s, "treble:F4"));
  assert.equal(Stats.topConfusion(s, "treble:E4"), "G4");
  assert.equal(Stats.weakest(s, 1)[0].key, "treble:E4");

  const day = (d) => new Date(2026, 0, d, 12);
  Stats.recordSession(s, { mode: "flash", level: 0, correct: 5, total: 10, ms: 60000 }, day(1));
  Stats.recordSession(s, { mode: "flash", level: 0, correct: 8, total: 10, ms: 60000 }, day(2));
  assert.equal(Stats.streak(s, day(2)), 2);
  assert.equal(Stats.streak(s, day(3)), 2, "today not yet practised keeps streak");
  assert.equal(Stats.streak(s, day(4)), 0);
  assert.deepEqual([...Stats.recentAccuracies(s, "flash", 0)], [0.5, 0.8]);
  const round = Stats.parse(Stats.serialize(s));
  assert.equal(round.sessions.length, 2);
  assert.equal(Stats.parse("not json").version, 1);
});

test("checker: chords and wait-mode session", () => {
  assert.equal(Checker.compareChord([60, 64], [64, 60]).correct, true);
  assert.equal(Checker.compareChord([60], [72], true).correct, true);
  assert.equal(Checker.compareChord([60], [72], false).correct, false);
  assert.equal(Checker.isPartialChord([60, 64], [60]), true);

  const seq = [{ notes: [{ pitch: 60 }] }, { notes: [{ pitch: 62 }, { pitch: 65 }] }];
  const s = Checker.newSession(seq, { now: 1000 });
  assert.equal(Checker.play(s, [61], 1500).status, "wrong");
  assert.equal(s.index, 0, "retry on error");
  assert.equal(Checker.play(s, [60], 2000).status, "correct");
  assert.equal(Checker.play(s, [62], 2500).status, "partial");
  assert.equal(Checker.play(s, [62, 65], 3000).status, "correct");
  assert.equal(s.finished, true);
  const sum = Checker.summary(s);
  assert.equal(sum.correct, 1);
  assert.equal(sum.total, 2);
  assert.equal(sum.mistakes, 1);

  const noRetry = Checker.newSession(seq, { retryOnError: false });
  Checker.play(noRetry, [61]);
  assert.equal(noRetry.index, 1);
});

test("generator: onsets merge staves by tick", () => {
  const ex = Gen.generate({ staves: [{ clef: "treble", low: 30, high: 38 }, { clef: "bass", low: 18, high: 26 }], durations: ["2", "4", "8"], restRate: 0.2, measures: 4 }, seededMath(21));
  const on = Gen.onsets(ex);
  for (let i = 1; i < on.length; i++) assert.ok(on[i].tick > on[i - 1].tick);
  const total = ex.staves.reduce((acc, s) => acc + s.events.filter((e) => !e.rest).reduce((a, e) => a + e.notes.length, 0), 0);
  assert.equal(on.reduce((a, o) => a + o.notes.length, 0), total);
  for (const o of on) {
    assert.ok(o.n / o.d * 1920 <= o.gap);
    assert.ok(o.notes.every((n, i) => i === 0 || n.pitch >= o.notes[i - 1].pitch));
  }
});

test("presets: every level round-trips through the custom form", () => {
  for (const inst of ["piano", "guitar", "bass"]) for (let i = 0; i < Levels.count(inst); i++) {
    const level = Levels.get(i, inst);
    const form = Presets.fromLevel(level, inst);
    assert.equal(form.instrument, inst);
    const opts = Presets.toOptions(form);
    const want = Gen.merge(Gen.defaultOptions(), level.opts);
    assert.equal(form.tempo, level.tempo);
    for (const k of ["keyFifths", "timeSig", "measures", "maxInterval", "restRate", "accidentalRate", "chordRate", "stepwiseBias"]) {
      assert.equal(opts[k], want[k], `level ${i + 1} ${k}`);
    }
    assert.equal(!!opts.minor, !!want.minor);
    assert.equal(!!opts.syncopation, !!want.syncopation);
    assert.deepEqual(JSON.parse(JSON.stringify(opts.staves)), JSON.parse(JSON.stringify(want.staves)), `level ${i + 1} staves`);
    assert.deepEqual([...opts.durations], [...want.durations]);
    assert.deepEqual([...opts.chordIntervals], [...want.chordIntervals]);
    Gen.generate(opts, seededMath(i)); // generator accepts the result
  }
});

test("presets: form starts from the selected level and keeps its settings", () => {
  const acc = Levels.LEVELS.findIndex((l) => l.name === "Accidentals");
  const form = Presets.fromLevel(Levels.get(acc));
  assert.equal(form.accidentals, 15);
  assert.equal(form.clef, "treble");
  assert.equal(form.ledgers, 0);
  const grand = Presets.fromLevel(Levels.get(Levels.LEVELS.findIndex((l) => l.name === "Grand staff")));
  assert.equal(grand.clef, "grand");
  // C position keeps its exact five-note range until the clef/ledgers change
  const cpos = Presets.fromLevel(Levels.get(0));
  assert.equal(Presets.rangeText(cpos), "C4–G4");
  const moreLedgers = Presets.withField(cpos, "ledgers", 2);
  assert.equal(moreLedgers.staves, null);
  assert.equal(Presets.rangeText(moreLedgers), "G3–D6");
  const tweaked = Presets.withField(form, "accidentals", 30);
  assert.equal(Presets.toOptions(tweaked).accidentalRate, 0.3);
  assert.equal(form.accidentals, 15, "original untouched");
  const toggled = Presets.toggleDuration(form, "8");
  assert.ok(!toggled.durations.includes("8"));
  assert.ok(Presets.toggleDuration(toggled, "8").durations.includes("8"));
});

test("presets: saved list upsert, remove and parsing", () => {
  const form = Presets.fromLevel(Levels.get(3));
  let list = Presets.upsert([], "Mine", form);
  list = Presets.upsert(list, "Other", form);
  list = Presets.upsert(list, "Mine", Presets.withField(form, "measures", 2));
  assert.deepEqual([...list.map((p) => p.name)], ["Mine", "Other"]);
  assert.equal(Presets.find(list, "Mine").form.measures, 2);
  const parsed = Presets.parseList(JSON.stringify(list));
  assert.equal(parsed.length, 2);
  assert.deepEqual([...Presets.remove(parsed, "Mine").map((p) => p.name)], ["Other"]);
  assert.deepEqual([...Presets.parseList("garbage")], []);
  assert.equal(Presets.parseForm("", "fallback"), "fallback");
  assert.equal(Presets.parseForm(JSON.stringify(form), null).measures, form.measures);
});

test("instruments: fretboard geometry", () => {
  // E4 on guitar: open 1st string, 5th fret on the 2nd, 9th on the 3rd, 14th on the 4th
  assert.deepEqual(JSON.parse(JSON.stringify(Instruments.fretPositions("guitar", 64, 15))),
    [{ string: 1, fret: 0 }, { string: 2, fret: 5 }, { string: 3, fret: 9 }, { string: 4, fret: 14 }]);
  assert.equal(Instruments.pitchAt("bass", 4, 0), 28); // low E1
  assert.deepEqual({ ...Instruments.positionFrets(1) }, { low: 0, high: 4 });
  assert.deepEqual({ ...Instruments.positionFrets(5) }, { low: 5, high: 8 });
  const fifth = Instruments.positionStaff("guitar", 5, [1, 2, 3, 4, 5, 6]);
  assert.equal(fifth.clef, "guitar");
  assert.equal(Theory.stepToText(fifth.low), "A2");
  assert.equal(Theory.stepToText(fifth.high), "C5");
  assert.equal(Instruments.positionLabel(7), "VII");
  assert.equal(Instruments.stringsLabel("guitar", [1, 2, 3]), "strings 1–3");
});

test("instruments: guitar and bass exercises stay playable in their position", () => {
  for (const inst of ["guitar", "bass"]) {
    assert.ok(Levels.count(inst) >= 15, `${inst} has a level ladder`);
    for (let i = 0; i < Levels.count(inst); i++) {
      const level = Levels.get(i, inst);
      const st = level.opts.staves[0];
      for (let seed = 1; seed <= 5; seed++) {
        const ex = Gen.generate(level.opts, seededMath(seed * 31 + i));
        for (const ev of ex.staves[0].events) for (const n of ev.notes) {
          assert.ok(n.pitch >= st.lowPitch && n.pitch <= st.highPitch, `${inst} level ${i + 1}: ${n.pitch} outside ${st.lowPitch}-${st.highPitch}`);
        }
      }
    }
  }
  // B-flat major on guitar never asks for E-flat below the open low E
  const flat = Gen.generate({ staves: [Instruments.positionStaff("guitar", 1, [6])], keyFifths: -2, measures: 16, durations: ["4"], restRate: 0 }, seededMath(5));
  assert.ok(flat.staves[0].events.every((e) => e.notes.every((n) => n.pitch >= 40)));
  // statistics keep piano ids, namespace the others
  assert.equal(Levels.statsId(3, "piano"), 3);
  assert.equal(Levels.statsId(3, "guitar"), "guitar:3");
});

test("presets: guitar custom form edits position and strings", () => {
  const form = Presets.fromLevel(Levels.get(0, "guitar"), "guitar");
  assert.deepEqual([...form.strings], [1, 2]);
  assert.equal(form.position, 1);
  const fifth = Presets.withField(form, "position", 5);
  assert.equal(fifth.staves, null);
  assert.equal(Presets.rangeText(fifth), "E4–C5"); // strings 1–2 in fifth position
  const more = Presets.toggleString(fifth, 3);
  assert.deepEqual([...more.strings], [1, 2, 3]);
  assert.equal(Presets.rangeText(more), "C4–C5");
  assert.deepEqual([...Presets.toggleString(Presets.toggleString(form, 1), 2).strings], [2], "last string stays on");
  const list = Presets.upsert(Presets.upsert([], "Piano one", Presets.fromLevel(Levels.get(0))), "Guitar one", form);
  assert.deepEqual([...Presets.forInstrument(list, "guitar").map((p) => p.name)], ["Guitar one"]);
  assert.deepEqual([...Presets.forInstrument(list, "piano").map((p) => p.name)], ["Piano one"]);
});
