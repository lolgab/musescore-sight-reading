.pragma library
.import "instruments.js" as Instruments

// Writes generated exercises into a MuseScore score and reads back what the
// user entered. Needs MuseScore 4.7+ (insertPart/removeParts/removeStaves).
//
// Every function takes `ms`, an object with the plugin API globals:
//   { score, newElement, removeElement, fraction, Element, Cursor, ClefType }
// The caller wraps edits in score.startCmd()/endCmd().

var PRACTICE_TAG = "sightReadingTrainer";
var ANSWER_PART_NAME = "Your notes";
var BARS_PER_LINE = 4;

var COLORS = {
    normal: "#000000",
    correct: "#1a9e3f",
    wrong: "#d62d20",
    current: "#1f6fd1",
    hidden: "#00000000"
};

function clefType(ms, clef) {
    switch (clef) {
    case "guitar": return ms.ClefType.G8_VB;
    case "tab": return ms.ClefType.TAB;
    case "bass8": return ms.ClefType.F8_VB;
    case "bass": return ms.ClefType.F;
    case "alto": return ms.ClefType.C3;
    case "tenor": return ms.ClefType.C4;
    default: return ms.ClefType.G;
    }
}

function isPracticeScore(score) {
    return score && score.metaTag(PRACTICE_TAG) === "1";
}

/** True when the score has no notes at all (safe to take over). */
function isEmptyScore(ms) {
    var c = ms.score.newCursor();
    for (var t = 0; t < ms.score.ntracks; t++) {
        c.track = t;
        c.rewind(ms.Cursor.SCORE_START);
        while (c.segment) {
            if (c.element && c.element.type === ms.Element.CHORD) {
                return false;
            }
            c.next();
        }
    }
    return true;
}

/**
 * Normalise the score structure: part 0 is the instrument (piano, guitar,
 * bass) holding the exercise staves, plus (guitar, bass) a tablature staff
 * linked to the first one when `withTab`; part 1 (optional) a one-staff part
 * named "Your notes" for answers, on tablature if asked for.
 * Parts are adjusted in place: replacing part 0 via insertPart + removeParts
 * crashes MuseScore 4.7 on the next layout/export.
 */
function rebuildParts(ms, clefs, withAnswer, instrument, answerTab, withTab) {
    var score = ms.score;
    var inst = Instruments.get(instrument);
    var mainId = inst.scoreId;
    var answerId = inst.scoreId; // tablature is a staff type set below
    var guard = 0;
    if (score.parts[0].instrumentId !== mainId) {
        // replacePart removes and re-inserts the part: with other parts
        // still in the score that corrupts staff order or crashes, so drop
        // them first (the answer part is recreated below)
        while (score.parts.length > 1 && guard++ < 64) {
            score.removeParts([score.parts[score.parts.length - 1]]);
        }
        score.replacePart(score.parts[0], mainId);
    }
    while (score.parts[0].staves.length > clefs.length && guard++ < 72) {
        var staves = score.parts[0].staves;
        score.removeStaves([staves[staves.length - 1]]);
    }
    while (score.parts[0].staves.length < clefs.length && guard++ < 16) {
        score.appendStaff(score.parts[0]);
    }
    // a fresh linked staff every time: a tablature staff left in the score
    // (by an earlier exercise or a template) may not be linked to the notes
    if (withTab && inst.tabStaffType) {
        var linked = score.appendLinkedStaff(score.parts[0].staves[0], score.parts[0]);
        score.setStaffType(linked, inst.tabStaffType);
    }

    var wanted = withAnswer ? 2 : 1;
    if (withAnswer && score.parts.length >= 2 && !isAnswerPart(score.parts[1], answerId)) {
        score.removeParts([score.parts[1]]);
    }
    while (score.parts.length > wanted && guard++ < 64) {
        score.removeParts([score.parts[score.parts.length - 1]]);
    }
    if (withAnswer && score.parts.length < 2) {
        score.insertPart(answerId, 1);
        var answerPart = score.parts[1];
        while (answerPart.staves.length > 1 && guard++ < 72) {
            score.removeStaves([answerPart.staves[answerPart.staves.length - 1]]);
        }
        score.setInstrumentName(answerPart, ms.fraction(0, 1), ANSWER_PART_NAME);
        score.setInstrumentAbbreviature(answerPart, ms.fraction(0, 1), "");
    }
    if (withAnswer && inst.tabStaffType) {
        if (!!score.parts[1].hasTabStaff !== !!answerTab) {
            score.setStaffType(score.parts[1].staves[0], answerTab ? inst.tabStaffType : 0);
        }
    }
}

function isAnswerPart(part, instrumentId) {
    return part.instrumentId === instrumentId && part.staves.length === 1 && part.longName === ANSWER_PART_NAME;
}

function setMeasureCount(ms, count) {
    var score = ms.score;
    if (score.nmeasures < count) {
        score.appendMeasures(count - score.nmeasures);
    }
    var guard = 0;
    while (score.nmeasures > count && guard++ < 1000) {
        ms.removeElement(score.lastMeasure);
    }
}

/**
 * Make every bar a plain bar of the current time signature:
 * - remove line/page/section breaks (a break after bar 1 leaves it alone,
 *   stretched across the whole system);
 * - reset user stretch;
 * - delete bars whose actual length differs from the time signature (a
 *   pickup or a bar resized in Measure properties). Changing to the same
 *   time signature does not re-bar them, so the exercise would be shifted
 *   and split with ties.
 * Returns true when a bar was deleted (the time signature may have gone
 * with it, so the caller adds it again).
 */
function normalizeMeasures(ms, num, den) {
    var score = ms.score;
    var want = ms.fraction(num, den).ticks;
    var m;
    for (m = score.firstMeasure; m; m = m.nextMeasure) {
        var breaks = [];
        for (var i = 0; i < m.elements.length; i++) {
            if (m.elements[i].type === ms.Element.LAYOUT_BREAK) {
                breaks.push(m.elements[i]);
            }
        }
        for (var j = 0; j < breaks.length; j++) {
            ms.removeElement(breaks[j]);
        }
        if (m.userStretch !== 1) {
            m.userStretch = 1;
        }
    }
    var removed = false;
    for (var guard = 0; guard < 200; guard++) {
        var odd = null;
        for (m = score.firstMeasure; m; m = m.nextMeasure) {
            if (m.ticks.ticks !== want) {
                odd = m;
                break;
            }
        }
        if (!odd) {
            break;
        }
        score.appendMeasures(1);
        ms.removeElement(odd);
        removed = true;
    }
    return removed;
}

/**
 * A line break after every `every` bars. Left to itself MuseScore fills
 * the first line and stretches the few bars left over across the whole
 * second line (8 bars of quarter notes: 6 + 2 huge ones).
 */
function addLineBreaks(ms, every) {
    var c = ms.score.newCursor();
    c.rewind(ms.Cursor.SCORE_START);
    for (var bar = 1; c.measure && c.measure.nextMeasure && bar < 1000; bar++) {
        if (bar % every === 0) {
            var b = ms.newElement(ms.Element.LAYOUT_BREAK);
            if (ms.LayoutBreak) {
                b.layoutBreakType = ms.LayoutBreak.LINE;
            }
            c.add(b); // goes to the cursor's bar
        }
        if (!c.nextMeasure()) {
            break;
        }
    }
}

function removeTempoTexts(ms) {
    var c = ms.score.newCursor();
    c.rewind(ms.Cursor.SCORE_START);
    if (!c.segment) {
        return;
    }
    var ann = c.segment.annotations;
    var doomed = [];
    for (var i = 0; i < ann.length; i++) {
        if (ann[i].type === ms.Element.TEMPO_TEXT) {
            doomed.push(ann[i]);
        }
    }
    for (var j = 0; j < doomed.length; j++) {
        ms.removeElement(doomed[j]);
    }
}

function addTempo(ms, bpm) {
    removeTempoTexts(ms);
    var c = ms.score.newCursor();
    c.rewind(ms.Cursor.SCORE_START);
    c.staffIdx = 0;
    var t = ms.newElement(ms.Element.TEMPO_TEXT);
    t.text = "<sym>metNoteQuarterUp</sym> = " + bpm;
    c.add(t);
    t.tempo = bpm / 60;
    t.tempoFollowText = true;
}

function addTimeSig(ms, num, den) {
    var c = ms.score.newCursor();
    c.rewind(ms.Cursor.SCORE_START);
    c.staffIdx = 0;
    var ts = ms.newElement(ms.Element.TIMESIG);
    ts.timesig = ms.fraction(num, den);
    c.add(ts);
}

function addKeySig(ms, staffIdx, fifths) {
    var c = ms.score.newCursor();
    c.staffIdx = staffIdx;
    c.rewind(ms.Cursor.SCORE_START);
    var ks = ms.newElement(ms.Element.KEYSIG);
    ks.concertKey = fifths;
    ks.actualKey = fifths;
    c.add(ks);
}

function addClef(ms, staffIdx, clef) {
    var c = ms.score.newCursor();
    c.staffIdx = staffIdx;
    c.rewind(ms.Cursor.SCORE_START);
    var cl = ms.newElement(ms.Element.CLEF);
    cl.concertClefType = clefType(ms, clef);
    // bass guitar is a transposing instrument: written an octave higher in a
    // plain bass clef, F8vb only in concert pitch (as MuseScore defines it)
    cl.transposingClefType = clef === "bass8" ? ms.ClefType.F : clefType(ms, clef);
    c.add(cl);
}

/** Replace every chord of a staff with rests. */
function clearStaff(ms, staffIdx) {
    var c = ms.score.newCursor();
    for (var v = 0; v < 4; v++) {
        c.track = staffIdx * 4 + v;
        c.rewind(ms.Cursor.SCORE_START);
        var doomed = [];
        while (c.segment) {
            if (c.element && c.element.type === ms.Element.CHORD) {
                doomed.push(c.element);
            }
            c.next();
        }
        for (var i = 0; i < doomed.length; i++) {
            ms.removeElement(doomed[i]);
        }
    }
}

/** Write the events of one staff (voice 1) from the start of the score. */
function writeStaff(ms, staffIdx, events) {
    var c = ms.score.newCursor();
    c.track = staffIdx * 4;
    c.rewind(ms.Cursor.SCORE_START);
    for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        c.setDuration(ev.n, ev.d);
        if (ev.rest) {
            c.addRest();
        } else {
            c.addNote(ev.notes[0].pitch, false);
            for (var k = 1; k < ev.notes.length; k++) {
                c.addNote(ev.notes[k].pitch, true);
            }
        }
    }
    respell(ms, staffIdx, events);
}

/** Second pass: apply the generator's spelling (tpc) to the written notes. */
function respell(ms, staffIdx, events) {
    var c = ms.score.newCursor();
    c.track = staffIdx * 4;
    c.rewind(ms.Cursor.SCORE_START);
    var i = 0;
    while (c.segment && i < events.length) {
        var el = c.element;
        if (el && (el.type === ms.Element.CHORD || el.type === ms.Element.REST)) {
            var ev = events[i];
            if (el.type === ms.Element.CHORD && !ev.rest) {
                for (var n = 0; n < el.notes.length; n++) {
                    var note = el.notes[n];
                    for (var k = 0; k < ev.notes.length; k++) {
                        if (ev.notes[k].pitch === note.pitch) {
                            note.tpc1 = ev.notes[k].tpc;
                            note.tpc2 = ev.notes[k].tpc;
                        }
                    }
                }
            }
            i++;
        }
        c.next();
    }
}

/**
 * Write a generated exercise into the current score.
 * opts: { tempo, answerStaff, title, instrument ("piano"), answerTab }
 * Returns { exerciseStaves, answerStaff } (staff indices).
 */
function writeExercise(ms, exercise, opts) {
    var score = ms.score;
    var clefs = [];
    for (var s = 0; s < exercise.staves.length; s++) {
        clefs.push(exercise.staves[s].clef);
    }
    score.setMetaTag(PRACTICE_TAG, "1");
    if (opts.title) {
        score.setMetaTag("workTitle", opts.title);
    }

    var inst = Instruments.get(opts.instrument);
    var answerTab = !!opts.answerStaff && !!opts.answerTab && !!inst.tabId;
    var withTab = !!opts.withTab && !!inst.tabStaffType && clefs.length === 1;
    rebuildParts(ms, clefs, !!opts.answerStaff, opts.instrument || "piano", answerTab, withTab);
    var tabStaff = withTab ? clefs.length : -1;
    var answerIdx = clefs.length + (withTab ? 1 : 0);
    // a new time signature re-bars existing measures: fix the count afterwards
    addTimeSig(ms, exercise.timeSig.num, exercise.timeSig.den);
    setMeasureCount(ms, exercise.measures);
    if (normalizeMeasures(ms, exercise.timeSig.num, exercise.timeSig.den)) {
        addTimeSig(ms, exercise.timeSig.num, exercise.timeSig.den);
        setMeasureCount(ms, exercise.measures);
    }
    addLineBreaks(ms, BARS_PER_LINE);

    var total = answerIdx + (opts.answerStaff ? 1 : 0);
    for (var st = 0; st < total; st++) {
        if (st === tabStaff) {
            // linked: clef set below; a new linked staff can keep the
            // previous exercise's key, so set it here too
            addKeySig(ms, st, exercise.keyFifths);
            continue;
        }
        if (answerTab && st === answerIdx) {
            addClef(ms, st, "tab"); // replaces a notation clef left from before; no key signature
            continue;
        }
        var clef = st < clefs.length ? clefs[st] : (clefs.length === 1 ? clefs[0] : "treble");
        addClef(ms, st, clef);
        addKeySig(ms, st, exercise.keyFifths);
    }
    if (opts.answerStaff) {
        clearStaff(ms, answerIdx);
    }
    if (opts.tempo) {
        addTempo(ms, opts.tempo);
    }
    for (var w = 0; w < clefs.length; w++) {
        writeStaff(ms, w, exercise.staves[w].events);
    }
    if (withTab) {
        setTabClef(ms, tabStaff);
        fingerTab(ms, tabStaff, exercise.staves[0], opts.instrument);
    }
    // the tablature counts as an exercise staff: it is coloured and hidden
    // (read ahead, memory mode) together with the notes
    return { exerciseStaves: answerIdx, answerStaff: opts.answerStaff ? answerIdx : -1 };
}

/**
 * A linked staff copies the notes staff's clef. Adding a TAB clef would be
 * copied back to the notes staff, so change the copy's type instead.
 */
function setTabClef(ms, staffIdx) {
    var c = ms.score.newCursor();
    c.track = staffIdx * 4;
    c.rewind(ms.Cursor.SCORE_START);
    var seg = c.segment;
    while (seg && seg.tick === 0) {
        var el = seg.elementAt(staffIdx * 4);
        if (el && el.type === ms.Element.CLEF) {
            el.concertClefType = ms.ClefType.TAB;
            el.transposingClefType = ms.ClefType.TAB;
        }
        seg = seg.prev;
    }
}

/**
 * Put the linked tablature's notes on the strings and frets of the
 * exercise's position (MuseScore picks the lowest frets on its own).
 */
function fingerTab(ms, staffIdx, staff, instrument) {
    var c = ms.score.newCursor();
    c.track = staffIdx * 4;
    c.rewind(ms.Cursor.SCORE_START);
    var events = staff.events;
    var i = 0;
    while (c.segment && i < events.length) {
        var el = c.element;
        if (el && (el.type === ms.Element.CHORD || el.type === ms.Element.REST)) {
            var ev = events[i];
            if (el.type === ms.Element.CHORD && !ev.rest) {
                var pitches = [];
                for (var n = 0; n < el.notes.length; n++) {
                    pitches.push(el.notes[n].pitch);
                }
                var spots = Instruments.fingerChord(instrument, pitches, staff.position, staff.strings);
                for (var k = 0; spots && k < el.notes.length; k++) {
                    if (spots[k]) {
                        el.notes[k].string = spots[k].string - 1; // MuseScore counts from 0
                        el.notes[k].fret = spots[k].fret;
                    }
                }
            }
            i++;
        }
        c.next();
    }
}

/** Chord on `staffIdx` (voice 1) starting exactly at `tick`, or null. */
function chordAt(ms, staffIdx, tick) {
    var c = ms.score.newCursor();
    c.track = staffIdx * 4;
    c.rewindToTick(tick);
    if (c.segment && c.tick === tick && c.element && c.element.type === ms.Element.CHORD) {
        return c.element;
    }
    return null;
}

/** Colour the exercise notes of an onset. */
function colorOnset(ms, onset, nStaves, color) {
    for (var s = 0; s < nStaves; s++) {
        var chord = chordAt(ms, s, onset.tick);
        if (chord) {
            for (var i = 0; i < chord.notes.length; i++) {
                chord.notes[i].color = color;
            }
        }
    }
}

/** Reset the colour of every note on the given staves. */
function resetColors(ms, nStaves) {
    var c = ms.score.newCursor();
    for (var s = 0; s < nStaves; s++) {
        c.track = s * 4;
        c.rewind(ms.Cursor.SCORE_START);
        while (c.segment) {
            if (c.element && c.element.type === ms.Element.CHORD) {
                for (var i = 0; i < c.element.notes.length; i++) {
                    c.element.notes[i].color = COLORS.normal;
                }
            }
            c.next();
        }
    }
}

/** Show or hide the notes of a measure range (read-ahead / memory mode). */
function setMeasuresVisible(ms, nStaves, measureTicks, fromMeasure, toMeasure, visible) {
    var c = ms.score.newCursor();
    for (var s = 0; s < nStaves; s++) {
        c.track = s * 4;
        c.rewind(ms.Cursor.SCORE_START);
        while (c.segment) {
            var m = Math.floor(c.tick / measureTicks);
            var el = c.element;
            if (m >= fromMeasure && m <= toMeasure && el) {
                if (el.type === ms.Element.CHORD) {
                    for (var i = 0; i < el.notes.length; i++) {
                        el.notes[i].visible = visible;
                    }
                    if (el.stem) {
                        el.stem.visible = visible;
                    }
                    if (el.beam) {
                        el.beam.visible = visible;
                    }
                } else if (el.type === ms.Element.REST) {
                    el.visible = visible;
                }
            }
            c.next();
        }
    }
}

/**
 * Describe the note the user just entered, from the current selection.
 * Returns { track, tick, pitches: [], key } or null.
 */
function enteredChord(ms) {
    var sel = ms.score.selection;
    if (!sel || sel.elements.length !== 1) {
        return null;
    }
    var note = sel.elements[0];
    if (note.type !== ms.Element.NOTE) {
        return null;
    }
    var chord = note.parent;
    if (!chord || chord.type !== ms.Element.CHORD) {
        return null;
    }
    return describeChord(chord, note.track);
}

/** { track, tick, pitches, chord, key } for a chord. */
function describeChord(chord, track) {
    var seg = chord.parent;
    var tick = seg && seg.tick !== undefined ? seg.tick : -1;
    var pitches = [];
    for (var i = 0; i < chord.notes.length; i++) {
        pitches.push(chord.notes[i].pitch);
    }
    pitches.sort(function (a, b) { return a - b; });
    return {
        track: track,
        tick: tick,
        pitches: pitches,
        chord: chord,
        // eid tells apart a re-entered chord with the same pitches
        key: (chord.eid || "") + ":" + track + ":" + tick + ":" + pitches.join(",")
    };
}

/**
 * Point MuseScore's note input at `tick` on `staffIdx` with a duration, so
 * the next note the user plays lands there.
 */
function steerInput(ms, staffIdx, tick, n, d) {
    var c = ms.score.newCursor();
    c.inputStateMode = ms.Cursor.INPUT_STATE_SYNC_WITH_SCORE;
    c.track = staffIdx * 4;
    c.rewindToTick(tick);
    if (n && d) {
        c.setDuration(n, d);
    }
}

/**
 * Write `pitch` into a staff at `tick` with the given duration (replacing
 * what is there), or add it to the chord at `tick`. Used for answers given on
 * the plugin's own fretboard. Returns describeChord() of the result.
 */
function enterNote(ms, staffIdx, tick, n, d, pitch, addToChord) {
    var c = ms.score.newCursor();
    c.track = staffIdx * 4;
    c.rewindToTick(tick);
    if (addToChord && c.element && c.element.type === ms.Element.CHORD) {
        c.addNote(pitch, true);
    } else {
        c.setDuration(n, d);
        c.addNote(pitch, false);
    }
    var chord = chordAt(ms, staffIdx, tick);
    return chord ? describeChord(chord, staffIdx * 4) : null;
}

/** Select the chord/rest at `tick` on a staff (MIDI key then starts input). */
function selectAt(ms, staffIdx, tick) {
    var c = ms.score.newCursor();
    c.track = staffIdx * 4;
    c.rewindToTick(tick);
    if (c.element) {
        var el = c.element;
        var target = el.type === ms.Element.CHORD ? el.notes[0] : el;
        ms.score.selection.select(target, false);
        return true;
    }
    return false;
}

/** Write a single note (flash card) as a whole-measure value in measure 1. */
function writeFlashCard(ms, clef, fifths, note, opts) {
    var exercise = {
        measures: 1,
        timeSig: { num: 4, den: 4 },
        keyFifths: fifths,
        staves: [{ clef: clef, events: [{ n: 1, d: 1, rest: false, notes: [note] }] }]
    };
    return writeExercise(ms, exercise, opts || {});
}
