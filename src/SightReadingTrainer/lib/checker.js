.pragma library

// Compares what the user played with what the exercise expects.
// Grading is pitch-only: notes entered in MuseScore's step-time note input
// carry no real-time information.

function pitchClass(p) {
    return ((p % 12) + 12) % 12;
}

/**
 * Compare a chord the user played against the expected chord.
 * @param expected array of MIDI pitches
 * @param played   array of MIDI pitches
 * @param octaveInsensitive accept the right note in any octave
 * @returns {correct, missing: [], wrong: []}
 */
function compareChord(expected, played, octaveInsensitive) {
    var norm = octaveInsensitive ? pitchClass : function (p) { return p; };
    var exp = [];
    var got = [];
    var i;
    for (i = 0; i < expected.length; i++) {
        exp.push(norm(expected[i]));
    }
    for (i = 0; i < played.length; i++) {
        got.push(norm(played[i]));
    }
    var missing = [];
    var wrong = [];
    for (i = 0; i < exp.length; i++) {
        if (got.indexOf(exp[i]) < 0) {
            missing.push(expected[i]);
        }
    }
    for (i = 0; i < got.length; i++) {
        if (exp.indexOf(got[i]) < 0) {
            wrong.push(played[i]);
        }
    }
    return { correct: missing.length === 0 && wrong.length === 0, missing: missing, wrong: wrong };
}

/** Is `played` a (possibly incomplete) subset of the expected chord? */
function isPartialChord(expected, played, octaveInsensitive) {
    var r = compareChord(expected, played, octaveInsensitive);
    return r.wrong.length === 0 && r.missing.length > 0;
}

/**
 * Wait-mode session: walks through an expected sequence of chords.
 * State is a plain object so QML can keep it in a `var` property.
 */
function newSession(sequence, options) {
    options = options || {};
    return {
        sequence: sequence,             // [{ notes: [{pitch, ...}], ... }]
        index: 0,                       // next chord to play
        attempts: 0,                    // wrong attempts on the current chord
        correctFirstTry: 0,
        mistakes: [],                   // { index, expected: [], played: [] }
        retryOnError: options.retryOnError !== false,
        octaveInsensitive: !!options.octaveInsensitive,
        startedAt: options.now || 0,
        lastAt: options.now || 0,
        reactionMs: [],
        finished: sequence.length === 0
    };
}

function expectedPitches(item) {
    var out = [];
    for (var i = 0; i < item.notes.length; i++) {
        out.push(item.notes[i].pitch);
    }
    return out;
}

/**
 * Feed one played chord. Returns
 * { status: "correct"|"wrong"|"partial"|"done", index, result }
 * where index is the chord the input was graded against.
 */
function play(session, playedPitches, now) {
    if (session.finished) {
        return { status: "done", index: session.index };
    }
    var idx = session.index;
    var item = session.sequence[idx];
    var exp = expectedPitches(item);
    var r = compareChord(exp, playedPitches, session.octaveInsensitive);
    if (!r.correct && r.wrong.length === 0) {
        return { status: "partial", index: idx, result: r };
    }
    if (now) {
        session.reactionMs.push(now - session.lastAt);
        session.lastAt = now;
    }
    if (r.correct) {
        if (session.attempts === 0) {
            session.correctFirstTry += 1;
        }
        session.attempts = 0;
        session.index += 1;
        session.finished = session.index >= session.sequence.length;
        return { status: "correct", index: idx, result: r };
    }
    session.mistakes.push({ index: idx, expected: exp, played: playedPitches.slice() });
    session.attempts += 1;
    if (!session.retryOnError) {
        session.attempts = 0;
        session.index += 1;
        session.finished = session.index >= session.sequence.length;
    }
    return { status: "wrong", index: idx, result: r };
}

function summary(session) {
    var total = session.sequence.length;
    var ms = 0;
    for (var i = 0; i < session.reactionMs.length; i++) {
        ms += session.reactionMs[i];
    }
    var elapsed = session.lastAt - session.startedAt;
    return {
        total: total,
        correct: session.correctFirstTry,
        accuracy: total ? session.correctFirstTry / total : 0,
        mistakes: session.mistakes.length,
        avgReactionMs: session.reactionMs.length ? ms / session.reactionMs.length : 0,
        notesPerMinute: elapsed > 0 ? session.index / (elapsed / 60000) : 0,
        elapsedMs: elapsed
    };
}
