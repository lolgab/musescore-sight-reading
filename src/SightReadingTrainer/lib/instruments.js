.pragma library
.import "theory.js" as Theory

// Instruments the trainer can write for.
//
// Pitches are sounding MIDI pitches. Guitar is written an octave higher than
// it sounds (treble clef with an 8 below); bass guitar likewise (bass clef,
// 8 below). The trainer works in sounding pitch and lets the clef carry the
// octave, the same way MuseScore's guitar and bass instruments do.
//
// Strings are numbered like guitarists do: 1 = highest string.

var INSTRUMENTS = {
    piano: {
        key: "piano",
        name: "Piano",
        scoreId: "piano",
        tabId: "",
        tabStaffType: 0,
        clefs: ["treble", "bass", "grand", "alto", "tenor"],
        strings: [],
        frets: 0
    },
    guitar: {
        key: "guitar",
        name: "Guitar",
        scoreId: "guitar-nylon",
        tabId: "guitar-nylon-tablature",
        tabStaffType: 6, // StaffTypes::TAB_6COMMON
        clefs: ["guitar"],
        strings: [64, 59, 55, 50, 45, 40], // E4 B3 G3 D3 A2 E2 (string 1..6)
        frets: 15
    },
    bass: {
        key: "bass",
        name: "Bass",
        scoreId: "electric-bass",
        tabId: "electric-bass-4-str-tab",
        tabStaffType: 9, // StaffTypes::TAB_4COMMON
        clefs: ["bass8"],
        strings: [43, 38, 33, 28], // G2 D2 A1 E1 (string 1..4)
        frets: 15
    }
};

var KEYS = ["piano", "guitar", "bass"];

function get(key) {
    return INSTRUMENTS[key] || INSTRUMENTS.piano;
}

function isFretted(key) {
    return get(key).strings.length > 0;
}

/** String numbers 1..n of an instrument. */
function allStrings(key) {
    var out = [];
    for (var i = 1; i <= get(key).strings.length; i++) {
        out.push(i);
    }
    return out;
}

/**
 * Frets a hand covers in a position: the first finger sits on fret
 * `position`, one finger per fret. First position includes the open strings.
 */
function positionFrets(position) {
    if (position <= 1) {
        return { low: 0, high: 4 };
    }
    return { low: position, high: position + 3 };
}

/** Lowest and highest sounding pitch playable in a position on some strings. */
function positionPitchRange(key, position, strings) {
    var inst = get(key);
    var frets = positionFrets(position);
    var low = 999;
    var high = -1;
    for (var i = 0; i < strings.length; i++) {
        var open = inst.strings[strings[i] - 1];
        if (open === undefined) {
            continue;
        }
        low = Math.min(low, open + frets.low);
        high = Math.max(high, open + frets.high);
    }
    return { low: low, high: high };
}

/** Lowest natural step whose pitch is >= `pitch`. */
function stepAtOrAbove(pitch) {
    var s = Math.floor((pitch - 12) / 12) * 7 - 7;
    while (Theory.midiPitch(s, 0) < pitch) {
        s++;
    }
    return s;
}

/** Highest natural step whose pitch is <= `pitch`. */
function stepAtOrBelow(pitch) {
    var s = Math.floor((pitch - 12) / 12) * 7 + 14;
    while (Theory.midiPitch(s, 0) > pitch) {
        s--;
    }
    return s;
}

/**
 * Generator staff for a position: diatonic range plus the playable pitch
 * limits (lowPitch/highPitch keep key-signature notes like E♭ off a guitar
 * whose lowest note is E). The position and strings are kept so the custom
 * settings panel can show them again.
 */
function positionStaff(key, position, strings) {
    var inst = get(key);
    var range = positionPitchRange(key, position, strings);
    return {
        clef: inst.clefs[0],
        low: stepAtOrAbove(range.low),
        high: stepAtOrBelow(range.high),
        lowPitch: range.low,
        highPitch: range.high,
        position: position,
        strings: strings.slice(),
        instrument: key
    };
}

/** Every { string, fret } that plays `pitch` (frets 0..maxFret). */
function fretPositions(key, pitch, maxFret) {
    var inst = get(key);
    var limit = maxFret === undefined ? inst.frets : maxFret;
    var out = [];
    for (var i = 0; i < inst.strings.length; i++) {
        var fret = pitch - inst.strings[i];
        if (fret >= 0 && fret <= limit) {
            out.push({ string: i + 1, fret: fret });
        }
    }
    return out;
}

/**
 * Where to play the notes of a chord in a position: one { string, fret } per
 * pitch (same order), each on its own string. Prefers the position's frets
 * on the given strings, then the nearest frets; a pitch out of reach gets
 * null. Used to write the tablature under an exercise.
 */
function fingerChord(key, pitches, position, strings) {
    var frets = positionFrets(position || 1);
    var allowed = strings && strings.length ? strings : allStrings(key);
    function cost(spot) {
        var c = 0;
        if (spot.fret < frets.low) {
            c += frets.low - spot.fret;
        } else if (spot.fret > frets.high) {
            c += spot.fret - frets.high;
        }
        return c + (allowed.indexOf(spot.string) < 0 ? 10 : 0);
    }
    var best = null;
    var bestCost = Infinity;
    var chosen = [];
    function search(i, used, total) {
        if (total >= bestCost) {
            return;
        }
        if (i === pitches.length) {
            best = chosen.slice();
            bestCost = total;
            return;
        }
        var spots = fretPositions(key, pitches[i]);
        var any = false;
        for (var k = 0; k < spots.length; k++) {
            if (used[spots[k].string]) {
                continue;
            }
            any = true;
            used[spots[k].string] = true;
            chosen.push(spots[k]);
            search(i + 1, used, total + cost(spots[k]));
            chosen.pop();
            used[spots[k].string] = false;
        }
        if (!any) {
            chosen.push(null);
            search(i + 1, used, total + 100);
            chosen.pop();
        }
    }
    search(0, {}, 0);
    return best;
}

function pitchAt(key, string, fret) {
    return get(key).strings[string - 1] + fret;
}

/** "Pos. V" style label for a position (Roman numerals, as in guitar music). */
function positionLabel(position) {
    var romans = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV"];
    return romans[position] || String(position);
}

/** "strings 1–3", "all strings", "strings 4, 6" */
function stringsLabel(key, strings) {
    if (strings.length === get(key).strings.length) {
        return "all strings";
    }
    var sorted = strings.slice().sort(function (a, b) { return a - b; });
    var contiguous = sorted[sorted.length - 1] - sorted[0] === sorted.length - 1;
    if (sorted.length === 1) {
        return "string " + sorted[0];
    }
    return "strings " + (contiguous ? sorted[0] + "–" + sorted[sorted.length - 1] : sorted.join(", "));
}
