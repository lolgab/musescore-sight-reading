.pragma library

// Practice statistics: per-note accuracy and reaction time, session history,
// daily streak and weak-spot weighting for adaptive drills.
//
// The whole state is a plain JSON object so it can be persisted as a string
// in the plugin settings.

var MAX_SESSIONS = 500;

function empty() {
    return {
        version: 1,
        notes: {},      // key -> { seen, correct, totalMs, confusions: { name: count } }
        sessions: [],   // { date, mode, level, correct, total, ms }
        days: {},       // "YYYY-MM-DD" -> practised milliseconds
        best: {}        // mode -> best score
    };
}

function parse(text) {
    if (!text) {
        return empty();
    }
    try {
        var s = JSON.parse(text);
        var e = empty();
        for (var k in e) {
            if (s[k] === undefined) {
                s[k] = e[k];
            }
        }
        return s;
    } catch (err) {
        return empty();
    }
}

function serialize(stats) {
    return JSON.stringify(stats);
}

function dayKey(date) {
    var d = date || new Date();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
}

/** Key used for per-note statistics, e.g. "treble:E4". */
function noteKey(clef, name) {
    return clef + ":" + name;
}

/** Record one answer. `answeredName` is what the user played/picked. */
function recordAnswer(stats, key, correct, ms, answeredName) {
    var n = stats.notes[key];
    if (!n) {
        n = stats.notes[key] = { seen: 0, correct: 0, totalMs: 0, confusions: {} };
    }
    n.seen += 1;
    if (correct) {
        n.correct += 1;
    } else if (answeredName) {
        n.confusions[answeredName] = (n.confusions[answeredName] || 0) + 1;
    }
    if (ms > 0 && ms < 60000) {
        n.totalMs += ms;
    }
}

function recordSession(stats, session, now) {
    now = now || new Date();
    session.date = now.getTime();
    stats.sessions.push(session);
    if (stats.sessions.length > MAX_SESSIONS) {
        stats.sessions.splice(0, stats.sessions.length - MAX_SESSIONS);
    }
    var key = dayKey(now);
    stats.days[key] = (stats.days[key] || 0) + Math.max(0, session.ms || 0);
    var score = session.score !== undefined ? session.score : session.correct;
    var isBest = stats.best[session.mode] === undefined || score > stats.best[session.mode];
    if (isBest) {
        stats.best[session.mode] = score;
    }
    return isBest;
}

function accuracy(entry) {
    return entry && entry.seen ? entry.correct / entry.seen : null;
}

function avgMs(entry) {
    return entry && entry.seen ? entry.totalMs / entry.seen : null;
}

/**
 * Adaptive weight for picking a note: unseen notes are slightly favoured,
 * notes with errors or slow answers much more so (weak-spot review).
 */
function weight(stats, key) {
    var n = stats.notes[key];
    if (!n || n.seen === 0) {
        return 2;
    }
    var errorRate = 1 - n.correct / n.seen;
    var slow = Math.min(1, Math.max(0, (avgMs(n) - 1500) / 3000));
    var confidence = Math.min(1, n.seen / 10);
    return 1 + confidence * (6 * errorRate + 2 * slow) + (1 - confidence);
}

/** Most frequent wrong answer for a note, or "". */
function topConfusion(stats, key) {
    var n = stats.notes[key];
    if (!n) {
        return "";
    }
    var best = "";
    var count = 0;
    for (var k in n.confusions) {
        if (n.confusions[k] > count) {
            best = k;
            count = n.confusions[k];
        }
    }
    return best;
}

/** Consecutive practice days ending today (or yesterday). */
function streak(stats, now) {
    now = now || new Date();
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var days = 0;
    if (!stats.days[dayKey(d)]) {
        d.setDate(d.getDate() - 1); // today not practised yet: streak still alive
    }
    while (stats.days[dayKey(d)]) {
        days += 1;
        d.setDate(d.getDate() - 1);
    }
    return days;
}

function minutesToday(stats, now) {
    return Math.round((stats.days[dayKey(now)] || 0) / 60000);
}

/** Recent accuracies (0..1) of sessions matching mode and level. */
function recentAccuracies(stats, mode, level, limit) {
    var out = [];
    for (var i = stats.sessions.length - 1; i >= 0 && out.length < (limit || 10); i--) {
        var s = stats.sessions[i];
        if (s.mode === mode && s.level === level && s.total > 0) {
            out.unshift(s.correct / s.total);
        }
    }
    return out;
}

/** Last `limit` sessions as {accuracy, date} for the history chart. */
function history(stats, limit) {
    var out = [];
    var start = Math.max(0, stats.sessions.length - (limit || 30));
    for (var i = start; i < stats.sessions.length; i++) {
        var s = stats.sessions[i];
        out.push({ accuracy: s.total ? s.correct / s.total : 0, date: s.date, mode: s.mode });
    }
    return out;
}

/** Weakest notes, sorted by accuracy then speed. */
function weakest(stats, limit) {
    var list = [];
    for (var k in stats.notes) {
        var n = stats.notes[k];
        if (n.seen >= 3) {
            list.push({ key: k, accuracy: n.correct / n.seen, avgMs: avgMs(n), confusion: topConfusion(stats, k) });
        }
    }
    list.sort(function (a, b) {
        return a.accuracy - b.accuracy || b.avgMs - a.avgMs;
    });
    return list.slice(0, limit || 5);
}
