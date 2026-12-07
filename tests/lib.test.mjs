import test from "node:test";
import assert from "node:assert/strict";
import { loadQmlJs, seededMath } from "./qmljs-loader.mjs";

const Theory = loadQmlJs("theory.js");
const Gen = loadQmlJs("generator.js");
const Levels = loadQmlJs("levels.js");
const Stats = loadQmlJs("stats.js");
const Checker = loadQmlJs("checker.js");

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
