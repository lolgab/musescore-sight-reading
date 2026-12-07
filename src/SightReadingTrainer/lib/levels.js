.pragma library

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

function count() {
    return LEVELS.length;
}

function get(index) {
    var i = Math.max(0, Math.min(LEVELS.length - 1, index));
    return LEVELS[i];
}

function names() {
    var out = [];
    for (var i = 0; i < LEVELS.length; i++) {
        out.push((i + 1) + ". " + LEVELS[i].name);
    }
    return out;
}

/**
 * Mastery gating (ftrain style): advance when the last `window` runs of the
 * level all reached `threshold` accuracy; suggest going back after two runs
 * under 60 %.
 */
function recommend(levelIndex, recentAccuracies, threshold, window) {
    threshold = threshold || 0.9;
    window = window || 3;
    var n = recentAccuracies.length;
    if (n >= window) {
        var ok = true;
        for (var i = n - window; i < n; i++) {
            if (recentAccuracies[i] < threshold) {
                ok = false;
            }
        }
        if (ok && levelIndex < LEVELS.length - 1) {
            return { action: "advance", level: levelIndex + 1 };
        }
    }
    if (n >= 2 && recentAccuracies[n - 1] < 0.6 && recentAccuracies[n - 2] < 0.6 && levelIndex > 0) {
        return { action: "back", level: levelIndex - 1 };
    }
    return { action: "stay", level: levelIndex };
}
