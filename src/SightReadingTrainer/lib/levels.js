.pragma library
.import "instruments.js" as Instruments

// Graded levels. Progression borrows from ftrain/sightreading (rhythm first,
// then keys around the circle of fifths), Note Rush (range grows from the
// C position to the grand staff with ledger lines) and Sight Reading Factory
// (leaps, accidentals and rhythm complexity grow together).
//
// Each level is a partial generator option set plus a suggested tempo.
// Ranges are diatonic steps (see theory.js): C4 = 28.

var TREBLE_C_POSITION = { clef: "treble", low: 28, high: 32 };   // C4..G4
var BASS_C_POSITION = { clef: "bass", low: 21, high: 25 };       // C3..G3
var TREBLE_STAFF = { clef: "treble", low: 30, high: 38 };        // E4..F5
var BASS_STAFF = { clef: "bass", low: 18, high: 26 };            // G2..A3
var TREBLE_LEDGER = { clef: "treble", low: 27, high: 41 };       // B3..C6
var BASS_LEDGER = { clef: "bass", low: 15, high: 29 };           // D2..E4

var LEVELS = [
    { name: "C position, right hand", tempo: 60, opts: { staves: [TREBLE_C_POSITION], durations: ["1", "2"], maxInterval: 2, restRate: 0, timeSig: "4/4", measures: 4 } },
    { name: "C position, left hand", tempo: 60, opts: { staves: [BASS_C_POSITION], durations: ["1", "2"], maxInterval: 2, restRate: 0, timeSig: "4/4", measures: 4 } },
    { name: "Quarter notes", tempo: 60, opts: { staves: [TREBLE_C_POSITION], durations: ["2", "4"], maxInterval: 2, restRate: 0, measures: 4 } },
    { name: "Rests", tempo: 60, opts: { staves: [TREBLE_C_POSITION], durations: ["2", "4"], maxInterval: 3, restRate: 0.15, measures: 4 } },
    { name: "Whole treble staff", tempo: 66, opts: { staves: [TREBLE_STAFF], durations: ["2", "4"], maxInterval: 3, restRate: 0.1, measures: 8 } },
    { name: "Whole bass staff", tempo: 66, opts: { staves: [BASS_STAFF], durations: ["2", "4"], maxInterval: 3, restRate: 0.1, measures: 8 } },
    { name: "3/4 time", tempo: 66, opts: { staves: [TREBLE_STAFF], durations: ["2.", "2", "4"], maxInterval: 3, restRate: 0.1, timeSig: "3/4", measures: 8 } },
    { name: "Hands together, C position", tempo: 60, opts: { staves: [TREBLE_C_POSITION, BASS_C_POSITION], durations: ["2", "4"], maxInterval: 2, restRate: 0.05, measures: 4 } },
    { name: "Dotted rhythms", tempo: 66, opts: { staves: [TREBLE_STAFF], durations: ["2.", "2", "4.", "4", "8"], maxInterval: 3, restRate: 0.1, measures: 8 } },
    { name: "Eighth notes", tempo: 72, opts: { staves: [TREBLE_STAFF], durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "G major", tempo: 72, opts: { staves: [TREBLE_STAFF], keyFifths: 1, durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "F major", tempo: 72, opts: { staves: [TREBLE_STAFF], keyFifths: -1, durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Ledger lines", tempo: 72, opts: { staves: [TREBLE_LEDGER], durations: ["2", "4"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Bass ledger lines", tempo: 72, opts: { staves: [BASS_LEDGER], durations: ["2", "4"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Grand staff", tempo: 66, opts: { staves: [TREBLE_STAFF, BASS_STAFF], durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "6/8 time", tempo: 60, opts: { staves: [TREBLE_STAFF], timeSig: "6/8", durations: ["2.", "4.", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Accidentals", tempo: 72, opts: { staves: [TREBLE_STAFF], keyFifths: 0, durations: ["2", "4", "8"], maxInterval: 4, accidentalRate: 0.15, restRate: 0.1, measures: 8 } },
    { name: "D major / B minor", tempo: 76, opts: { staves: [TREBLE_STAFF, BASS_STAFF], keyFifths: 2, durations: ["2", "4", "8"], maxInterval: 5, restRate: 0.1, measures: 8 } },
    { name: "B♭ major / G minor", tempo: 76, opts: { staves: [TREBLE_STAFF, BASS_STAFF], keyFifths: -2, minor: true, durations: ["2", "4", "8"], maxInterval: 5, restRate: 0.1, measures: 8 } },
    { name: "Dyads (two-note chords)", tempo: 66, opts: { staves: [TREBLE_STAFF, BASS_STAFF], durations: ["2", "4"], maxInterval: 4, chordRate: 0.3, chordIntervals: [3, 5, 6], restRate: 0.05, measures: 8 } },
    { name: "Sixteenths", tempo: 66, opts: { staves: [TREBLE_STAFF], durations: ["4", "8", "8.", "16"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Syncopation", tempo: 72, opts: { staves: [TREBLE_STAFF], durations: ["2", "4", "8"], syncopation: true, maxInterval: 5, restRate: 0.1, measures: 8 } },
    { name: "Wide leaps, ledger lines", tempo: 80, opts: { staves: [TREBLE_LEDGER, BASS_LEDGER], keyFifths: 3, durations: ["2", "4", "8"], maxInterval: 7, stepwiseBias: 0.3, accidentalRate: 0.08, restRate: 0.1, measures: 8 } },
    { name: "Alto clef", tempo: 66, opts: { staves: [{ clef: "alto", low: 24, high: 32 }], durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Tenor clef", tempo: 66, opts: { staves: [{ clef: "tenor", low: 22, high: 30 }], durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } }
];

// Guitar: open position string by string, then the whole first position,
// guitar keys (G, D, A minor, E minor), then higher positions. Follows the
// usual order of classical and modern guitar reading methods.
function gpos(position, strings) {
    return Instruments.positionStaff("guitar", position, strings || [1, 2, 3, 4, 5, 6]);
}

var GUITAR_LEVELS = [
    { name: "Open position, strings 1–2", tempo: 60, opts: { staves: [gpos(1, [1, 2])], durations: ["1", "2"], maxInterval: 2, restRate: 0, measures: 4 } },
    { name: "Open position, strings 1–3", tempo: 60, opts: { staves: [gpos(1, [1, 2, 3])], durations: ["2", "4"], maxInterval: 2, restRate: 0, measures: 4 } },
    { name: "Open position, strings 4–6", tempo: 60, opts: { staves: [gpos(1, [4, 5, 6])], durations: ["2", "4"], maxInterval: 2, restRate: 0, measures: 4 } },
    { name: "First position, all strings", tempo: 66, opts: { staves: [gpos(1)], durations: ["2", "4"], maxInterval: 3, restRate: 0.1, measures: 8 } },
    { name: "Eighth notes", tempo: 66, opts: { staves: [gpos(1)], durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "3/4 and dotted rhythms", tempo: 66, opts: { staves: [gpos(1)], timeSig: "3/4", durations: ["2.", "2", "4.", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "G major / E minor", tempo: 72, opts: { staves: [gpos(1)], keyFifths: 1, durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "A minor (G♯)", tempo: 72, opts: { staves: [gpos(1)], keyFifths: 0, minor: true, durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "D major / B minor", tempo: 72, opts: { staves: [gpos(1)], keyFifths: 2, durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Accidentals, first position", tempo: 72, opts: { staves: [gpos(1)], durations: ["2", "4", "8"], maxInterval: 4, accidentalRate: 0.15, restRate: 0.1, measures: 8 } },
    { name: "6/8 time", tempo: 60, opts: { staves: [gpos(1)], timeSig: "6/8", durations: ["2.", "4.", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Second position (D major)", tempo: 66, opts: { staves: [gpos(2)], keyFifths: 2, durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Fifth position", tempo: 66, opts: { staves: [gpos(5)], durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Fifth position, A major", tempo: 72, opts: { staves: [gpos(5)], keyFifths: 3, durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Sixteenths", tempo: 60, opts: { staves: [gpos(1)], durations: ["4", "8", "8.", "16"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Double stops (3rds and 6ths)", tempo: 60, opts: { staves: [gpos(1)], durations: ["2", "4"], maxInterval: 3, chordRate: 0.35, chordIntervals: [3, 6], restRate: 0.05, measures: 8 } },
    { name: "Seventh position", tempo: 66, opts: { staves: [gpos(7)], keyFifths: 1, durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Syncopation", tempo: 72, opts: { staves: [gpos(5)], durations: ["2", "4", "8"], syncopation: true, maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Ninth position", tempo: 66, opts: { staves: [gpos(9)], keyFifths: 4, durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Wide leaps, accidentals", tempo: 76, opts: { staves: [gpos(5)], keyFifths: -1, durations: ["2", "4", "8"], maxInterval: 7, stepwiseBias: 0.3, accidentalRate: 0.1, restRate: 0.1, measures: 8 } }
];

// Bass guitar: open position two strings at a time, the first position, the
// flat and sharp keys bass lines live in, rhythm, then higher positions.
function bpos(position, strings) {
    return Instruments.positionStaff("bass", position, strings || [1, 2, 3, 4]);
}

var BASS_LEVELS = [
    { name: "Open position, E and A strings", tempo: 60, opts: { staves: [bpos(1, [3, 4])], durations: ["1", "2"], maxInterval: 2, restRate: 0, measures: 4 } },
    { name: "Open position, D and G strings", tempo: 60, opts: { staves: [bpos(1, [1, 2])], durations: ["2", "4"], maxInterval: 2, restRate: 0, measures: 4 } },
    { name: "First position, all strings", tempo: 66, opts: { staves: [bpos(1)], durations: ["2", "4"], maxInterval: 3, restRate: 0.1, measures: 8 } },
    { name: "Quarter rests", tempo: 72, opts: { staves: [bpos(1)], durations: ["2", "4"], maxInterval: 4, restRate: 0.25, measures: 8 } },
    { name: "Eighth notes", tempo: 72, opts: { staves: [bpos(1)], durations: ["4", "8"], maxInterval: 4, restRate: 0.15, measures: 8 } },
    { name: "F major / D minor", tempo: 72, opts: { staves: [bpos(1)], keyFifths: -1, durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.15, measures: 8 } },
    { name: "G major / E minor", tempo: 72, opts: { staves: [bpos(1)], keyFifths: 1, durations: ["2", "4", "8"], maxInterval: 4, restRate: 0.15, measures: 8 } },
    { name: "B♭ major / G minor", tempo: 76, opts: { staves: [bpos(1)], keyFifths: -2, durations: ["4", "8"], maxInterval: 4, restRate: 0.15, measures: 8 } },
    { name: "D and A major", tempo: 76, opts: { staves: [bpos(1)], keyFifths: 3, durations: ["4", "8"], maxInterval: 4, restRate: 0.15, measures: 8 } },
    { name: "Dotted rhythms", tempo: 72, opts: { staves: [bpos(1)], durations: ["2.", "4.", "4", "8"], maxInterval: 4, restRate: 0.15, measures: 8 } },
    { name: "Octave leaps", tempo: 76, opts: { staves: [bpos(1)], durations: ["4", "8"], maxInterval: 7, stepwiseBias: 0.25, restRate: 0.15, measures: 8 } },
    { name: "Second position", tempo: 72, opts: { staves: [bpos(2)], keyFifths: 2, durations: ["4", "8"], maxInterval: 4, restRate: 0.15, measures: 8 } },
    { name: "Syncopation", tempo: 80, opts: { staves: [bpos(1)], durations: ["4", "8"], syncopation: true, maxInterval: 4, restRate: 0.15, measures: 8 } },
    { name: "Fifth position", tempo: 72, opts: { staves: [bpos(5)], durations: ["4", "8"], maxInterval: 4, restRate: 0.15, measures: 8 } },
    { name: "Sixteenths", tempo: 66, opts: { staves: [bpos(1)], durations: ["4", "8", "16"], maxInterval: 4, restRate: 0.1, measures: 8 } },
    { name: "Accidentals", tempo: 72, opts: { staves: [bpos(1)], durations: ["4", "8"], maxInterval: 4, accidentalRate: 0.15, restRate: 0.15, measures: 8 } },
    { name: "Seventh position, E major", tempo: 76, opts: { staves: [bpos(7)], keyFifths: 4, durations: ["4", "8"], maxInterval: 5, restRate: 0.15, measures: 8 } }
];

// Rhythm-only drills: one repeated note (the staff's middle line, an open
// string on guitar and bass) so all the reading goes into note values and
// rests. They sit after the ladder, never in its recommendations, and are
// played along with playback: wait mode checks pitch, not timing.
function rhythmLevels(staff, step) {
    function level(name, tempo, durations, restRate) {
        return { name: name, tempo: tempo, rhythm: true, opts: { staves: [staff], noteSet: [step], durations: durations, restRate: restRate, measures: 8 } };
    }
    return [
        level("Rhythm only: whole to quarter, rests", 72, ["1", "2", "4"], 0.3),
        level("Rhythm only: dotted values and eighths", 66, ["2.", "2", "4.", "4", "8"], 0.3),
        level("Rhythm only: every note value", 60, ["1", "2.", "2", "4.", "4", "8.", "8", "16"], 0.35)
    ];
}

LEVELS = LEVELS.concat(rhythmLevels(TREBLE_STAFF, 34));              // B4
GUITAR_LEVELS = GUITAR_LEVELS.concat(rhythmLevels(gpos(1), 27));     // B3, open 2nd string
BASS_LEVELS = BASS_LEVELS.concat(rhythmLevels(bpos(1), 15));         // D2, open 3rd string

function listFor(instrument) {
    if (instrument === "guitar") {
        return GUITAR_LEVELS;
    }
    if (instrument === "bass") {
        return BASS_LEVELS;
    }
    return LEVELS;
}

function count(instrument) {
    return listFor(instrument).length;
}

function get(index, instrument) {
    var list = listFor(instrument);
    var i = Math.max(0, Math.min(list.length - 1, index));
    return list[i];
}

function names(instrument) {
    var list = listFor(instrument);
    var out = [];
    for (var i = 0; i < list.length; i++) {
        out.push((i + 1) + ". " + list[i].name);
    }
    return out;
}

/** Statistics key of a level: the index for piano (as before), "guitar:3" otherwise. */
function statsId(index, instrument) {
    return !instrument || instrument === "piano" ? index : instrument + ":" + index;
}

/**
 * Mastery gating (ftrain style): advance when the last `window` runs of the
 * level all reached `threshold` accuracy; suggest going back after two runs
 * under 60 %.
 */
function recommend(levelIndex, recentAccuracies, threshold, window, instrument) {
    threshold = threshold || 0.9;
    window = window || 3;
    var list = listFor(instrument);
    if (list[levelIndex] && list[levelIndex].rhythm) {
        return { action: "stay", level: levelIndex };
    }
    var n = recentAccuracies.length;
    if (n >= window) {
        var ok = true;
        for (var i = n - window; i < n; i++) {
            if (recentAccuracies[i] < threshold) {
                ok = false;
            }
        }
        if (ok && levelIndex < list.length - 1 && !list[levelIndex + 1].rhythm) {
            return { action: "advance", level: levelIndex + 1 };
        }
    }
    if (n >= 2 && recentAccuracies[n - 1] < 0.6 && recentAccuracies[n - 2] < 0.6 && levelIndex > 0) {
        return { action: "back", level: levelIndex - 1 };
    }
    return { action: "stay", level: levelIndex };
}
