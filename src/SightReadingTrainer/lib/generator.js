.pragma library
.import "theory.js" as Theory
.import "instruments.js" as Instruments

// Random exercise generator. Produces an abstract exercise that the QML side
// writes into a MuseScore score with a Cursor.
//
// Times are in MuseScore ticks: 480 per quarter note.

var TICKS_QUARTER = 480;
var TICKS_WHOLE = 1920;

// Duration catalogue. n/d is what Cursor.setDuration() expects.
var DURATIONS = {
    "1": { ticks: 1920, n: 1, d: 1, label: "whole" },
    "2.": { ticks: 1440, n: 3, d: 4, label: "dotted half" },
    "2": { ticks: 960, n: 1, d: 2, label: "half" },
    "4.": { ticks: 720, n: 3, d: 8, label: "dotted quarter" },
    "4": { ticks: 480, n: 1, d: 4, label: "quarter" },
    "8.": { ticks: 360, n: 3, d: 16, label: "dotted eighth" },
    "8": { ticks: 240, n: 1, d: 8, label: "eighth" },
    "16": { ticks: 120, n: 1, d: 16, label: "16th" }
};
var DURATION_ORDER = ["1", "2.", "2", "4.", "4", "8.", "8", "16"];

var TIME_SIGNATURES = ["2/4", "3/4", "4/4", "2/2", "3/8", "6/8", "9/8", "12/8", "5/4"];

/** Default options; every field can be overridden. */
function defaultOptions() {
    return {
        measures: 8,
        timeSig: "4/4",
        keyFifths: 0,          // -7..7
        minor: false,          // use harmonic minor colour (raised 7th)
        staves: [
            { clef: "treble", low: 30, high: 38 }
        ],
        durations: ["2", "4"], // allowed duration keys
        restRate: 0.1,         // probability that an event is a rest
        maxInterval: 3,        // largest melodic leap (diatonic, 2 = 3rd)
        stepwiseBias: 0.6,     // share of stepwise motion among moves
        accidentalRate: 0,     // probability of a chromatic alteration
        chordRate: 0,          // probability of a dyad (two-note chord)
        chordIntervals: [3, 6], // diatonic intervals for dyads (3 = 3rd)
        syncopation: false,    // allow notes that start off their own grid
        fiveFinger: false,     // stay inside a five-note hand position
        noteSet: null,         // explicit list of steps (overrides range)
        leftHandSimpler: true  // on 2+ staves, lower staves use longer values
    };
}

function merge(base, extra) {
    var out = {};
    var k;
    for (k in base) {
        out[k] = base[k];
    }
    for (k in extra) {
        if (extra[k] !== undefined) {
            out[k] = extra[k];
        }
    }
    return out;
}

function parseTimeSig(text) {
    var parts = String(text).split("/");
    var num = parseInt(parts[0], 10);
    var den = parseInt(parts[1], 10);
    var compound = den === 8 && num % 3 === 0 && num > 3;
    var beatTicks = compound ? 3 * TICKS_WHOLE / den : TICKS_WHOLE / den;
    if (den === 8 && num === 3) {
        beatTicks = TICKS_WHOLE / 8;
    }
    return {
        num: num,
        den: den,
        compound: compound,
        measureTicks: num * TICKS_WHOLE / den,
        beatTicks: beatTicks
    };
}

function pickWeighted(items, weights, rand) {
    var total = 0;
    var i;
    for (i = 0; i < weights.length; i++) {
        total += weights[i];
    }
    if (total <= 0) {
        return items[Math.floor(rand() * items.length)];
    }
    var r = rand() * total;
    for (i = 0; i < items.length; i++) {
        r -= weights[i];
        if (r < 0) {
            return items[i];
        }
    }
    return items[items.length - 1];
}

function isDotted(ticks) {
    return ticks === 1440 || ticks === 720 || ticks === 360;
}

/**
 * Can a value of `ticks` start at `pos` without obscuring the beat?
 * Values up to a beat start on a multiple of their own length; longer values
 * start on a beat, and in 4/4 they start on beat 1 or 3.
 */
function fitsGrid(pos, ticks, ts, syncopation) {
    if (pos + ticks > ts.measureTicks) {
        return false;
    }
    if (syncopation) {
        return pos % 120 === 0;
    }
    if (ts.compound) {
        if (ticks >= ts.beatTicks || ticks === ts.beatTicks * 2 / 3 || isDotted(ticks)) {
            // beat-long values, quarter-eighth and dotted-eighth patterns
            return pos % ts.beatTicks === 0;
        }
        return pos % ticks === 0;
    }
    if (ts.num === 4 && ts.den === 4 && ticks > ts.beatTicks) {
        return pos % 960 === 0;
    }
    if (isDotted(ticks)) {
        var unit = ticks * 2 / 3;
        if (unit >= ts.beatTicks) {
            return pos % ts.beatTicks === 0;
        }
        return pos % (unit * 2) === 0;
    }
    if (ticks > ts.beatTicks) {
        return pos % ts.beatTicks === 0;
    }
    return pos % ticks === 0;
}

/** Fill one measure with durations. Returns an array of duration keys. */
function rhythmForMeasure(ts, allowed, syncopation, rand) {
    var out = [];
    var pos = 0;
    while (pos < ts.measureTicks) {
        var candidates = [];
        var weights = [];
        for (var i = 0; i < allowed.length; i++) {
            var dur = DURATIONS[allowed[i]];
            if (dur && fitsGrid(pos, dur.ticks, ts, syncopation)) {
                candidates.push(allowed[i]);
                // favour values close to the beat for readability
                var ratio = dur.ticks / ts.beatTicks;
                weights.push(ratio >= 1 ? 1 / Math.sqrt(ratio) : Math.sqrt(ratio) + 0.2);
            }
        }
        if (candidates.length === 0) {
            // allowed values cannot fill the gap: use the largest value that does
            for (var pass = 0; pass < 2 && candidates.length === 0; pass++) {
                for (var j = 0; j < DURATION_ORDER.length; j++) {
                    if (fitsGrid(pos, DURATIONS[DURATION_ORDER[j]].ticks, ts, pass === 1)) {
                        candidates.push(DURATION_ORDER[j]);
                        weights.push(1);
                        break;
                    }
                }
            }
        }
        var chosen = pickWeighted(candidates, weights, rand);
        out.push(chosen);
        pos += DURATIONS[chosen].ticks;
    }
    return out;
}

/** True when `pitch` is inside the staff's playable limits (if it has any). */
function playable(staff, pitch) {
    return (staff.lowPitch === undefined || pitch >= staff.lowPitch) &&
        (staff.highPitch === undefined || pitch <= staff.highPitch);
}

/** True when the instrument can play `step` as spelled by the key signature. */
function stepPlayable(staff, step, opts) {
    // a fretted instrument cannot play e.g. E-flat below its open E string
    return playable(staff, Theory.midiPitch(step, Theory.keyAlter(opts.keyFifths, Theory.letterOf(step))));
}

/** Only the playable steps of `steps`; all of them if none is. */
function playableSteps(staff, steps, opts) {
    var out = [];
    for (var i = 0; i < steps.length; i++) {
        if (stepPlayable(staff, steps[i], opts)) {
            out.push(steps[i]);
        }
    }
    return out.length ? out : steps.slice();
}

/** Build the list of usable steps for a staff. */
function stepPool(staff, opts) {
    if (opts.noteSet && opts.noteSet.length) {
        return playableSteps(staff, opts.noteSet, opts);
    }
    var pool = [];
    for (var s = staff.low; s <= staff.high; s++) {
        pool.push(s);
    }
    return playableSteps(staff, pool, opts);
}

/** Note for `step`, falling back to the key's spelling when an accidental is unplayable. */
function playableNote(staff, step, alter, opts) {
    var note = makeNote(step, alter);
    if (!playable(staff, note.pitch)) {
        note = makeNote(step, Theory.keyAlter(opts.keyFifths, Theory.letterOf(step)));
    }
    return note;
}

/** Five-finger position: five consecutive steps starting on the tonic. */
function fiveFingerPool(staff, opts) {
    var tonicLetter = Theory.letterOf(tonicStep(opts.keyFifths, opts.minor));
    var mid = Math.round((staff.low + staff.high) / 2);
    var best = null;
    for (var s = staff.low; s <= staff.high - 4; s++) {
        if (Theory.letterOf(s) === tonicLetter) {
            if (best === null || Math.abs(s + 2 - mid) < Math.abs(best + 2 - mid)) {
                best = s;
            }
        }
    }
    if (best === null) {
        best = Math.max(staff.low, mid - 2);
    }
    // guitar/bass: stay inside the position's pitch limits
    return playableSteps(staff, [best, best + 1, best + 2, best + 3, best + 4], opts);
}

/** Step (in octave 0) of the tonic letter for a key. */
function tonicStep(fifths, minor) {
    // major tonic letter index from fifths: C=0 G=4 D=1 ...
    var majorLetter = ((fifths * 4) % 7 + 7) % 7;
    return minor ? (majorLetter + 5) % 7 : majorLetter;
}

function alterFor(step, opts, rand) {
    var letter = Theory.letterOf(step);
    var alter = Theory.keyAlter(opts.keyFifths, letter);
    if (opts.minor) {
        // raised leading tone of harmonic minor
        var leading = (tonicStep(opts.keyFifths, true) + 6) % 7;
        if (letter === leading && rand() < 0.7) {
            alter += 1;
        }
    }
    if (opts.accidentalRate > 0 && rand() < opts.accidentalRate) {
        var dir = rand() < 0.5 ? -1 : 1;
        var candidate = alter + dir;
        // avoid awkward spellings (E#, B#, Fb, Cb) and double accidentals
        var name = Theory.LETTERS[letter];
        var awkward = (candidate === 1 && (name === "E" || name === "B")) ||
            (candidate === -1 && (name === "F" || name === "C")) ||
            Math.abs(candidate) > 1;
        if (!awkward) {
            alter = candidate;
        }
    }
    return alter;
}

function makeNote(step, alter) {
    return {
        step: step,
        alter: alter,
        pitch: Theory.midiPitch(step, alter),
        tpc: Theory.tpc(Theory.letterOf(step), alter)
    };
}

/** Choose the next melodic step from `prev` inside `pool`. */
function nextStep(prev, pool, opts, rand) {
    if (prev === null) {
        // start near the middle of the pool
        var mid = pool[Math.floor(pool.length / 2)];
        var near = [];
        for (var i = 0; i < pool.length; i++) {
            if (Math.abs(pool[i] - mid) <= 2) {
                near.push(pool[i]);
            }
        }
        return near[Math.floor(rand() * near.length)];
    }
    var candidates = [];
    var weights = [];
    for (var j = 0; j < pool.length; j++) {
        var d = Math.abs(pool[j] - prev);
        if (d > opts.maxInterval) {
            continue;
        }
        var w;
        if (d === 0) {
            w = 0.5;
        } else if (d === 1) {
            w = 1 + 6 * opts.stepwiseBias;
        } else {
            w = (1 - opts.stepwiseBias) * 4 / d + 0.3;
        }
        // keep away from the edges of the range
        candidates.push(pool[j]);
        weights.push(w);
    }
    if (candidates.length === 0) {
        // pool does not contain anything close: jump to nearest
        var best = pool[0];
        for (var k = 1; k < pool.length; k++) {
            if (Math.abs(pool[k] - prev) < Math.abs(best - prev)) {
                best = pool[k];
            }
        }
        return best;
    }
    return pickWeighted(candidates, weights, rand);
}

function addChordTone(step, pool, opts, below, rand) {
    var intervals = opts.chordIntervals || [3];
    var interval = intervals[Math.floor(rand() * intervals.length)];
    var other = below ? step - (interval - 1) : step + (interval - 1);
    var lo = pool[0];
    var hi = pool[pool.length - 1];
    if (other < lo || other > hi) {
        other = below ? step + (interval - 1) : step - (interval - 1);
    }
    if (other < lo || other > hi) {
        return null;
    }
    return other;
}

/**
 * On guitar or bass, two notes must sit on different strings in the
 * position (E2 and G2 both need the low E string: no double stop).
 */
function chordPlayable(staff, step, other, pitch, opts) {
    if (!staff.instrument) {
        return true;
    }
    var otherPitch = Theory.midiPitch(other, Theory.keyAlter(opts.keyFifths, Theory.letterOf(other)));
    var spots = Instruments.fingerChord(staff.instrument, [pitch, otherPitch], staff.position, staff.strings);
    for (var i = 0; i < 2; i++) {
        // fingerChord falls back to strings the user turned off
        if (spots[i] === null || (staff.strings && staff.strings.length && staff.strings.indexOf(spots[i].string) < 0)) {
            return false;
        }
    }
    return true;
}

function generateStaff(staff, staffIndex, ts, opts, rand) {
    var pool = opts.fiveFinger ? fiveFingerPool(staff, opts) : stepPool(staff, opts);
    pool.sort(function (a, b) { return a - b; });
    var allowed = opts.durations;
    if (staffIndex > 0 && opts.leftHandSimpler) {
        var longer = [];
        for (var i = 0; i < allowed.length; i++) {
            if (DURATIONS[allowed[i]].ticks >= TICKS_QUARTER * 2 || allowed.length === 1) {
                longer.push(allowed[i]);
            }
        }
        if (longer.length === 0) {
            longer = [allowed[0]];
            for (var a = 1; a < allowed.length; a++) {
                if (DURATIONS[allowed[a]].ticks > DURATIONS[longer[0]].ticks) {
                    longer = [allowed[a]];
                }
            }
        }
        allowed = longer;
    }
    var events = [];
    var prev = null;
    // Rests never follow each other: two rests in a row read like one longer
    // rest spelt badly (two 16th rests instead of an eighth). A rest is only
    // possible after a note, with a higher chance so that about `restRate`
    // of the events are still rests: notes and rests interleave instead.
    var restAfterNote = Math.min(0.9, opts.restRate / Math.max(0.1, 1 - opts.restRate));
    var prevRest = false;
    for (var m = 0; m < opts.measures; m++) {
        var rhythm = rhythmForMeasure(ts, allowed, opts.syncopation, rand);
        for (var r = 0; r < rhythm.length; r++) {
            var dur = DURATIONS[rhythm[r]];
            var first = m === 0 && r === 0;
            var last = m === opts.measures - 1 && r === rhythm.length - 1;
            var isRest = !first && !last && !prevRest && opts.restRate > 0 && rand() < restAfterNote;
            prevRest = isRest;
            var ev = { measure: m, duration: rhythm[r], ticks: dur.ticks, n: dur.n, d: dur.d, rest: isRest, notes: [] };
            if (!isRest) {
                var step = nextStep(prev, pool, opts, rand);
                prev = step;
                ev.notes.push(playableNote(staff, step, alterFor(step, opts, rand), opts));
                if (opts.chordRate > 0 && rand() < opts.chordRate) {
                    var other = addChordTone(step, pool, opts, staffIndex > 0, rand);
                    if (other !== null && !chordPlayable(staff, step, other, ev.notes[0].pitch, opts)) {
                        other = null;
                    }
                    if (other !== null) {
                        ev.notes.push(makeNote(other, Theory.keyAlter(opts.keyFifths, Theory.letterOf(other))));
                        ev.notes.sort(function (x, y) { return x.pitch - y.pitch; });
                    }
                }
            }
            events.push(ev);
        }
    }
    var out = { clef: staff.clef, events: events };
    if (staff.position !== undefined) {
        // where a guitarist plays it: used to finger the tablature
        out.position = staff.position;
        out.strings = staff.strings ? staff.strings.slice() : undefined;
    }
    return out;
}

/**
 * Generate an exercise.
 * @param {object} options see defaultOptions()
 * @param {function} rand  optional RNG returning [0, 1), defaults to Math.random
 */
function generate(options, rand) {
    rand = rand || Math.random;
    var opts = merge(defaultOptions(), options || {});
    var ts = parseTimeSig(opts.timeSig);
    var staves = [];
    for (var s = 0; s < opts.staves.length; s++) {
        staves.push(generateStaff(opts.staves[s], s, ts, opts, rand));
    }
    return {
        timeSig: { num: ts.num, den: ts.den },
        measureTicks: ts.measureTicks,
        keyFifths: opts.keyFifths,
        minor: opts.minor,
        measures: opts.measures,
        staves: staves
    };
}

/** Single random note for flash-card drills, weighted by `weightOf(step)`. */
function flashNote(staff, opts, rand, weightOf) {
    rand = rand || Math.random;
    opts = merge(defaultOptions(), opts || {});
    var pool = stepPool(staff, opts);
    var weights = [];
    for (var i = 0; i < pool.length; i++) {
        weights.push(weightOf ? weightOf(pool[i]) : 1);
    }
    var step = pickWeighted(pool, weights, rand);
    return playableNote(staff, step, alterFor(step, opts, rand), opts);
}

/** Flatten the notes of a staff into the sequence the user must play. */
function expectedSequence(exercise, staffIndex) {
    var seq = [];
    var events = exercise.staves[staffIndex].events;
    for (var i = 0; i < events.length; i++) {
        if (!events[i].rest) {
            seq.push({ eventIndex: i, notes: events[i].notes });
        }
    }
    return seq;
}

/** Duration key whose length is the largest that fits in `ticks`. */
function largestDurationWithin(ticks) {
    for (var i = 0; i < DURATION_ORDER.length; i++) {
        if (DURATIONS[DURATION_ORDER[i]].ticks <= ticks) {
            return DURATION_ORDER[i];
        }
    }
    return "16";
}

/**
 * Merge all staves into the sequence of attacks the player must play:
 * [{ tick, notes: [{pitch, step, alter, staff}], gap, n, d }]
 * `gap` is the time to the next attack; n/d the note value that fills it
 * (used to steer MuseScore's input duration on the answer staff).
 */
function onsets(exercise) {
    var byTick = {};
    var ticks = [];
    for (var s = 0; s < exercise.staves.length; s++) {
        var t = 0;
        var events = exercise.staves[s].events;
        for (var i = 0; i < events.length; i++) {
            var ev = events[i];
            if (!ev.rest) {
                if (!byTick[t]) {
                    byTick[t] = [];
                    ticks.push(t);
                }
                for (var k = 0; k < ev.notes.length; k++) {
                    var n = ev.notes[k];
                    byTick[t].push({ pitch: n.pitch, step: n.step, alter: n.alter, staff: s });
                }
            }
            t += ev.ticks;
        }
    }
    ticks.sort(function (a, b) { return a - b; });
    var end = exercise.measures * exercise.measureTicks;
    var out = [];
    for (var j = 0; j < ticks.length; j++) {
        var notes = byTick[ticks[j]];
        notes.sort(function (a, b) { return a.pitch - b.pitch; });
        var gap = (j + 1 < ticks.length ? ticks[j + 1] : end) - ticks[j];
        // the answer note must not cross the barline
        var toBar = exercise.measureTicks - ticks[j] % exercise.measureTicks;
        var dur = DURATIONS[largestDurationWithin(Math.min(gap, toBar))];
        out.push({ tick: ticks[j], notes: notes, gap: gap, n: dur.n, d: dur.d });
    }
    return out;
}
