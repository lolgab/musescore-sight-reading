.pragma library

// Notices when MuseScore's playback has played the score to the end.
//
// The plugin API has no playback signals. The trainer reads MuseScore's own
// playback toolbar model a few times a second: the position (0 at the
// start, 1 at the end) and whether it plays (the Play button shows Pause).
//
// MuseScore plays TAIL_SECS of silence after the last barline (so the last
// notes can ring) and then stops by itself. The trainer knows where the
// last barline is (`endAt`, a position) and treats reaching it as the end,
// so the next round starts without that silence.
//
// Without `endAt`, playback has ended when it stops after the last reading
// while playing was in the last few percent (one poll can fall just before
// the end). Stopping earlier does not count.
//
// Without the playing state (`playing` null) only the position is used:
// after moving forward, it stands still at the end or jumps back to the
// start from the end.

var TAIL_SECS = 3;    // MuseScore's PLAYBACK_TAIL_SECS (notationplayback.cpp)
var LEAD_SECS = 0.03; // act this early: the next poll would come too late
var AT_END = 0.99;    // standing still from here = ended
var NEAR_END = 0.95;  // stopping or jumping back to the start from here = ended
var STILL_MS = 250;   // how long the position must stand still

function watcher() {
    return { last: null, armed: false, movedAt: 0, wasPlaying: false, lastPlaying: 0, done: false };
}

/**
 * Position (0..1) of the last barline: `musicSecs` of music followed by
 * MuseScore's silent tail, minus a little lead.
 */
function endPosition(musicSecs) {
    if (!(musicSecs > 0)) {
        return null;
    }
    return Math.max(0, musicSecs - LEAD_SECS) / (musicSecs + TAIL_SECS);
}

/** Seconds of music: `quarters` quarter notes at `bpm`, playback speed `speed` (1 = 100 %). */
function musicSeconds(quarters, bpm, speed) {
    if (!(quarters > 0) || !(bpm > 0)) {
        return 0;
    }
    return quarters * 60 / bpm / (speed > 0 ? speed : 1);
}

/**
 * Feed the current state at time `now` (ms): `playing` (true, false or
 * null when unknown), the position (0..1) and the last barline's position
 * (`endAt`, optional). Returns true once when playback has just reached
 * the end.
 */
function update(w, playing, position, now, endAt) {
    if (playing === true && endAt !== undefined && endAt !== null) {
        if (w.done && position < endAt - 0.05) {
            w.done = false; // played again from the start
        }
        if (!w.done && position >= endAt) {
            w.done = true;
            w.wasPlaying = false; // the stop that follows is not another end
            w.last = position;
            return true;
        }
    }
    if (playing === true || playing === false) {
        var ended = false;
        if (playing) {
            w.wasPlaying = true;
            w.lastPlaying = position;
        } else if (w.wasPlaying) {
            w.wasPlaying = false;
            ended = w.lastPlaying >= NEAR_END || position >= AT_END;
        }
        w.last = position;
        return ended;
    }
    return byPosition(w, position, now);
}

function byPosition(w, position, now) {
    var ended = false;
    if (w.last !== null && position > w.last && w.last < AT_END) {
        w.armed = true; // moving forward: playing
    }
    if (w.armed && w.last !== null) {
        if (w.last >= NEAR_END && position < w.last - 0.3) {
            ended = true; // MuseScore went back to the start
        } else if (position >= AT_END && position === w.last && now - w.movedAt >= STILL_MS) {
            ended = true; // stopped at the end
        }
    }
    if (position !== w.last) {
        w.movedAt = now;
    }
    if (ended) {
        w.armed = false;
    }
    w.last = position;
    return ended;
}

/** Forget what was seen (a new exercise changes the score's length). */
function reset(w) {
    w.last = null;
    w.armed = false;
    w.movedAt = 0;
    w.wasPlaying = false;
    w.lastPlaying = 0;
    w.done = false;
}

/**
 * Tempo of round `round` (1-based) when every round is `step` BPM faster,
 * kept within the trainer's tempo range (20..240).
 */
function roundTempo(base, step, round) {
    return Math.max(20, Math.min(240, base + step * (round - 1)));
}
