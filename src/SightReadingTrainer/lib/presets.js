.pragma library
.import "theory.js" as Theory
.import "generator.js" as Gen
.import "instruments.js" as Instruments

// Custom exercise settings ("forms") and the user's saved presets.
//
// A form is what the Custom settings panel edits: flat fields the controls
// bind to, rates as whole percentages. It can start from any level or saved
// preset (fromOptions), and turns back into generator options (toOptions).
//
// Guitar and bass forms describe the range as a fretboard position and a set
// of strings instead of clef + ledger lines.
//
// `staves` keeps the exact ranges of the level the form started from (a level
// may use a narrower range than "staff + N ledger lines", e.g. the C
// position). It is dropped as soon as the clef or ledger lines are edited.
// `base` carries generator options the panel does not show (stepwiseBias,
// chordIntervals, a rhythm drill's noteSet...), so a level's character
// survives the round trip.

var MAX_LEDGERS = 5;

function copy(value) {
    return JSON.parse(JSON.stringify(value));
}

/** Staff ranges for a clef choice ("grand" = treble + bass). */
function stavesFor(clef, ledgers) {
    if (clef === "grand") {
        var t = Theory.clefRange("treble", ledgers);
        var b = Theory.clefRange("bass", ledgers);
        return [{ clef: "treble", low: t.low, high: t.high }, { clef: "bass", low: b.low, high: b.high }];
    }
    var r = Theory.clefRange(clef, ledgers);
    return [{ clef: clef, low: r.low, high: r.high }];
}

/** Fewest ledger lines whose clefRange covers the staff's range. */
function ledgersFor(staff) {
    var c = Theory.CLEFS[staff.clef];
    var beyond = Math.max(0, c.bottomLine - staff.low, staff.high - c.topLine);
    if (beyond <= 1) {
        return 0;
    }
    return Math.min(MAX_LEDGERS, Math.ceil((beyond - 1) / 2));
}

function percent(rate) {
    return Math.round((rate || 0) * 100);
}

/** Form for generator options (a level's opts), a tempo and an instrument. */
function fromOptions(opts, tempo, instrument) {
    var o = Gen.merge(Gen.defaultOptions(), opts || {});
    var staves = copy(o.staves);
    instrument = instrument || "piano";
    var ledgers = 0;
    for (var i = 0; i < staves.length; i++) {
        ledgers = Math.max(ledgers, ledgersFor(staves[i]));
    }
    return {
        instrument: instrument,
        clef: staves.length > 1 ? "grand" : staves[0].clef,
        ledgers: ledgers,
        position: staves[0].position || 1,
        strings: staves[0].strings ? copy(staves[0].strings) : Instruments.allStrings(instrument),
        staves: staves,
        keyFifths: o.keyFifths,
        minor: !!o.minor,
        timeSig: o.timeSig,
        measures: o.measures,
        durations: copy(o.durations),
        maxInterval: o.maxInterval,
        rests: percent(o.restRate),
        accidentals: percent(o.accidentalRate),
        chords: percent(o.chordRate),
        syncopation: !!o.syncopation,
        fiveFinger: !!o.fiveFinger,
        tempo: tempo || 60,
        base: { stepwiseBias: o.stepwiseBias, chordIntervals: copy(o.chordIntervals), noteSet: o.noteSet ? copy(o.noteSet) : null }
    };
}

function fromLevel(level, instrument) {
    return fromOptions(level.opts, level.tempo, instrument);
}

function instrumentOf(form) {
    return form.instrument || "piano";
}

/** Generator options for a form. */
function toOptions(form) {
    var o = Gen.merge(Gen.defaultOptions(), form.base || {});
    if (form.staves) {
        o.staves = copy(form.staves);
    } else if (Instruments.isFretted(instrumentOf(form))) {
        var strings = form.strings && form.strings.length ? form.strings : Instruments.allStrings(instrumentOf(form));
        o.staves = [Instruments.positionStaff(instrumentOf(form), form.position || 1, strings)];
    } else {
        o.staves = stavesFor(form.clef, form.ledgers);
    }
    o.keyFifths = form.keyFifths;
    o.minor = form.minor;
    o.timeSig = form.timeSig;
    o.measures = form.measures;
    o.durations = form.durations.length > 0 ? copy(form.durations) : ["4"];
    o.maxInterval = form.maxInterval;
    o.restRate = form.rests / 100;
    o.accidentalRate = form.accidentals / 100;
    o.chordRate = form.chords / 100;
    o.syncopation = form.syncopation;
    o.fiveFinger = form.fiveFinger;
    return o;
}

/** Copy of `form` with one field changed. */
function withField(form, field, value) {
    var f = copy(form);
    f[field] = value;
    if (field === "clef" || field === "ledgers" || field === "position" || field === "strings") {
        f.staves = null;
        // a rhythm drill's single note gives way to the newly chosen range
        if (f.base) {
            f.base.noteSet = null;
        }
    }
    return f;
}

/** Copy of `form` with duration `key` switched on or off. */
function toggleDuration(form, key) {
    var f = copy(form);
    var i = f.durations.indexOf(key);
    if (i >= 0) {
        f.durations.splice(i, 1);
    } else {
        f.durations.push(key);
    }
    return f;
}

/** Copy of `form` with string `n` switched on or off (at least one stays on). */
function toggleString(form, n) {
    var strings = (form.strings || Instruments.allStrings(instrumentOf(form))).slice();
    var i = strings.indexOf(n);
    if (i >= 0) {
        if (strings.length === 1) {
            return copy(form);
        }
        strings.splice(i, 1);
    } else {
        strings.push(n);
        strings.sort(function (a, b) { return a - b; });
    }
    return withField(form, "strings", strings);
}

/** "C4–G4", or "E4–F5 / G2–A3" for two staves. */
function rangeText(form) {
    var staves = toOptions(form).staves;
    var parts = [];
    for (var i = 0; i < staves.length; i++) {
        parts.push(Theory.stepToText(staves[i].low) + "–" + Theory.stepToText(staves[i].high));
    }
    return parts.join(" / ");
}

/** Parse a stored form; `fallback` when missing or unreadable. */
function parseForm(text, fallback) {
    try {
        var f = JSON.parse(text);
        if (f && f.clef && f.durations) {
            return f;
        }
    } catch (e) {
        // fall through
    }
    return fallback;
}

// ------------------------------------------------------------ saved presets
// A list of { name, form }, stored as JSON. A preset belongs to the
// instrument of its form.

function forInstrument(list, instrument) {
    return list.filter(function (p) { return instrumentOf(p.form) === instrument; });
}

function parseList(text) {
    try {
        var list = JSON.parse(text);
        if (Array.isArray(list)) {
            return list.filter(function (p) { return p && p.name && p.form; });
        }
    } catch (e) {
        // fall through
    }
    return [];
}

// Presets belong to an instrument: names only clash within one instrument.
// Without `instrument` every preset matches (old callers, tests).
function same(preset, name, instrument) {
    return preset.name === name && (instrument === undefined || instrumentOf(preset.form) === instrument);
}

function find(list, name, instrument) {
    for (var i = 0; i < list.length; i++) {
        if (same(list[i], name, instrument)) {
            return list[i];
        }
    }
    return null;
}

/** New list with `form` saved under `name` (replacing that instrument's preset of that name). */
function upsert(list, name, form) {
    var out = copy(list);
    var entry = { name: name, form: copy(form) };
    for (var i = 0; i < out.length; i++) {
        if (same(out[i], name, instrumentOf(form))) {
            out[i] = entry;
            return out;
        }
    }
    out.push(entry);
    return out;
}

function remove(list, name, instrument) {
    return copy(list).filter(function (p) { return !same(p, name, instrument); });
}
