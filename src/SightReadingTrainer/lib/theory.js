.pragma library

// Music theory helpers shared by the generator and the UI.
//
// Notes are modelled diatonically: a "step" is the index of a white-key
// letter counted from C0 (step = octave * 7 + letterIndex), which maps 1:1 to
// a staff position. An "alter" (-2..2) turns the letter into a sounding pitch.
// MuseScore spells notes with TPC (tonal pitch class) values: C = 14, G = 15,
// F = 13, each sharp adds 7, each flat subtracts 7.

var LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
var LETTER_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
var LETTER_FIFTHS = [0, 2, 4, -1, 1, 3, 5];
var SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B (letter indices)
var FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];  // B E A D G C F

var NAMING = {
    english: ["C", "D", "E", "F", "G", "A", "B"],
    german: ["C", "D", "E", "F", "G", "A", "H"],
    solfege: ["Do", "Re", "Mi", "Fa", "Sol", "La", "Si"]
};

// Staff geometry per clef: the step of the bottom and top staff lines.
var CLEFS = {
    treble: { name: "Treble", bottomLine: 30, topLine: 38, middle: 34 }, // E4..F5
    bass: { name: "Bass", bottomLine: 18, topLine: 26, middle: 22 },     // G2..A3
    alto: { name: "Alto", bottomLine: 24, topLine: 32, middle: 28 },     // F3..G4
    tenor: { name: "Tenor", bottomLine: 22, topLine: 30, middle: 26 },   // D3..E4
    // octave clefs (guitar, bass guitar): lines in sounding pitch
    guitar: { name: "Treble 8vb", bottomLine: 23, topLine: 31, middle: 27 }, // E3..F4
    bass8: { name: "Bass 8vb", bottomLine: 11, topLine: 19, middle: 15 }     // G1..A2
};

// Major keys by number of fifths (-7..7) and their relative minors.
var MAJOR_KEYS = ["Cb", "Gb", "Db", "Ab", "Eb", "Bb", "F", "C", "G", "D", "A", "E", "B", "F#", "C#"];
var MINOR_KEYS = ["Ab", "Eb", "Bb", "F", "C", "G", "D", "A", "E", "B", "F#", "C#", "G#", "D#", "A#"];

function letterOf(step) {
    return ((step % 7) + 7) % 7;
}

function octaveOf(step) {
    return Math.floor(step / 7);
}

function stepOf(letterIndex, octave) {
    return octave * 7 + letterIndex;
}

/** Alteration (-1, 0, 1) that the key signature applies to a letter. */
function keyAlter(fifths, letterIndex) {
    var i;
    if (fifths > 0) {
        for (i = 0; i < fifths; i++) {
            if (SHARP_ORDER[i] === letterIndex) {
                return 1;
            }
        }
    } else if (fifths < 0) {
        for (i = 0; i < -fifths; i++) {
            if (FLAT_ORDER[i] === letterIndex) {
                return -1;
            }
        }
    }
    return 0;
}

/** MIDI pitch of a diatonic step with alteration. C4 (step 28) = 60. */
function midiPitch(step, alter) {
    return 12 * (octaveOf(step) + 1) + LETTER_SEMITONES[letterOf(step)] + (alter || 0);
}

/** MuseScore tonal pitch class for a letter + alteration. */
function tpc(letterIndex, alter) {
    return 14 + LETTER_FIFTHS[letterIndex] + 7 * (alter || 0);
}

/** Inverse of tpc(): returns {letter, alter}. */
function fromTpc(t) {
    var offset = t - 14; // fifths from C
    var alter = Math.floor((offset + 1) / 7);
    var fifthsOfLetter = offset - 7 * alter;
    return { letter: LETTER_FIFTHS.indexOf(fifthsOfLetter), alter: alter };
}

/** Reconstruct the diatonic step from a MIDI pitch and its TPC spelling. */
function stepFromPitchTpc(pitch, t) {
    var sp = fromTpc(t);
    var natural = pitch - sp.alter; // pitch of the letter without alteration
    var octave = Math.floor(natural / 12) - 1;
    // B# / Cb can cross the octave boundary
    var semis = LETTER_SEMITONES[sp.letter];
    if (((natural % 12) + 12) % 12 !== semis) {
        // should not happen for consistent input, fall back to closest
        octave = Math.round((natural - semis) / 12) - 1;
    }
    return stepOf(sp.letter, octave);
}

function accidentalSymbol(alter) {
    switch (alter) {
    case -2: return "♭♭";
    case -1: return "♭";
    case 1: return "♯";
    case 2: return "×";
    default: return "";
    }
}

function letterName(letterIndex, naming) {
    return (NAMING[naming] || NAMING.english)[letterIndex];
}

/** Human readable name, e.g. "F#4" / "Fa♯". */
function noteName(step, alter, naming, withOctave) {
    var n = letterName(letterOf(step), naming);
    var acc = alter ? accidentalSymbol(alter) : "";
    if (naming === "german" && letterOf(step) === 6 && alter === -1) {
        n = "B";
        acc = "";
    }
    return n + acc + (withOctave ? String(octaveOf(step)) : "");
}

function keyName(fifths, minor) {
    var name = (minor ? MINOR_KEYS : MAJOR_KEYS)[fifths + 7];
    return name.replace("#", "♯").replace(/b$/, "♭") + (minor ? " minor" : " major");
}

/** Number of ledger lines needed for a step on a clef (0 if on the staff). */
function ledgerLines(step, clef) {
    var c = CLEFS[clef];
    if (step < c.bottomLine) {
        return Math.floor((c.bottomLine - step) / 2);
    }
    if (step > c.topLine) {
        return Math.floor((step - c.topLine) / 2);
    }
    return 0;
}

/** Steps reachable on a clef with up to `ledgers` ledger lines. */
function clefRange(clef, ledgers) {
    var c = CLEFS[clef];
    var extra = 2 * ledgers + 1; // spaces just outside the last ledger
    if (ledgers === 0) {
        extra = 1; // the space just below/above the staff
    }
    return { low: c.bottomLine - extra, high: c.topLine + extra };
}

/** Diatonic interval number between two steps (1 = unison, 2 = second...). */
function intervalNumber(stepA, stepB) {
    return Math.abs(stepA - stepB) + 1;
}

function intervalName(number) {
    var names = ["", "unison", "2nd", "3rd", "4th", "5th", "6th", "7th", "octave"];
    return number < names.length ? names[number] : number + "th";
}

/** Parse "E4" / "F#3" / "Bb5" into {step, alter}; null when invalid. */
function parseNote(text) {
    var m = /^\s*([A-Ga-g])([#b]{0,2})(-?\d)\s*$/.exec(text || "");
    if (!m) {
        return null;
    }
    var letter = "CDEFGAB".indexOf(m[1].toUpperCase());
    var alter = 0;
    for (var i = 0; i < m[2].length; i++) {
        alter += m[2][i] === "#" ? 1 : -1;
    }
    return { step: stepOf(letter, parseInt(m[3], 10)), alter: alter };
}

function stepToText(step) {
    return LETTERS[letterOf(step)] + octaveOf(step);
}
