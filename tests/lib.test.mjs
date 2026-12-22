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
const Playback = loadQmlJs("playback.js");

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

test("instruments: tablature fingering follows the exercise's position", () => {
  const plain = (x) => JSON.parse(JSON.stringify(x));
  // E4 in V position: 5th fret on the 2nd string, not the open 1st string
  assert.deepEqual(plain(Instruments.fingerChord("guitar", [64], 5, [1, 2, 3, 4, 5, 6])), [{ string: 2, fret: 5 }]);
  assert.deepEqual(plain(Instruments.fingerChord("guitar", [64], 1, [1, 2, 3, 4, 5, 6])), [{ string: 1, fret: 0 }]);
  // only strings 3-4 allowed: E4 lands on the 3rd string
  assert.deepEqual(plain(Instruments.fingerChord("guitar", [64], 7, [3, 4])), [{ string: 3, fret: 9 }]);
  // a dyad never shares a string
  const dyad = plain(Instruments.fingerChord("guitar", [57, 60], 5, [1, 2, 3, 4, 5, 6]));
  assert.notEqual(dyad[0].string, dyad[1].string);
  dyad.forEach((s, i) => assert.equal(Instruments.pitchAt("guitar", s.string, s.fret), [57, 60][i]));
  // out of reach: null
  assert.deepEqual(plain(Instruments.fingerChord("bass", [20], 1, [1, 2, 3, 4])), [null]);
  // every guitar and bass level: fingered notes play the right pitch, in position
  for (const inst of ["guitar", "bass"]) {
    for (let i = 0; i < Levels.count(inst); i++) {
      for (let seed = 1; seed <= 10; seed++) {
      const ex = Gen.generate(Levels.get(i, inst).opts, seededMath(seed * 17 + i));
      const st = ex.staves[0];
      assert.ok(st.position >= 1, `${inst} level ${i + 1} keeps its position`);
      const frets = Instruments.positionFrets(st.position);
      for (const ev of st.events) {
        if (ev.rest) continue;
        const spots = Instruments.fingerChord(inst, ev.notes.map((n) => n.pitch), st.position, st.strings);
        spots.forEach((s, k) => {
          assert.ok(s, `${inst} level ${i + 1}: ${ev.notes.map((n) => n.pitch)} playable`);
          assert.equal(Instruments.pitchAt(inst, s.string, s.fret), ev.notes[k].pitch);
          // a one-fret stretch reaches the notes between two strings
          assert.ok(s.fret >= frets.low - 1 && s.fret <= frets.high + 1, `${inst} level ${i + 1}: fret ${s.fret} outside position ${st.position}`);
        });
      }
      }
    }
  }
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

test("generator: rests never follow each other", () => {
  const lists = [Levels.count("piano"), Levels.count("guitar"), Levels.count("bass")];
  ["piano", "guitar", "bass"].forEach((inst, k) => {
    for (let i = 0; i < lists[k]; i++) {
      const opts = Levels.get(i, inst).opts;
      for (let seed = 1; seed <= 10; seed++) {
        for (const st of Gen.generate(opts, seededMath(seed * 13 + i)).staves) {
          st.events.forEach((ev, j) => {
            if (j > 0) assert.ok(!(ev.rest && st.events[j - 1].rest), `${inst} level ${i + 1} seed ${seed}: two rests in a row at event ${j}`);
          });
        }
      }
    }
  });
});

test("levels: rhythm-only drills repeat one note through every note value", () => {
  for (const [inst, pitch] of [["piano", 71], ["guitar", 59], ["bass", 38]]) {
    const drills = [];
    for (let i = 0; i < Levels.count(inst); i++) if (Levels.get(i, inst).rhythm) drills.push(i);
    assert.equal(drills.length, 3, `${inst} has rhythm drills`);
    assert.equal(drills[0], Levels.count(inst) - 3, `${inst}: drills come after the ladder`);
    const last = Levels.get(drills[2], inst);
    const seen = new Set();
    let rests = 0;
    let notes = 0;
    for (let seed = 1; seed <= 20; seed++) {
      for (const ev of Gen.generate(last.opts, seededMath(seed)).staves[0].events) {
        seen.add(ev.duration);
        if (ev.rest) rests++;
        else {
          notes++;
          assert.deepEqual([...ev.notes.map((n) => n.pitch)], [pitch], `${inst}: always the same note`);
        }
      }
    }
    assert.deepEqual([...seen].sort(), ["1", "16", "2", "2.", "4", "4.", "8", "8."], `${inst}: every note value`);
    assert.ok(rests / (rests + notes) > 0.2, `${inst}: plenty of rests`);
    // never part of the ladder's suggestions
    assert.equal(Levels.recommend(drills[0] - 1, [1, 1, 1], 0.9, 3, inst).action, "stay");
    assert.equal(Levels.recommend(drills[1], [1, 1, 1], 0.9, 3, inst).action, "stay");
    assert.equal(Levels.recommend(drills[1], [0.1, 0.1], 0.9, 3, inst).action, "stay");
    // custom settings keep the single note until the range is edited
    const form = Presets.fromLevel(last, inst);
    assert.deepEqual([...Presets.toOptions(form).noteSet], [...last.opts.noteSet]);
    const field = inst === "piano" ? "ledgers" : "position";
    assert.equal(Presets.toOptions(Presets.withField(form, field, 2)).noteSet, null);
  }
});

test("playback: notices the end of playback, not a stop halfway", () => {
  // feed readings every 150 ms; returns the indices where the end was seen
  const run = (readings) => {
    const w = Playback.watcher();
    const ends = [];
    readings.forEach(([playing, pos], i) => { if (Playback.update(w, playing, pos, i * 150)) ends.push(i); });
    return ends;
  };
  const ramp = (from, to, playing = true) => Array.from({ length: 20 }, (_, i) => [playing, from + ((to - from) * i) / 19]);
  // played to the end, MuseScore stops and goes back to the start
  assert.deepEqual(run([...ramp(0, 0.97), [false, 0], [false, 0], [false, 0]]), [20]);
  // ... or stays at the end
  assert.deepEqual(run([...ramp(0, 0.99), [false, 1], [false, 1]]), [20]);
  // stopped or paused halfway: no new exercise
  assert.deepEqual(run([...ramp(0, 0.5), [false, 0.5], [false, 0.5], [false, 0]]), []);
  // clicking notes moves the position but nothing plays
  assert.deepEqual(run([[false, 0], [false, 0.4], [false, 0.99], [false, 0.99], [false, 0.99], [false, 0.99]]), []);
  // played again after the end: noticed again
  assert.deepEqual(run([...ramp(0, 0.98), [false, 0], ...ramp(0, 0.98), [false, 0]]), [20, 41]);

  // without the playing state: the position alone
  const still = Array.from({ length: 5 }, () => [null, 1]);
  assert.deepEqual(run([...ramp(0, 1, null), ...still]), [21]);
  assert.deepEqual(run([...ramp(0, 0.97, null), [null, 0], [null, 0]]), [20]);
  assert.deepEqual(run([...ramp(0, 0.6, null), [null, 0.6], [null, 0.6], [null, 0.6], [null, 0.6]]), []);
});

test("playback: the next round starts at the last barline, not after the silent tail", () => {
  // 8 bars of 4/4 at 60 BPM: 32 s of music, then MuseScore's 3 s tail
  const secs = Playback.musicSeconds(32, 60, 1);
  assert.equal(secs, 32);
  assert.equal(Playback.musicSeconds(32, 120, 1), 16);
  assert.equal(Playback.musicSeconds(32, 60, 0.5), 64, "half speed takes twice as long");
  const endAt = Playback.endPosition(secs);
  assert.ok(endAt > 31.9 / 35 && endAt < 32 / 35, `${endAt}`);
  assert.equal(Playback.endPosition(0), null);
  const w = Playback.watcher();
  const fired = [];
  let i = 0;
  const feed = (playing, sec) => { if (Playback.update(w, playing, sec / 35, i++ * 50, endAt)) fired.push(sec); };
  for (let sec = 0; sec <= 32.5; sec += 0.05) feed(true, sec);
  // the stop that follows and MuseScore's own end do not count again
  feed(false, 32.5);
  feed(false, 0);
  assert.equal(fired.length, 1);
  assert.ok(fired[0] >= 31.95 && fired[0] <= 32.01, `fired at ${fired[0]} s`);
  // played again: fires again
  for (let sec = 0; sec <= 32.5; sec += 0.05) feed(true, sec);
  assert.equal(fired.length, 2);
  // stopped halfway: nothing
  const v = Playback.watcher();
  let n = 0;
  for (let sec = 0; sec <= 16; sec += 0.05) n += Playback.update(v, true, sec / 35, sec * 1000, endAt) ? 1 : 0;
  n += Playback.update(v, false, 16 / 35, 17000, endAt) ? 1 : 0;
  assert.equal(n, 0);
});

test("playback: rounds speed up by a fixed step within 20..240 BPM", () => {
  assert.deepEqual([1, 2, 3, 4].map((r) => Playback.roundTempo(60, 4, r)), [60, 64, 68, 72]);
  assert.equal(Playback.roundTempo(236, 10, 3), 240);
  assert.equal(Playback.roundTempo(80, 0, 5), 80);
});

test("playback: a replay waits for the stop, then rewinds until at the start", () => {
  // feed [time ms, playing, position]; returns the steps that are not "wait"
  const run = (readings, edited = false) => {
    const r = Playback.replayer(readings[0][0], edited);
    const steps = [];
    for (const [t, playing, pos] of readings) {
      const step = Playback.replayStep(r, t, playing, pos);
      if (step !== "wait") steps.push([t, step]);
      if (step === "play") break;
    }
    return steps;
  };
  const ticks = (from, to, f) => Array.from({ length: (to - from) / 20 + 1 }, (_, i) => f(from + i * 20));
  // still playing for 60 ms: rewinds once stopped
  assert.deepEqual(run(ticks(0, 600, (t) => [t, t < 60, 0])), [[60, "rewind"], [140, "play"]]);
  // MuseScore dropped the rewind (it was at bar 2 but reported 0): rewinds again
  assert.deepEqual(run(ticks(0, 800, (t) => [t, false, t < 100 ? 0.3 : 0])), [[0, "rewind"], [80, "rewind"], [160, "play"]]);
  // an A-B loop keeps the start elsewhere: plays after a few rewinds
  assert.deepEqual(run(ticks(0, 800, (t) => [t, false, 0.3])).map((s) => s[1]), ["rewind", "rewind", "rewind", "play"]);
  // MuseScore never reports the stop: plays anyway
  assert.deepEqual(run(ticks(0, 3000, (t) => [t, true, 0.5])), [[2000, "play"]]);
});

test("playback: after an edit the replay starts briefly to hand the changes over, then plays", () => {
  const r = Playback.replayer(0, true);
  const steps = [];
  // stopped at 0; the brief start shows as playing 40 ms later, its stop 40 ms after that
  let primedAt = -1, stoppedAt = -1;
  for (let t = 0; t <= 1000; t += 20) {
    const playing = primedAt >= 0 && t >= primedAt + 40 && (stoppedAt < 0 || t < stoppedAt + 40);
    const step = Playback.replayStep(r, t, playing, 0);
    if (step === "prime") primedAt = t;
    if (step === "stop") stoppedAt = t;
    if (step !== "wait") steps.push([t, step]);
    if (step === "play") break;
  }
  assert.deepEqual(steps.map((s) => s[1]), ["rewind", "prime", "stop", "rewind", "play"]);
  assert.ok(steps[4][0] < 400, `plays at ${steps[4][0]} ms`);
  // playing never reported: the brief start ends after a while all the same
  const q = Playback.replayer(0, true);
  const seen = [];
  for (let t = 0; t <= 1500; t += 20) {
    const step = Playback.replayStep(q, t, null, 0);
    if (step !== "wait") seen.push(step);
    if (step === "play") break;
  }
  assert.deepEqual(seen, ["rewind", "prime", "stop", "rewind", "play"]);
});

test("playback: a jump past the end (score edited while playing) is not the end", () => {
  const endAt = Playback.endPosition(16); // 16 s of music + 3 s tail
  const w = Playback.watcher();
  let n = 0;
  for (let sec = 0; sec <= 8; sec += 0.05) n += Playback.update(w, true, sec / 19, sec * 1000, endAt) ? 1 : 0;
  // a shorter new exercise: 8.05 s of the 11 s it now lasts
  const shorter = Playback.endPosition(8);
  n += Playback.update(w, true, 8.05 / 11, 8050, shorter) ? 1 : 0;
  n += Playback.update(w, true, 8.1 / 11, 8100, shorter) ? 1 : 0;
  assert.equal(n, 0);
  // the tempo changes while playing: the end moves under the position
  const v = Playback.watcher();
  for (let sec = 0; sec <= 14; sec += 0.05) n += Playback.update(v, true, sec / 19, sec * 1000, endAt) ? 1 : 0;
  n += Playback.update(v, true, 14.05 / 19, 14050, Playback.endPosition(12)) ? 1 : 0;
  assert.equal(n, 0);
  // MuseScore's own stop at the end still counts
  n += Playback.update(v, true, 0.999, 20000, Playback.endPosition(12)) ? 1 : 0;
  n += Playback.update(v, false, 1, 20050, Playback.endPosition(12)) ? 1 : 0;
  assert.equal(n, 1);
});
