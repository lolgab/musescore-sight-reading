//=============================================================================
//  Sight Reading Trainer for MuseScore Studio 4.7+
//  https://github.com/lolgab/musescore-sight-reading
//
//  Copyright (C) 2026 the musescore-sight-reading contributors
//  Licensed under the GNU General Public License v3.0 (see LICENSE)
//=============================================================================
import QtQuick
import QtQuick.Layouts

import MuseScore 3.0
import Muse.Ui
import Muse.UiComponents

import "lib/theory.js" as Theory
import "lib/generator.js" as Gen
import "lib/levels.js" as Levels
import "lib/stats.js" as Stats
import "lib/checker.js" as Checker
import "lib/score.js" as ScoreIO
import "lib/presets.js" as Presets
import "lib/env.js" as Env
import "lib/instruments.js" as Instruments
import "lib/playback.js" as Playback
import "ui"

MuseScore {
    title: "Sight Reading Trainer"
    description: "Generates graded sight-reading exercises and note flash cards, checks what you play on a MIDI keyboard and tracks your progress."
    // x-release-please-start-version
    version: "0.3.0"
    // x-release-please-end
    pluginType: "dialog"
    requiresScore: true
    thumbnailName: "thumbnail.png"
    categoryCode: "composing-arranging-tools"
    // MuseScore sizes the plugin window from these, also while it is open.
    // The window always floats above the score, so compact view shrinks it
    // to a small bar that can sit in a corner.
    implicitWidth: 480
    implicitHeight: compact ? compactColumn.implicitHeight + 24 : 760

    id: root

    // ---------------------------------------------------------------- state
    property var stats: Stats.empty()
    property var exercise: null
    property bool rhythmOnly: false       // one repeated note: no per-note statistics
    property var onsetList: []
    property var session: null
    property int exerciseStaves: 0
    property int answerStaff: -1
    property string mode: "idle"          // idle | memorize | waiting | flash
    property string lastInputKey: ""
    property string statusText: ""
    property string resultText: ""
    property var recommendation: null
    property var pendingAction: null
    property int hiddenMeasure: -1
    property bool compact: pref("compact", false)
    property real memorizeEndsAt: 0
    property real now: Date.now()

    // instrument: piano, guitar or bass (see lib/instruments.js)
    property string instrument: Instruments.INSTRUMENTS[pref("instrument", "piano")] ? pref("instrument", "piano") : "piano"
    readonly property bool fretted: Instruments.isFretted(instrument)
    readonly property var openStrings: Instruments.get(instrument).strings
    readonly property var instrumentModel: [
        { text: qsTr("Piano"), value: "piano" },
        { text: qsTr("Guitar"), value: "guitar" },
        { text: qsTr("Bass guitar"), value: "bass" }
    ]

    // exercise selection and custom settings (see selectionModel)
    property var savedPresets: Presets.parseList(pref("presets", ""))
    property string selection: pref(prefKey("selection"), instrument === "piano" ? "L" + pref("level", 0) : "L0")
    property var customForm: loadCustomForm()
    // what the custom settings were loaded from (level, preset or last save):
    // anything different is an unsaved change worth asking about
    property string customBase: pref(prefKey("customBase"), "") || JSON.stringify(customForm)
    property var replacePrompt: null      // { kind: "select" | "enable", value }
    property string presetDraft: selection.charAt(0) === "P" ? selection.substring(1) : ""

    // on-screen fretboard input
    property var panelMarks: []
    // MuseScore's playback toolbar model: the only way to see where playback is
    property var playbackModel: null
    property var endWatch: Playback.watcher()
    // Keep going: round of the current exercise (1-based), its first and current tempo
    property int round: 1
    property int roundBase: 60
    property int playTempo: 60
    // Statistics key and level of the current exercise, fixed when it is made
    property var exerciseLevelId: null
    property int exerciseLevel: -1
    // Key, time signature and length of the exercise, for the status line
    property string exerciseInfo: ""
    // The score changed since the trainer last started playback: MuseScore
    // hands the changes to its audio thread only when playback starts
    property bool unsentEdits: false
    property int panelPartialTick: -1

    // flash cards
    property var flashCard: null           // { note, clef, key }
    property real flashShownAt: 0
    property real flashStartedAt: 0
    property real flashEndsAt: 0
    property int flashCorrect: 0
    property int flashTotal: 0
    property int flashStreak: 0
    property int flashBestStreak: 0
    property bool flashLocked: false
    property string flashFeedback: ""
    property int flashFeedbackPc: -1
    property bool flashFeedbackOk: true

    readonly property var clefModel: [
        { text: qsTr("Treble"), value: "treble" },
        { text: qsTr("Bass"), value: "bass" },
        { text: qsTr("Grand staff"), value: "grand" },
        { text: qsTr("Alto"), value: "alto" },
        { text: qsTr("Tenor"), value: "tenor" }
    ]
    readonly property var namingModel: [
        { text: "C D E", value: "english" },
        { text: "Do Re Mi", value: "solfege" },
        { text: "C D E … H", value: "german" }
    ]
    readonly property var keyModel: {
        var out = [];
        for (var f = -7; f <= 7; f++) {
            out.push({ text: Theory.keyName(f, false) + " / " + Theory.keyName(f, true), value: f });
        }
        return out;
    }
    readonly property var durationKeys: ["1", "2.", "2", "4.", "4", "8.", "8", "16"]
    readonly property var durationLabels: ["𝅝", "𝅗𝅥.", "𝅗𝅥", "♩.", "♩", "♪.", "♪", "𝅘𝅥𝅯"]

    // --------------------------------------------------------- persistence
    // No `category:` binding: the property initializers below read their
    // preferences before that binding is applied, so they would read the
    // top-level group and every setting would open at its default.
    Settings {
        id: prefs
    }

    function store() {
        var category = Env.settingsCategory();
        if (prefs.category !== category) {
            prefs.category = category;
        }
        return prefs;
    }

    function pref(key, fallback) {
        var v = store().value(key, fallback);
        if (v === undefined || v === null || v === "") {
            return fallback;
        }
        if (typeof fallback === "number") {
            return Number(v);
        }
        if (typeof fallback === "boolean") {
            return v === true || v === "true";
        }
        return v;
    }

    function setPref(key, value) {
        store().setValue(key, value);
    }

    // Per-instrument preference key (piano keeps the original names).
    function prefKey(base) {
        return instrument === "piano" ? base : base + "." + instrument;
    }

    function loadCustomForm() {
        var fallback = Presets.fromLevel(Levels.get(0, instrument), instrument);
        var form = Presets.parseForm(pref(prefKey("customForm"), ""), fallback);
        return Presets.instrumentOf(form) === instrument ? form : fallback;
    }

    function setInstrument(key) {
        if (key === instrument) {
            return;
        }
        stopAll();
        // the exercise in the score is for the old instrument: no "Try again"
        exercise = null;
        session = null;
        answerStaff = -1;
        panelMarks = [];
        instrument = key;
        setPref("instrument", key);
        selection = pref(prefKey("selection"), "L0");
        if (!selectedPreset() && selectedLevel() < 0) {
            selection = "L0";
        }
        customForm = loadCustomForm();
        customBase = pref(prefKey("customBase"), "") || JSON.stringify(customForm);
        replacePrompt = null;
        presetDraft = selectedPreset() ? selectedPreset().name : "";
        tempoControl.currentValue = selectionForm().tempo;
        recommendation = null;
        resultText = "";
        statusText = qsTr("Instrument: %1. The next exercise uses it.").arg(Instruments.get(key).name);
    }

    /** "E3 (guitar)" style label for a statistics key. */
    function statLabel(key) {
        var i = key.indexOf(":");
        var clef = key.substring(0, i);
        var names = { guitar: qsTr("guitar"), bass8: qsTr("bass guitar") };
        return key.substring(i + 1) + " " + (names[clef] || clef);
    }

    function saveStats() {
        setPref("stats", Stats.serialize(stats));
        statsChanged();
    }

    function ms() {
        return {
            score: curScore, newElement: newElement, removeElement: removeElement,
            fraction: fraction, Element: Element, Cursor: Cursor, ClefType: ClefType,
            LayoutBreak: LayoutBreak
        };
    }

    function namingSystem() {
        return namingModel[namingDropdown.currentIndex].value;
    }

    // ------------------------------------------------------ score ownership
    // Run `action` once the current score is ours to rewrite.
    function withPracticeScore(action) {
        if (!curScore) {
            statusText = qsTr("Open or create a score first (File › New).");
            return;
        }
        if (ScoreIO.isPracticeScore(curScore) || ScoreIO.isEmptyScore(ms())) {
            action();
            return;
        }
        pendingAction = action;
    }

    function confirmPending(ok) {
        var action = pendingAction;
        pendingAction = null;
        if (ok && action) {
            action();
        }
    }

    function edit(label, fn) {
        unsentEdits = true;
        curScore.startCmd(label);
        try {
            var r = fn();
            curScore.endCmd();
            return r;
        } catch (e) {
            curScore.endCmd(true);
            statusText = qsTr("Error: %1").arg(String(e));
            console.warn("SightReadingTrainer: " + e + "\n" + (e.stack || ""));
            return null;
        }
    }

    // ------------------------------------------------------ exercise setup
    // The exercise dropdown lists the levels ("L<index>") followed by the
    // saved presets ("P<name>"). Custom settings start from whichever entry
    // is selected, and can be saved as a new preset.
    function selectionModel() {
        var out = [];
        var names = Levels.names(instrument);
        for (var i = 0; i < names.length; i++) {
            out.push({ text: names[i], value: "L" + i });
        }
        var mine = Presets.forInstrument(savedPresets, instrument);
        for (var p = 0; p < mine.length; p++) {
            out.push({ text: "★ " + mine[p].name, value: "P" + mine[p].name });
        }
        return out;
    }

    function selectedLevel() {
        return selection.charAt(0) === "L" ? Number(selection.substring(1)) : -1;
    }

    function selectedPreset() {
        return selection.charAt(0) === "P" ? Presets.find(Presets.forInstrument(savedPresets, instrument), selection.substring(1)) : null;
    }

    function selectionForm() {
        var preset = selectedPreset();
        if (preset) {
            return Presets.copy(preset.form);
        }
        return Presets.fromLevel(Levels.get(Math.max(0, selectedLevel()), instrument), instrument);
    }

    function select(value) {
        if (value === selection) {
            return; // reopening the dropdown must not reset custom settings
        }
        if (customMode.checked && customDirty()) {
            replacePrompt = { kind: "select", value: value };
            return;
        }
        applySelection(value);
    }

    function applySelection(value) {
        replacePrompt = null;
        recommendation = null; // "Next level" was about the previous selection
        selection = value;
        setPref(prefKey("selection"), value);
        var form = selectionForm();
        tempoControl.currentValue = form.tempo;
        presetDraft = selectedPreset() ? selectedPreset().name : "";
        if (customMode.checked) {
            loadCustom(form);
        }
    }

    function setCustomMode(on) {
        customMode.checked = on;
        setPref("custom", on);
        replacePrompt = null;
        if (on) {
            if (customDirty()) {
                // keep showing the earlier changes until the user decides
                replacePrompt = { kind: "enable", value: selection };
            } else {
                loadCustom(selectionForm());
            }
        }
    }

    function customDirty() {
        return JSON.stringify(customForm) !== customBase;
    }

    /** Replace the custom settings with `form` (a level or preset): no unsaved changes. */
    function loadCustom(form) {
        storeCustom(form);
        customBase = JSON.stringify(form);
        setPref(prefKey("customBase"), customBase);
    }

    function answerReplacePrompt(replace) {
        var p = replacePrompt;
        replacePrompt = null;
        if (!p || !replace) {
            return;
        }
        if (p.kind === "select") {
            applySelection(p.value);
        } else {
            loadCustom(selectionForm());
            tempoControl.currentValue = selectionForm().tempo;
        }
    }

    function selectionText(value) {
        var model = selectionModel();
        for (var i = 0; i < model.length; i++) {
            if (model[i].value === value) {
                return model[i].text;
            }
        }
        return "";
    }

    function storeCustom(form) {
        customForm = form;
        setPref(prefKey("customForm"), JSON.stringify(form));
    }

    function setCustom(field, value) {
        storeCustom(Presets.withField(customForm, field, value));
    }

    function saveCustomAs(name) {
        name = String(name || "").trim();
        if (!name) {
            statusText = qsTr("Type a name for the preset first.");
            return;
        }
        var form = Presets.withField(customForm, "tempo", tempoControl.currentValue);
        var replaced = Presets.find(savedPresets, name, instrument) !== null;
        savedPresets = Presets.upsert(savedPresets, name, form);
        setPref("presets", JSON.stringify(savedPresets));
        loadCustom(form);
        selection = "P" + name;
        setPref(prefKey("selection"), selection);
        presetDraft = name;
        statusText = replaced ? qsTr("Preset “%1” updated.").arg(name) : qsTr("Saved preset “%1”.").arg(name);
    }

    function deleteSelectedPreset() {
        var preset = selectedPreset();
        if (!preset) {
            return;
        }
        savedPresets = Presets.remove(savedPresets, preset.name, instrument);
        setPref("presets", JSON.stringify(savedPresets));
        selection = "L0";
        setPref(prefKey("selection"), selection);
        presetDraft = "";
        statusText = qsTr("Deleted preset “%1”.").arg(preset.name);
    }

    function currentOptions() {
        if (customMode.checked) {
            return Presets.toOptions(customForm);
        }
        var preset = selectedPreset();
        return preset ? Presets.toOptions(preset.form) : Levels.get(Math.max(0, selectedLevel()), instrument).opts;
    }

    function exerciseTitle() {
        if (customMode.checked) {
            return qsTr("Custom exercise");
        }
        var preset = selectedPreset();
        return preset ? preset.name : Levels.names(instrument)[Math.max(0, selectedLevel())];
    }

    // Statistics key: level index (piano) or "guitar:3", "preset:<name>",
    // or -1 / "guitar:custom" for custom settings.
    function levelId() {
        if (customMode.checked) {
            return instrument === "piano" ? -1 : instrument + ":custom";
        }
        var preset = selectedPreset();
        return preset ? "preset:" + preset.name : Levels.statsId(Math.max(0, selectedLevel()), instrument);
    }

    function newExercise() {
        stopAll();
        if (playbackModel) {
            // the old exercise must not play on into the new one
            cmd("stop");
            Playback.reset(endWatch);
        }
        withPracticeScore(function () {
            var opts = currentOptions();
            var ex = Gen.generate(opts);
            var useAnswer = waitMode.checked;
            var title = exerciseTitle();
            var layout = edit(qsTr("New sight-reading exercise"), function () {
                return ScoreIO.writeExercise(ms(), ex, {
                    tempo: tempoControl.currentValue, answerStaff: useAnswer, title: title,
                    instrument: root.instrument, answerTab: root.fretted && answerOnTab.checked,
                    withTab: root.fretted && withTab.checked
                });
            });
            if (!layout) {
                return;
            }
            exercise = ex;
            exerciseLevelId = levelId();
            session = null; // progress bar: not the previous exercise's run
            exerciseLevel = customMode.checked ? -1 : selectedLevel();
            round = 1;
            roundBase = tempoControl.currentValue;
            playTempo = tempoControl.currentValue;
            rhythmOnly = !!opts.noteSet && opts.noteSet.length === 1;
            onsetList = Gen.onsets(ex);
            exerciseStaves = layout.exerciseStaves;
            answerStaff = layout.answerStaff;
            resultText = "";
            recommendation = null;
            exerciseInfo = Theory.keyName(ex.keyFifths, ex.minor) + " · " + ex.timeSig.num + "/" + ex.timeSig.den
                + " · " + qsTr("%1 notes to play").arg(onsetList.length);
            statusText = exerciseInfo;
            if (useAnswer) {
                if (memorizeSeconds.currentValue > 0) {
                    startMemorize();
                } else {
                    startWaiting();
                }
            }
        });
    }

    function applyTempo() {
        setPref("tempo", tempoControl.currentValue);
        roundBase = tempoControl.currentValue;
        playTempo = Playback.roundTempo(roundBase, repeatStep.currentValue, round);
        if (exercise && curScore && ScoreIO.isPracticeScore(curScore)) {
            edit(qsTr("Change tempo"), function () {
                ScoreIO.addTempo(ms(), root.playTempo);
            });
        }
    }

    // ----------------------------------------------------------- wait mode
    function tryAgain() {
        stopAll();
        if (memorizeSeconds.currentValue > 0) {
            startMemorize();
        } else {
            startWaiting();
        }
    }

    function setCompact(on) {
        compact = on;
        setPref("compact", on);
        if (on) {
            tabs.currentIndex = 0;
        }
    }

    function startMemorize() {
        mode = "memorize";
        memorizeEndsAt = Date.now() + memorizeSeconds.currentValue * 1000;
        tickTimer.start();
    }

    function startWaiting() {
        if (!exercise || answerStaff < 0) {
            return;
        }
        var seq = [];
        for (var i = 0; i < onsetList.length; i++) {
            seq.push({ notes: onsetList[i].notes });
        }
        session = Checker.newSession(seq, {
            retryOnError: retryOnError.checked,
            octaveInsensitive: ignoreOctave.checked,
            now: Date.now()
        });
        hiddenMeasure = -1;
        panelMarks = [];
        panelPartialTick = -1;
        edit(qsTr("Start practice"), function () {
            var api = ms();
            ScoreIO.clearStaff(api, answerStaff);
            ScoreIO.resetColors(api, exerciseStaves);
            ScoreIO.setMeasuresVisible(api, exerciseStaves, exercise.measureTicks, 0, exercise.measures, mode !== "memorize");
            decorateCurrent(api);
            ScoreIO.selectAt(api, answerStaff, onsetList[0].tick);
        });
        mode = "waiting";
        steerToCurrent();
        var current = ScoreIO.enteredChord(ms());
        lastInputKey = current ? current.key : "";
        resultText = "";
        statusText = fretted
            ? qsTr("Click the notes on the fretboard below, or click the score, press N and type them (fret numbers on tablature).")
            : qsTr("Click the score, press N for note input and play the notes on your MIDI keyboard (or type them).");
        pollTimer.start();
    }

    function decorateCurrent(api) {
        if (!session || session.finished) {
            return;
        }
        var onset = onsetList[session.index];
        if (highlightNext.checked) {
            ScoreIO.colorOnset(api, onset, exerciseStaves, ScoreIO.COLORS.current);
        }
        if (readAhead.checked) {
            var m = Math.floor(onset.tick / exercise.measureTicks);
            if (m !== hiddenMeasure) {
                if (hiddenMeasure >= 0) {
                    ScoreIO.setMeasuresVisible(api, exerciseStaves, exercise.measureTicks, hiddenMeasure, hiddenMeasure, true);
                }
                ScoreIO.setMeasuresVisible(api, exerciseStaves, exercise.measureTicks, m, m, false);
                hiddenMeasure = m;
            }
        }
    }

    function steerToCurrent() {
        if (!session || session.finished) {
            return;
        }
        var onset = onsetList[session.index];
        ScoreIO.steerInput(ms(), answerStaff, onset.tick, onset.n, onset.d);
    }

    function noteStatKey(note) {
        var clef = exercise.staves[note.staff].clef;
        return Stats.noteKey(clef, Theory.noteName(note.step, note.alter, "english", true));
    }

    function pitchesText(pitches) {
        var names = [];
        for (var i = 0; i < pitches.length; i++) {
            var pc = ((pitches[i] % 12) + 12) % 12;
            names.push(["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"][pc] + (Math.floor(pitches[i] / 12) - 1));
        }
        return names.join("+");
    }

    function handleWaitInput(entered) {
        if (Math.floor(entered.track / 4) !== answerStaff) {
            return;
        }
        var idx = session.index;
        var firstTry = session.attempts === 0;
        var r = Checker.play(session, entered.pitches, Date.now());
        if (r.status === "partial" || r.status === "done") {
            return r.status;
        }
        var onset = onsetList[r.index];
        var ok = r.status === "correct";
        if ((firstTry || !ok) && !rhythmOnly) {
            var answered = pitchesText(entered.pitches);
            for (var i = 0; i < onset.notes.length; i++) {
                Stats.recordAnswer(stats, noteStatKey(onset.notes[i]), ok, session.reactionMs[session.reactionMs.length - 1] || 0, answered);
            }
        }
        edit(qsTr("Check note"), function () {
            var api = ms();
            for (var k = 0; k < entered.chord.notes.length; k++) {
                entered.chord.notes[k].color = ok ? ScoreIO.COLORS.correct : ScoreIO.COLORS.wrong;
            }
            ScoreIO.colorOnset(api, onset, exerciseStaves, ok ? ScoreIO.COLORS.correct : ScoreIO.COLORS.wrong);
            if (session.finished) {
                ScoreIO.setMeasuresVisible(api, exerciseStaves, exercise.measureTicks, 0, exercise.measures, true);
            } else {
                decorateCurrent(api);
            }
        });
        statusText = ok ? qsTr("✓ %1/%2").arg(session.index).arg(onsetList.length)
                        : qsTr("✗ played %1, expected %2").arg(pitchesText(entered.pitches)).arg(pitchesText(r.result.missing.length ? r.result.missing : Checker.expectedPitches(session.sequence[idx])));
        if (session.finished) {
            finishWaiting();
        } else {
            steerToCurrent();
        }
        return r.status;
    }

    // Fretboard click while waiting: write the note into "Your notes" at the
    // current onset (adding to the chord for a double stop) and grade it.
    function answerFromPanel(string, fret, pitch) {
        if (mode !== "waiting" || !session || session.finished || answerStaff < 0) {
            return;
        }
        var onset = onsetList[session.index];
        var addToChord = panelPartialTick === onset.tick;
        var entered = edit(qsTr("Play note"), function () {
            return ScoreIO.enterNote(ms(), answerStaff, onset.tick, onset.n, onset.d, pitch, addToChord);
        });
        if (!entered) {
            return;
        }
        lastInputKey = entered.key;
        var expected = Checker.expectedPitches(session.sequence[session.index]);
        var status = handleWaitInput(entered);
        panelPartialTick = status === "partial" ? onset.tick : -1;
        var marks = addToChord ? panelMarks.slice() : [];
        var good = status === "correct" || status === "partial" || (ignoreOctave.checked && expected.some(function (e) { return (e - pitch) % 12 === 0; }));
        marks.push({ string: string, fret: fret, color: good ? ScoreIO.COLORS.correct : ScoreIO.COLORS.wrong });
        if (status === "wrong") {
            for (var i = 0; i < expected.length; i++) {
                var spots = Instruments.fretPositions(instrument, expected[i], 15);
                for (var k = 0; k < spots.length; k++) {
                    marks.push({ string: spots[k].string, fret: spots[k].fret, color: ScoreIO.COLORS.current });
                }
            }
        }
        panelMarks = marks;
    }

    function finishWaiting() {
        pollTimer.stop();
        mode = "idle";
        var s = Checker.summary(session);
        Stats.recordSession(stats, { mode: "read", level: exerciseLevelId, correct: s.correct, total: s.total, ms: s.elapsedMs });
        saveStats();
        resultText = qsTr("Accuracy %1% · %2 mistakes · %3 notes/min · %4 s per note")
            .arg(Math.round(s.accuracy * 100)).arg(s.mistakes)
            .arg(Math.round(s.notesPerMinute)).arg((s.avgReactionMs / 1000).toFixed(1));
        if (exerciseLevel >= 0 && exerciseLevelId === levelId()) {
            recommendation = Levels.recommend(exerciseLevel, Stats.recentAccuracies(stats, "read", exerciseLevelId, 5), 0, 0, instrument);
        }
        statusText = s.accuracy >= 0.9 ? qsTr("Great reading!") : qsTr("Finished. Try again or generate a new exercise.");
    }

    function stopAll() {
        pollTimer.stop();
        tickTimer.stop();
        flashFeedbackTimer.stop();
        if (mode === "flash") {
            finishFlash(false);
        }
        if (mode === "waiting" || mode === "memorize") {
            if (exercise && curScore) {
                edit(qsTr("Stop practice"), function () {
                    ScoreIO.setMeasuresVisible(ms(), exerciseStaves, exercise.measureTicks, 0, exercise.measures, true);
                });
            }
        }
        mode = "idle";
    }

    // ---------------------------------------------------------- flash cards
    function flashPool(clef) {
        var range = Theory.clefRange(clef, flashLedgers.currentValue);
        if (fretted) {
            // open strings up to the chosen fret on the highest string
            range = {
                low: Instruments.stepAtOrAbove(openStrings[openStrings.length - 1]),
                high: Instruments.stepAtOrBelow(openStrings[0] + flashMaxFret.currentValue)
            };
        }
        var c = Theory.CLEFS[clef];
        var pool = [];
        for (var s = range.low; s <= range.high; s++) {
            var onLine = ((s - c.bottomLine) % 2 + 2) % 2 === 0;
            if (flashLinesSpaces.currentIndex === 1 && !onLine) {
                continue;
            }
            if (flashLinesSpaces.currentIndex === 2 && onLine) {
                continue;
            }
            pool.push(s);
        }
        return { clef: clef, low: range.low, high: range.high, pool: pool };
    }

    function startFlash() {
        stopAll();
        withPracticeScore(function () {
            flashCorrect = 0;
            flashTotal = 0;
            flashStreak = 0;
            flashBestStreak = 0;
            flashStartedAt = Date.now();
            flashEndsAt = flashLength.currentIndex === 0 ? Date.now() + 60000 : 0;
            mode = "flash";
            resultText = "";
            nextFlash();
            tickTimer.start();
            if (flashMidi.checked) {
                pollTimer.start();
            }
            keyCatcher.forceActiveFocus();
        });
    }

    function nextFlash() {
        var clefChoice = fretted ? Instruments.get(instrument).clefs[0] : clefModel[flashClef.currentIndex].value;
        var clef = clefChoice === "grand" ? (Math.random() < 0.5 ? "treble" : "bass") : clefChoice;
        var p = flashPool(clef);
        var fifths = flashKey.currentIndex - 7;
        var opts = { keyFifths: fifths, accidentalRate: flashAccidentals.checked ? 0.3 : 0, noteSet: p.pool };
        var prev = flashCard ? flashCard.note.step : null;
        var note = null;
        for (var attempt = 0; attempt < 6; attempt++) {
            note = Gen.flashNote(fretted
                ? { clef: clef, low: p.low, high: p.high, lowPitch: openStrings[openStrings.length - 1], highPitch: openStrings[0] + flashMaxFret.currentValue }
                : { clef: clef, low: p.low, high: p.high }, opts, Math.random, function (step) {
                if (!flashAdaptive.checked) {
                    return 1;
                }
                var alter = Theory.keyAlter(fifths, Theory.letterOf(step));
                return Stats.weight(stats, Stats.noteKey(clef, Theory.noteName(step, alter, "english", true)));
            });
            if (note.step !== prev || p.pool.length < 2) {
                break;
            }
        }
        var useAnswer = flashMidi.checked;
        var layout = edit(qsTr("Flash card"), function () {
            return ScoreIO.writeFlashCard(ms(), clef, fifths, note, {
                answerStaff: useAnswer, instrument: root.instrument, answerTab: root.fretted && answerOnTab.checked
            });
        });
        if (!layout) {
            stopAll();
            return;
        }
        exercise = null;
        exerciseStaves = layout.exerciseStaves;
        answerStaff = layout.answerStaff;
        flashCard = { note: note, clef: clef, key: Stats.noteKey(clef, Theory.noteName(note.step, note.alter, "english", true)) };
        flashShownAt = Date.now();
        flashLocked = false;
        flashFeedback = "";
        flashFeedbackPc = -1;
        panelMarks = [];
        if (useAnswer) {
            edit(qsTr("Flash card input"), function () {
                ScoreIO.selectAt(ms(), answerStaff, 0);
            });
            ScoreIO.steerInput(ms(), answerStaff, 0, 1, 1);
            var current = ScoreIO.enteredChord(ms());
            lastInputKey = current ? current.key : "";
        }
    }

    function answerLetter(letterIndex) {
        if (mode !== "flash" || flashLocked || !flashCard) {
            return;
        }
        var ok = Theory.letterOf(flashCard.note.step) === letterIndex;
        gradeFlash(ok, Theory.letterName(letterIndex, "english"));
    }

    function answerPitchClass(pc) {
        if (mode !== "flash" || flashLocked || !flashCard) {
            return;
        }
        var ok = ((flashCard.note.pitch % 12) + 12) % 12 === pc;
        gradeFlash(ok, ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"][pc]);
    }

    // Fretboard click on a flash card: the exact note (octave counts unless
    // "Ignore octave" is on). Feedback shows every place the note can be played.
    function answerFretboard(string, fret, pitch) {
        if (mode !== "flash" || flashLocked || !flashCard) {
            return;
        }
        var target = flashCard.note.pitch;
        var ok = ignoreOctave.checked ? ((pitch - target) % 12 + 12) % 12 === 0 : pitch === target;
        var marks = [];
        var spots = Instruments.fretPositions(instrument, target, flashMaxFret.currentValue);
        for (var i = 0; i < spots.length; i++) {
            marks.push({ string: spots[i].string, fret: spots[i].fret, color: ScoreIO.COLORS.correct });
        }
        if (!ok) {
            marks.push({ string: string, fret: fret, color: ScoreIO.COLORS.wrong });
        }
        panelMarks = marks;
        gradeFlash(ok, pitchesText([pitch]));
    }

    function handleFlashInput(entered) {
        if (flashLocked || !flashCard || Math.floor(entered.track / 4) !== answerStaff) {
            return;
        }
        var r = Checker.compareChord([flashCard.note.pitch], entered.pitches.slice(-1), ignoreOctave.checked);
        gradeFlash(r.correct, pitchesText(entered.pitches.slice(-1)));
    }

    function gradeFlash(ok, answeredName) {
        flashLocked = true;
        var took = Date.now() - flashShownAt;
        Stats.recordAnswer(stats, flashCard.key, ok, took, answeredName);
        flashTotal += 1;
        if (ok) {
            flashCorrect += 1;
            flashStreak += 1;
            flashBestStreak = Math.max(flashBestStreak, flashStreak);
        } else {
            flashStreak = 0;
        }
        var name = Theory.noteName(flashCard.note.step, flashCard.note.alter, namingSystem(), true);
        flashFeedbackOk = ok;
        flashFeedback = ok ? qsTr("✓ %1 (%2 s)").arg(name).arg((took / 1000).toFixed(1))
                           : qsTr("✗ It was %1 — you answered %2").arg(name).arg(answeredName);
        flashFeedbackPc = ((flashCard.note.pitch % 12) + 12) % 12;
        edit(qsTr("Check flash card"), function () {
            ScoreIO.colorOnset(ms(), { tick: 0 }, 1, ok ? ScoreIO.COLORS.correct : ScoreIO.COLORS.wrong);
        });
        var done = flashLength.currentIndex === 1 && flashTotal >= 20;
        if (done) {
            finishFlash(true);
        } else {
            flashFeedbackTimer.interval = ok ? 350 : 1400;
            flashFeedbackTimer.start();
        }
        keyCatcher.forceActiveFocus();
    }

    function finishFlash(record) {
        tickTimer.stop();
        pollTimer.stop();
        flashFeedbackTimer.stop();
        mode = "idle";
        if (!record || flashTotal === 0) {
            return;
        }
        var elapsed = Date.now() - flashStartedAt;
        var isBest = Stats.recordSession(stats, {
            mode: "flash", level: flashLength.currentIndex, correct: flashCorrect, total: flashTotal,
            ms: elapsed, score: flashLength.currentIndex === 0 ? flashCorrect : Math.round(flashCorrect * 100 / flashTotal)
        });
        saveStats();
        resultText = qsTr("%1/%2 correct · best streak %3 · %4 s per note%5")
            .arg(flashCorrect).arg(flashTotal).arg(flashBestStreak)
            .arg((elapsed / 1000 / flashTotal).toFixed(1))
            .arg(isBest ? qsTr(" · New record!") : "");
    }

    // ------------------------------------------------------------- polling
    // ------------------------------------------------------ keep going
    function ensurePlaybackModel() {
        if (playbackModel) {
            return true;
        }
        try {
            playbackModel = Qt.createQmlObject("import MuseScore.Playback\nPlaybackToolBarModel {}", root, "playbackModel");
            playbackModel.load();
        } catch (e) {
            console.warn("Sight Reading Trainer: no playback position: " + e);
            playbackModel = null;
        }
        return playbackModel !== null;
    }

    // true/false from the Play button's icon (Pause while playing), null if unknown
    function isPlaying() {
        var items = playbackModel && typeof IconCode !== "undefined" && IconCode.PAUSE !== undefined ? playbackModel.items : null;
        for (var i = 0; items && i < items.length; i++) {
            if (items[i] && items[i].code === "play") {
                return items[i].icon === IconCode.PAUSE;
            }
        }
        return null;
    }

    // Position (0..1) of the exercise's last barline in MuseScore's playback,
    // which goes on for a few silent seconds after it.
    function musicEnd() {
        if (!exercise || !playbackModel) {
            return null;
        }
        var quarters = exercise.measures * exercise.measureTicks / Gen.TICKS_QUARTER;
        return Playback.endPosition(Playback.musicSeconds(quarters, playTempo, playbackModel.tempoMultiplier));
    }

    // Playback reached the last barline: play the exercise again, faster,
    // or a new one, right away. MuseScore adds its count-in when that is on.
    function continueTraining() {
        if (mode === "flash" || !curScore || !ScoreIO.isPracticeScore(curScore)) {
            return;
        }
        cmd("stop"); // still in MuseScore's silent tail
        // A bar selected to start playback from would make MuseScore jump
        // back to it after the edits below: every round starts at bar 1.
        if (curScore.selection.isRange) {
            curScore.selection.clear();
        }
        if (exercise && round < repeatCount.currentValue) {
            round = round + 1;
            playTempo = Playback.roundTempo(roundBase, repeatStep.currentValue, round);
            edit(qsTr("Next round"), function () {
                ScoreIO.addTempo(ms(), root.playTempo);
            });
            if (waitMode.checked && answerStaff >= 0) {
                stopAll();
                startWaiting();
            }
        } else {
            newExercise();
        }
        if (repeatCount.currentValue > 1) {
            // wait mode shows its instructions, otherwise the exercise
            var detail = mode === "waiting" ? statusText : exerciseInfo;
            statusText = qsTr("Round %1 of %2 · ♩=%3").arg(round).arg(repeatCount.currentValue).arg(playTempo)
                + (detail ? " · " + detail : "");
        }
        playFromStart();
    }

    // Play the score from bar 1, also when it is playing or was just changed.
    // With the count-in on, MuseScore's own delay lets the changes arrive.
    function playFromStart() {
        ensurePlaybackModel(); // to see when playback has started and stopped
        cmd("stop");
        Playback.reset(endWatch);
        replayTimer.replay = Playback.replayer(Date.now(), unsentEdits && countInOn() !== true);
        unsentEdits = false;
        replayTimer.start();
    }

    // The count-in toggle in the playback settings menu; null if not found
    function countInOn() {
        return findChecked(playbackModel ? playbackModel.items : null, "countin", 0);
    }

    function findChecked(items, code, depth) {
        for (var i = 0; items && depth < 4 && i < items.length; i++) {
            var item = items[i];
            if (!item) {
                continue;
            }
            if (item.code === code) {
                return item.checked === true;
            }
            var found = findChecked(item.subitems, code, depth + 1);
            if (found !== null) {
                return found;
            }
        }
        return null;
    }

    function poll() {
        if (!curScore) {
            return;
        }
        var entered = ScoreIO.enteredChord(ms());
        if (!entered || entered.key === lastInputKey) {
            return;
        }
        lastInputKey = entered.key;
        if (mode === "waiting") {
            handleWaitInput(entered);
        } else if (mode === "flash") {
            handleFlashInput(entered);
        }
    }

    Timer {
        id: pollTimer
        interval: 120
        repeat: true
        onTriggered: root.poll()
    }

    Timer {
        id: tickTimer
        interval: 200
        repeat: true
        onTriggered: {
            var now = Date.now();
            if (root.mode === "memorize") {
                var left = Math.ceil((root.memorizeEndsAt - now) / 1000);
                root.statusText = qsTr("Memorize the music… %1 s").arg(Math.max(0, left));
                if (now >= root.memorizeEndsAt) {
                    stop();
                    root.startWaiting();
                }
            } else if (root.mode === "flash" && root.flashEndsAt > 0 && now >= root.flashEndsAt) {
                root.finishFlash(true);
            }
            root.now = now;
        }
    }

    Timer {
        id: endTimer
        interval: 50 // the next exercise starts as soon as possible
        repeat: true
        running: keepGoing.checked && root.playbackModel !== null
        onTriggered: {
            if (replayTimer.running) {
                return;
            }
            var playing = root.isPlaying();
            if (playing === true) {
                root.unsentEdits = false; // edits while playing reach the audio thread at once
            }
            if (Playback.update(root.endWatch, playing, root.playbackModel.playPosition, Date.now(), root.musicEnd())) {
                root.continueTraining();
            }
        }
    }


    // play once MuseScore has taken in the stop and the score changes,
    // from bar 1 (see lib/playback.js replayStep)
    Timer {
        id: replayTimer
        property var replay: null
        interval: 20
        repeat: true
        onTriggered: {
            var step = Playback.replayStep(replay, Date.now(), root.isPlaying(),
                root.playbackModel ? root.playbackModel.playPosition : 0);
            if (step === "rewind") {
                cmd("rewind");
            } else if (step === "prime") {
                cmd("play");
            } else if (step === "stop") {
                cmd("stop");
            } else if (step === "play") {
                replayTimer.stop();
                cmd("play");
            }
        }
    }

    Timer {
        id: flashFeedbackTimer
        repeat: false
        onTriggered: {
            if (root.mode === "flash") {
                root.nextFlash();
            }
        }
    }

    onRun: {
        stats = Stats.parse(pref("stats", ""));
    }

    // =================================================================== UI
    Rectangle {
        anchors.fill: parent
        color: ui.theme.backgroundPrimaryColor
    }

    // Catches letter keys for flash-card answers.
    Item {
        id: keyCatcher
        focus: true
        Keys.onPressed: function (event) {
            var letter = "CDEFGAB".indexOf(event.text.toUpperCase());
            if (letter >= 0 && event.text.length === 1) {
                root.answerLetter(letter);
                event.accepted = true;
            } else if (event.key === Qt.Key_H && root.namingSystem() === "german") {
                root.answerLetter(6);
                event.accepted = true;
            }
        }
    }

    // ------------------------------------------------------- compact view
    ColumnLayout {
        id: compactColumn
        visible: root.compact
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        anchors.margins: 12
        spacing: 6

        Flow {
            Layout.fillWidth: true
            spacing: 6
            FlatButton { text: qsTr("New exercise"); accentButton: true; onClicked: root.newExercise() }
            FlatButton {
                text: qsTr("Try again")
                enabled: root.exercise !== null && waitMode.checked && root.answerStaff >= 0
                onClicked: root.tryAgain()
            }
            FlatButton { text: qsTr("▶ Listen"); onClicked: root.playFromStart() }
            FlatButton { text: qsTr("■ Stop"); onClicked: cmd("stop") }
            FlatButton {
                text: qsTr("Full view")
                toolTipTitle: qsTr("Show all settings again")
                onClicked: root.setCompact(false)
            }
        }
        Fretboard {
            Layout.fillWidth: true
            visible: root.fretted && waitMode.checked
            strings: root.openStrings
            frets: 15
            marks: root.panelMarks
            interactive: root.mode === "waiting"
            opacity: root.mode === "waiting" ? 1 : 0.5
            onFretClicked: function (string, fret, pitch) { root.answerFromPanel(string, fret, pitch); }
        }
        Rectangle {
            Layout.fillWidth: true
            implicitHeight: 6
            radius: 3
            color: ui.theme.backgroundSecondaryColor
            visible: root.session !== null && root.exercise !== null
            Rectangle {
                height: parent.height
                radius: 3
                color: ui.theme.accentColor
                width: root.session && root.onsetList.length ? parent.width * root.session.index / root.onsetList.length : 0
            }
        }
        StyledTextLabel {
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            horizontalAlignment: Text.AlignLeft
            text: root.statusText
            visible: text.length > 0
        }
        StyledTextLabel {
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            horizontalAlignment: Text.AlignLeft
            font: ui.theme.bodyBoldFont
            text: root.resultText
            visible: text.length > 0
        }
    }

    ColumnLayout {
        visible: !root.compact
        anchors.fill: parent
        anchors.margins: 12
        spacing: 8

        RowLayout {
            Layout.fillWidth: true
            spacing: 8
            StyledTextLabel { text: qsTr("Instrument") }
            StyledDropdown {
                id: instrumentDropdown
                Layout.preferredWidth: 160
                model: root.instrumentModel
                currentIndex: Math.max(0, indexOfValue(root.instrument))
                onActivated: function (index, value) { root.setInstrument(value); }
            }
            Item { Layout.fillWidth: true }
            FlatButton {
                text: qsTr("Compact view")
                toolTipTitle: qsTr("Shrink this window to a small bar")
                toolTipDescription: qsTr("MuseScore keeps plugin windows above the score. Compact view keeps only the practice buttons, so you can move the window to a corner and see the whole exercise.")
                onClicked: root.setCompact(true)
            }
        }

        StyledTabBar {
            id: tabs
            Layout.fillWidth: true
            StyledTabButton { text: qsTr("Read & play") }
            StyledTabButton { text: qsTr("Flash cards") }
            StyledTabButton { text: qsTr("Progress") }
        }

        // ---------------------------------------------- confirmation banner
        Rectangle {
            Layout.fillWidth: true
            visible: root.pendingAction !== null
            color: ui.theme.backgroundSecondaryColor
            border.color: ui.theme.accentColor
            radius: 4
            implicitHeight: confirmColumn.implicitHeight + 16
            ColumnLayout {
                id: confirmColumn
                anchors.fill: parent
                anchors.margins: 8
                StyledTextLabel {
                    Layout.fillWidth: true
                    wrapMode: Text.WordWrap
                    horizontalAlignment: Text.AlignLeft
                    text: qsTr("This score already has music. The trainer replaces its content with exercises (you can undo). Continue, or create a new empty score (File › New) and reopen the plugin there.")
                }
                RowLayout {
                    FlatButton { text: qsTr("Use this score"); accentButton: true; onClicked: root.confirmPending(true) }
                    FlatButton { text: qsTr("Cancel"); onClicked: root.confirmPending(false) }
                }
            }
        }

        StackLayout {
            Layout.fillWidth: true
            Layout.fillHeight: true
            currentIndex: tabs.currentIndex

            // ================================================== Read & play
            StyledFlickable {
                contentHeight: readColumn.implicitHeight
                ColumnLayout {
                    id: readColumn
                    width: parent.width
                    spacing: 8

                    // practice and playback buttons first: used all the time
                    Flow {
                        Layout.fillWidth: true
                        spacing: 6
                        FlatButton { text: qsTr("New exercise"); accentButton: true; onClicked: root.newExercise() }
                        FlatButton {
                            text: qsTr("Try again")
                            enabled: root.exercise !== null && waitMode.checked && root.answerStaff >= 0
                            onClicked: root.tryAgain()
                        }
                        FlatButton {
                            text: qsTr("Stop")
                            enabled: root.mode === "waiting" || root.mode === "memorize"
                            onClicked: root.stopAll()
                        }
                    }
                    Flow {
                        Layout.fillWidth: true
                        spacing: 6
                        FlatButton { text: qsTr("▶ Listen"); minWidth: 90; onClicked: root.playFromStart() }
                        FlatButton { text: qsTr("■ Stop"); minWidth: 90; onClicked: cmd("stop") }
                        FlatButton { text: qsTr("Metronome"); minWidth: 90; toolTipTitle: qsTr("Toggle the metronome"); onClicked: cmd("metronome") }
                        FlatButton { text: qsTr("Count-in"); minWidth: 90; toolTipTitle: qsTr("Toggle the count-in"); onClicked: cmd("countin") }
                    }
                    StyledTextLabel { text: qsTr("Exercise"); font: ui.theme.bodyBoldFont }

                    StyledDropdown {
                        id: levelDropdown
                        Layout.fillWidth: true
                        model: root.selectionModel()
                        currentIndex: Math.max(0, indexOfValue(root.selection))
                        onActivated: function (index, value) { root.select(value); }
                    }

                    CheckBox {
                        id: customMode
                        text: qsTr("Custom settings (start from the exercise above)")
                        checked: root.pref("custom", false)
                        onClicked: root.setCustomMode(!checked)
                    }

                    Rectangle {
                        Layout.fillWidth: true
                        visible: root.replacePrompt !== null
                        color: ui.theme.backgroundSecondaryColor
                        border.color: ui.theme.accentColor
                        radius: 4
                        implicitHeight: replaceColumn.implicitHeight + 16
                        ColumnLayout {
                            id: replaceColumn
                            anchors.fill: parent
                            anchors.margins: 8
                            StyledTextLabel {
                                Layout.fillWidth: true
                                wrapMode: Text.WordWrap
                                horizontalAlignment: Text.AlignLeft
                                text: !root.replacePrompt ? ""
                                      : root.replacePrompt.kind === "select"
                                        ? qsTr("Replace your custom settings with “%1”? Your changes are not saved.").arg(root.selectionText(root.replacePrompt.value))
                                        : qsTr("You have unsaved custom settings. Start again from “%1”, or keep them?").arg(root.selectionText(root.replacePrompt.value))
                            }
                            RowLayout {
                                FlatButton { text: qsTr("Replace"); onClicked: root.answerReplacePrompt(true) }
                                FlatButton { text: qsTr("Keep mine"); accentButton: true; onClicked: root.answerReplacePrompt(false) }
                            }
                            StyledTextLabel {
                                Layout.fillWidth: true
                                wrapMode: Text.WordWrap
                                horizontalAlignment: Text.AlignLeft
                                color: ui.theme.fontSecondaryColor
                                text: qsTr("Tip: “Save as” keeps them as a ★ preset.")
                            }
                        }
                    }

                    GridLayout {
                        visible: customMode.checked
                        Layout.fillWidth: true
                        columns: 2
                        columnSpacing: 8
                        rowSpacing: 6

                        StyledTextLabel { text: qsTr("Clef"); visible: !root.fretted }
                        StyledDropdown {
                            id: customClef
                            visible: !root.fretted
                            Layout.fillWidth: true
                            model: root.clefModel
                            currentIndex: Math.max(0, indexOfValue(root.customForm.clef))
                            onActivated: function (index, value) { root.setCustom("clef", value); }
                        }

                        StyledTextLabel { text: qsTr("Ledger lines"); visible: !root.fretted }
                        NumberStepper {
                            id: customLedgers
                            visible: !root.fretted
                            Layout.fillWidth: true
                            currentValue: root.customForm.ledgers
                            minValue: 0; maxValue: Presets.MAX_LEDGERS; step: 1
                            onValueEdited: function (v) { root.setCustom("ledgers", v); }
                        }

                        StyledTextLabel { text: qsTr("Position"); visible: root.fretted }
                        NumberStepper {
                            id: customPosition
                            visible: root.fretted
                            Layout.fillWidth: true
                            currentValue: root.customForm.position || 1
                            minValue: 1; maxValue: 12; step: 1
                            measureUnitsSymbol: qsTr("(%1)").arg(Instruments.positionLabel(root.customForm.position || 1))
                            onValueEdited: function (v) { root.setCustom("position", v); }
                        }

                        StyledTextLabel { text: qsTr("Strings"); visible: root.fretted }
                        Flow {
                            visible: root.fretted
                            Layout.fillWidth: true
                            spacing: 4
                            Repeater {
                                model: root.openStrings.length
                                CheckBox {
                                    text: String(index + 1)
                                    checked: (root.customForm.strings || []).indexOf(index + 1) >= 0
                                    onClicked: root.storeCustom(Presets.toggleString(root.customForm, index + 1))
                                }
                            }
                        }

                        StyledTextLabel { text: qsTr("Range") }
                        StyledTextLabel {
                            id: customRange
                            Layout.fillWidth: true
                            horizontalAlignment: Text.AlignLeft
                            text: Presets.rangeText(root.customForm)
                        }

                        StyledTextLabel { text: qsTr("Key") }
                        StyledDropdown {
                            id: customKey
                            Layout.fillWidth: true
                            model: root.keyModel
                            currentIndex: root.customForm.keyFifths + 7
                            onActivated: function (index, value) { root.setCustom("keyFifths", value); }
                        }

                        StyledTextLabel { text: qsTr("Mode") }
                        CheckBox {
                            id: customMinor
                            text: qsTr("Minor (raised 7th)")
                            checked: root.customForm.minor
                            onClicked: root.setCustom("minor", !checked)
                        }

                        StyledTextLabel { text: qsTr("Time") }
                        StyledDropdown {
                            id: customTime
                            Layout.fillWidth: true
                            model: {
                                var out = [];
                                for (var i = 0; i < Gen.TIME_SIGNATURES.length; i++) {
                                    out.push({ text: Gen.TIME_SIGNATURES[i], value: Gen.TIME_SIGNATURES[i] });
                                }
                                return out;
                            }
                            currentIndex: Math.max(0, indexOfValue(root.customForm.timeSig))
                            onActivated: function (index, value) { root.setCustom("timeSig", value); }
                        }

                        StyledTextLabel { text: qsTr("Measures") }
                        NumberStepper {
                            id: customMeasures
                            Layout.fillWidth: true
                            currentValue: root.customForm.measures
                            minValue: 1; maxValue: 64; step: 1
                            onValueEdited: function (v) { root.setCustom("measures", v); }
                        }

                        StyledTextLabel { text: qsTr("Note values") }
                        Flow {
                            Layout.fillWidth: true
                            spacing: 4
                            Repeater {
                                id: durationRepeater
                                model: root.durationKeys.length
                                CheckBox {
                                    text: root.durationLabels[index]
                                    checked: root.customForm.durations.indexOf(root.durationKeys[index]) >= 0
                                    onClicked: root.storeCustom(Presets.toggleDuration(root.customForm, root.durationKeys[index]))
                                }
                            }
                        }

                        StyledTextLabel { text: qsTr("Largest leap") }
                        NumberStepper {
                            id: customLeap
                            Layout.fillWidth: true
                            currentValue: root.customForm.maxInterval
                            minValue: 1; maxValue: 8; step: 1
                            measureUnitsSymbol: qsTr("steps")
                            onValueEdited: function (v) { root.setCustom("maxInterval", v); }
                        }

                        StyledTextLabel { text: qsTr("Rests") }
                        NumberStepper {
                            id: customRests
                            Layout.fillWidth: true
                            currentValue: root.customForm.rests
                            minValue: 0; maxValue: 60; step: 5
                            measureUnitsSymbol: "%"
                            onValueEdited: function (v) { root.setCustom("rests", v); }
                        }

                        StyledTextLabel { text: qsTr("Accidentals") }
                        NumberStepper {
                            id: customAccidentals
                            Layout.fillWidth: true
                            currentValue: root.customForm.accidentals
                            minValue: 0; maxValue: 50; step: 5
                            measureUnitsSymbol: "%"
                            onValueEdited: function (v) { root.setCustom("accidentals", v); }
                        }

                        StyledTextLabel { text: qsTr("Two-note chords") }
                        NumberStepper {
                            id: customChords
                            Layout.fillWidth: true
                            currentValue: root.customForm.chords
                            minValue: 0; maxValue: 100; step: 10
                            measureUnitsSymbol: "%"
                            onValueEdited: function (v) { root.setCustom("chords", v); }
                        }

                        CheckBox {
                            id: customSyncopation
                            Layout.columnSpan: 2
                            text: qsTr("Allow syncopation")
                            checked: root.customForm.syncopation
                            onClicked: root.setCustom("syncopation", !checked)
                        }
                        CheckBox {
                            id: customFiveFinger
                            Layout.columnSpan: 2
                            text: qsTr("Five-finger position (no hand shifts)")
                            checked: root.customForm.fiveFinger
                            onClicked: root.setCustom("fiveFinger", !checked)
                        }

                        StyledTextLabel { text: qsTr("Save as") }
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 4
                            NameField {
                                id: presetName
                                Layout.fillWidth: true
                                hint: qsTr("Preset name")
                                currentText: root.presetDraft
                                onTextChanged: function (newTextValue) { root.presetDraft = newTextValue; }
                                onAccepted: root.saveCustomAs(root.presetDraft)
                            }
                            FlatButton {
                                id: savePresetButton
                                text: root.presetDraft.trim() !== "" && Presets.find(root.savedPresets, root.presetDraft.trim(), root.instrument) !== null
                                      ? qsTr("Update") : qsTr("Save")
                                enabled: root.presetDraft.trim() !== ""
                                onClicked: root.saveCustomAs(root.presetDraft)
                            }
                        }
                    }

                    FlatButton {
                        id: deletePresetButton
                        property bool armed: false
                        visible: root.selection.charAt(0) === "P"
                        text: armed ? qsTr("Click again to delete “%1”").arg(root.selection.substring(1))
                                    : qsTr("Delete preset “%1”").arg(root.selection.substring(1))
                        onClicked: {
                            if (!armed) {
                                armed = true;
                                return;
                            }
                            armed = false;
                            root.deleteSelectedPreset();
                        }
                        onVisibleChanged: armed = false
                    }

                    RowLayout {
                        Layout.fillWidth: true
                        StyledTextLabel { text: qsTr("Tempo ♩=") }
                        NumberStepper {
                            id: tempoControl
                            currentValue: root.pref("tempo", 60)
                            minValue: 20; maxValue: 240; step: 2
                            onValueEdited: function (v) { currentValue = v; }
                            onValueEditingFinished: function (v) { root.applyTempo(); }
                        }
                    }

                    CheckBox {
                        id: withTab
                        visible: root.fretted
                        text: qsTr("Tablature under the notes")
                        checked: root.pref("withTab", false)
                        onClicked: { checked = !checked; root.setPref("withTab", checked); }
                    }

                    SeparatorLine { Layout.fillWidth: true }
                    StyledTextLabel { text: qsTr("Play along"); font: ui.theme.bodyBoldFont }

                    CheckBox {
                        id: waitMode
                        text: root.fretted ? qsTr("Check my notes (wait mode: fretboard, tablature or note input)")
                                           : qsTr("Check my notes (wait mode, MIDI keyboard or note input)")
                        checked: root.pref("wait", false)
                        onClicked: { checked = !checked; root.setPref("wait", checked); }
                    }
                    GridLayout {
                        visible: waitMode.checked
                        columns: 2
                        Layout.fillWidth: true
                        Layout.leftMargin: 20
                        CheckBox {
                            id: retryOnError
                            text: qsTr("Retry wrong notes")
                            checked: root.pref("retry", true)
                            onClicked: { checked = !checked; root.setPref("retry", checked); }
                        }
                        CheckBox {
                            id: highlightNext
                            text: qsTr("Highlight next note")
                            checked: root.pref("highlight", true)
                            onClicked: { checked = !checked; root.setPref("highlight", checked); }
                        }
                        CheckBox {
                            id: ignoreOctave
                            text: qsTr("Ignore octave")
                            checked: root.pref("ignoreOctave", false)
                            onClicked: { checked = !checked; root.setPref("ignoreOctave", checked); }
                        }
                        CheckBox {
                            id: answerOnTab
                            visible: root.fretted
                            Layout.columnSpan: 2
                            text: qsTr("“Your notes” on tablature (type fret numbers)")
                            checked: root.pref("answerTab", true)
                            onClicked: { checked = !checked; root.setPref("answerTab", checked); }
                        }
                        CheckBox {
                            id: readAhead
                            text: qsTr("Read ahead (hide current bar)")
                            checked: root.pref("readAhead", false)
                            onClicked: { checked = !checked; root.setPref("readAhead", checked); }
                        }
                        StyledTextLabel { text: qsTr("Memorize first") }
                        NumberStepper {
                            id: memorizeSeconds
                            currentValue: root.pref("memorize", 0)
                            minValue: 0; maxValue: 120; step: 5
                            measureUnitsSymbol: "s"
                            onValueEdited: function (v) { currentValue = v; root.setPref("memorize", v); }
                        }
                    }

                    CheckBox {
                        id: keepGoing
                        text: qsTr("Keep going: a new exercise each time playback reaches the end")
                        checked: root.pref("keepGoing", false) && root.ensurePlaybackModel()
                        onClicked: {
                            checked = !checked && root.ensurePlaybackModel();
                            root.setPref("keepGoing", checked);
                            if (!checked && root.playbackModel === null) {
                                root.statusText = qsTr("This MuseScore version does not tell plugins where playback is.");
                            }
                        }
                    }
                    GridLayout {
                        visible: keepGoing.checked
                        columns: 2
                        Layout.leftMargin: 20
                        StyledTextLabel { text: qsTr("Play each exercise") }
                        NumberStepper {
                            id: repeatCount
                            currentValue: root.pref("repeatCount", 1)
                            minValue: 1; maxValue: 20; step: 1
                            measureUnitsSymbol: qsTr("times")
                            onValueEdited: function (v) { currentValue = v; root.setPref("repeatCount", v); }
                        }
                        StyledTextLabel { text: qsTr("Each round faster by"); enabled: repeatCount.currentValue > 1 }
                        NumberStepper {
                            id: repeatStep
                            enabled: repeatCount.currentValue > 1
                            currentValue: root.pref("repeatStep", 4)
                            minValue: 0; maxValue: 40; step: 2
                            measureUnitsSymbol: qsTr("BPM")
                            onValueEdited: function (v) { currentValue = v; root.setPref("repeatStep", v); }
                        }
                    }

                    // fretboard answers (guitar / bass)
                    Fretboard {
                        id: readFretboard
                        Layout.fillWidth: true
                        visible: root.fretted && waitMode.checked
                        strings: root.openStrings
                        frets: 15
                        marks: root.panelMarks
                        interactive: root.mode === "waiting"
                        opacity: root.mode === "waiting" ? 1 : 0.5
                        onFretClicked: function (string, fret, pitch) { root.answerFromPanel(string, fret, pitch); }
                    }

                    // progress of the running exercise
                    Rectangle {
                        Layout.fillWidth: true
                        implicitHeight: 6
                        radius: 3
                        color: ui.theme.backgroundSecondaryColor
                        visible: root.session !== null && root.exercise !== null
                        Rectangle {
                            height: parent.height
                            radius: 3
                            color: ui.theme.accentColor
                            width: root.session && root.onsetList.length ? parent.width * root.session.index / root.onsetList.length : 0
                        }
                    }

                    StyledTextLabel {
                        Layout.fillWidth: true
                        wrapMode: Text.WordWrap
                        horizontalAlignment: Text.AlignLeft
                        text: root.statusText
                    }
                    StyledTextLabel {
                        Layout.fillWidth: true
                        wrapMode: Text.WordWrap
                        horizontalAlignment: Text.AlignLeft
                        font: ui.theme.bodyBoldFont
                        text: root.resultText
                        visible: text.length > 0
                    }
                    RowLayout {
                        visible: root.recommendation !== null && root.recommendation.action !== "stay"
                        StyledTextLabel {
                            text: root.recommendation && root.recommendation.action === "advance"
                                  ? qsTr("Level mastered! Ready for the next one?")
                                  : qsTr("This seems hard. Practise the previous level?")
                        }
                        FlatButton {
                            text: root.recommendation && root.recommendation.action === "advance" ? qsTr("Next level") : qsTr("Go back")
                            onClicked: {
                                var level = root.recommendation.level;
                                root.recommendation = null;
                                root.select("L" + level);
                                root.newExercise();
                            }
                        }
                    }
                    StyledTextLabel {
                        Layout.fillWidth: true
                        wrapMode: Text.WordWrap
                        horizontalAlignment: Text.AlignLeft
                        color: ui.theme.fontSecondaryColor
                        text: root.fretted
                              ? qsTr("How to play along: after “New exercise”, click each note on the fretboard above, in the position the exercise names. Or click into the score, press N and type fret numbers on the tablature staff (↑/↓ change string). The exercise turns green or red; after a mistake the fretboard shows where the note is. Rhythm is not graded: use ▶ Listen and the metronome to practise the timing.")
                              : qsTr("How to play along: after “New exercise”, click into the score window, press N and play each note on your MIDI keyboard (or type letters A–G). Your notes appear in the “Your notes” staff; the exercise turns green or red. Rhythm is not graded: use ▶ Listen and the metronome to practise the timing.")
                    }
                }
            }

            // =================================================== Flash cards
            StyledFlickable {
                contentHeight: flashColumn.implicitHeight
                ColumnLayout {
                    id: flashColumn
                    width: parent.width
                    spacing: 8

                    GridLayout {
                        Layout.fillWidth: true
                        columns: 2
                        columnSpacing: 8
                        rowSpacing: 6
                        enabled: root.mode !== "flash"

                        StyledTextLabel { text: qsTr("Clef"); visible: !root.fretted }
                        StyledDropdown {
                            id: flashClef
                            visible: !root.fretted
                            Layout.fillWidth: true
                            model: root.clefModel
                            currentIndex: root.pref("f.clef", 0)
                            onActivated: function (index, value) { currentIndex = index; root.setPref("f.clef", index); }
                        }
                        StyledTextLabel { text: qsTr("Up to fret"); visible: root.fretted }
                        NumberStepper {
                            id: flashMaxFret
                            visible: root.fretted
                            Layout.fillWidth: true
                            currentValue: root.pref("f.maxFret", 4)
                            minValue: 0; maxValue: 15; step: 1
                            onValueEdited: function (v) { currentValue = v; root.setPref("f.maxFret", v); }
                        }
                        StyledTextLabel { text: qsTr("Ledger lines"); visible: !root.fretted }
                        NumberStepper {
                            id: flashLedgers
                            visible: !root.fretted
                            Layout.fillWidth: true
                            currentValue: root.pref("f.ledgers", 0)
                            minValue: 0; maxValue: 5; step: 1
                            onValueEdited: function (v) { currentValue = v; root.setPref("f.ledgers", v); }
                        }
                        StyledTextLabel { text: qsTr("Notes") }
                        StyledDropdown {
                            id: flashLinesSpaces
                            Layout.fillWidth: true
                            model: [{ text: qsTr("Lines and spaces"), value: 0 }, { text: qsTr("Lines only"), value: 1 }, { text: qsTr("Spaces only"), value: 2 }]
                            currentIndex: root.pref("f.ls", 0)
                            onActivated: function (index, value) { currentIndex = index; root.setPref("f.ls", index); }
                        }
                        StyledTextLabel { text: qsTr("Key") }
                        StyledDropdown {
                            id: flashKey
                            Layout.fillWidth: true
                            model: root.keyModel
                            currentIndex: root.pref("f.key", 7)
                            onActivated: function (index, value) { currentIndex = index; root.setPref("f.key", index); }
                        }
                        StyledTextLabel { text: qsTr("Length") }
                        StyledDropdown {
                            id: flashLength
                            Layout.fillWidth: true
                            model: [{ text: qsTr("60-second challenge"), value: 0 }, { text: qsTr("20 notes"), value: 1 }, { text: qsTr("Endless"), value: 2 }]
                            currentIndex: root.pref("f.len", 0)
                            onActivated: function (index, value) { currentIndex = index; root.setPref("f.len", index); }
                        }
                        StyledTextLabel { text: qsTr("Note names") }
                        StyledDropdown {
                            id: namingDropdown
                            Layout.fillWidth: true
                            model: root.namingModel
                            currentIndex: root.pref("naming", 0)
                            onActivated: function (index, value) { currentIndex = index; root.setPref("naming", index); }
                        }
                    }
                    CheckBox {
                        id: flashAccidentals
                        text: qsTr("Accidentals (answer on the keyboard)")
                        checked: root.pref("f.acc", false)
                        enabled: root.mode !== "flash"
                        onClicked: { checked = !checked; root.setPref("f.acc", checked); }
                    }
                    CheckBox {
                        id: flashAdaptive
                        text: qsTr("Focus on my weak notes")
                        checked: root.pref("f.adaptive", true)
                        onClicked: { checked = !checked; root.setPref("f.adaptive", checked); }
                    }
                    CheckBox {
                        id: flashMidi
                        text: qsTr("Answer with MIDI keyboard / note input")
                        checked: root.pref("f.midi", false)
                        enabled: root.mode !== "flash"
                        onClicked: { checked = !checked; root.setPref("f.midi", checked); }
                    }

                    RowLayout {
                        FlatButton {
                            text: root.mode === "flash" ? qsTr("Stop") : qsTr("Start")
                            accentButton: root.mode !== "flash"
                            onClicked: root.mode === "flash" ? root.finishFlash(true) : root.startFlash()
                        }
                        StyledTextLabel {
                            Layout.leftMargin: 12
                            font: ui.theme.largeBodyBoldFont
                            text: {
                                var parts = [qsTr("%1/%2").arg(root.flashCorrect).arg(root.flashTotal), qsTr("streak %1").arg(root.flashStreak)];
                                if (root.mode === "flash" && root.flashEndsAt > 0) {
                                    parts.push(Math.max(0, Math.ceil((root.flashEndsAt - root.now) / 1000)) + " s");
                                }
                                return parts.join(" · ");
                            }
                        }
                    }

                    StyledTextLabel {
                        Layout.fillWidth: true
                        horizontalAlignment: Text.AlignLeft
                        font: ui.theme.largeBodyFont
                        color: root.flashFeedbackOk ? ScoreIO.COLORS.correct : ScoreIO.COLORS.wrong
                        text: root.flashFeedback
                    }

                    StyledTextLabel {
                        text: qsTr("Name the note:")
                        visible: !flashAccidentals.checked
                    }
                    GridLayout {
                        visible: !flashAccidentals.checked
                        Layout.fillWidth: true
                        columns: 7
                        columnSpacing: 4
                        Repeater {
                            model: 7
                            FlatButton {
                                Layout.fillWidth: true
                                minWidth: 40
                                text: Theory.letterName(index, root.namingSystem())
                                onClicked: root.answerLetter(index)
                            }
                        }
                    }
                    StyledTextLabel { text: root.fretted ? qsTr("…or find it on the fretboard (the octave counts):") : qsTr("…or press it on the keyboard:") }
                    Fretboard {
                        id: flashFretboard
                        Layout.fillWidth: true
                        visible: root.fretted
                        strings: root.openStrings
                        frets: Math.max(5, flashMaxFret.currentValue)
                        marks: root.panelMarks
                        interactive: root.mode === "flash" && !root.flashLocked
                        onFretClicked: function (string, fret, pitch) { root.answerFretboard(string, fret, pitch); }
                    }
                    PianoKeyboard {
                        visible: !root.fretted
                        Layout.fillWidth: true
                        Layout.preferredHeight: 100
                        labels: {
                            var out = [];
                            for (var i = 0; i < 7; i++) {
                                out.push(Theory.letterName(i, root.namingSystem()));
                            }
                            return out;
                        }
                        flashPitchClass: root.flashFeedbackPc
                        flashColor: root.flashFeedbackOk ? ScoreIO.COLORS.correct : ScoreIO.COLORS.wrong
                        onKeyClicked: function (pc) { root.answerPitchClass(pc); }
                    }
                    StyledTextLabel {
                        Layout.fillWidth: true
                        wrapMode: Text.WordWrap
                        horizontalAlignment: Text.AlignLeft
                        color: ui.theme.fontSecondaryColor
                        text: qsTr("Tip: type the letters C D E F G A B on your computer keyboard while this window has focus. With “MIDI keyboard” on, click the score, press N and play the note.")
                    }
                    StyledTextLabel {
                        Layout.fillWidth: true
                        wrapMode: Text.WordWrap
                        horizontalAlignment: Text.AlignLeft
                        font: ui.theme.bodyBoldFont
                        text: tabs.currentIndex === 1 ? root.resultText : ""
                        visible: text.length > 0
                    }
                }
            }

            // ====================================================== Progress
            StyledFlickable {
                contentHeight: progressColumn.implicitHeight
                ColumnLayout {
                    id: progressColumn
                    width: parent.width
                    spacing: 10

                    RowLayout {
                        Layout.fillWidth: true
                        spacing: 16
                        Repeater {
                            model: {
                                root.stats; // dependency
                                return [
                                    { label: qsTr("Day streak"), value: Stats.streak(root.stats) },
                                    { label: qsTr("Minutes today"), value: Stats.minutesToday(root.stats) + " / " + dailyGoal.currentValue },
                                    { label: qsTr("Sessions"), value: root.stats.sessions.length },
                                    { label: qsTr("Best 60 s"), value: root.stats.best.flash !== undefined ? root.stats.best.flash : "–" }
                                ];
                            }
                            ColumnLayout {
                                spacing: 0
                                StyledTextLabel { text: String(modelData.value); font: ui.theme.headerBoldFont }
                                StyledTextLabel { text: modelData.label; color: ui.theme.fontSecondaryColor }
                            }
                        }
                    }

                    RowLayout {
                        StyledTextLabel { text: qsTr("Daily goal") }
                        NumberStepper {
                            id: dailyGoal
                            currentValue: root.pref("goal", 10)
                            minValue: 1; maxValue: 120; step: 1
                            measureUnitsSymbol: qsTr("min")
                            onValueEdited: function (v) { currentValue = v; root.setPref("goal", v); }
                        }
                    }

                    StyledTextLabel { text: qsTr("Accuracy, last 30 sessions"); font: ui.theme.bodyBoldFont }
                    HistoryChart {
                        Layout.fillWidth: true
                        Layout.preferredHeight: 150
                        points: { root.stats; return Stats.history(root.stats, 30); }
                    }
                    StyledTextLabel {
                        color: ui.theme.fontSecondaryColor
                        text: qsTr("Blue: read & play · orange: flash cards")
                    }

                    StyledTextLabel { text: qsTr("Notes to work on"); font: ui.theme.bodyBoldFont }
                    Repeater {
                        model: { root.stats; return Stats.weakest(root.stats, 8); }
                        RowLayout {
                            Layout.fillWidth: true
                            StyledTextLabel {
                                Layout.preferredWidth: 130
                                horizontalAlignment: Text.AlignLeft
                                text: root.statLabel(modelData.key)
                            }
                            Rectangle {
                                Layout.preferredWidth: 120
                                implicitHeight: 8
                                radius: 4
                                color: ui.theme.backgroundSecondaryColor
                                Rectangle {
                                    width: parent.width * modelData.accuracy
                                    height: parent.height
                                    radius: 4
                                    color: modelData.accuracy >= 0.85 ? ScoreIO.COLORS.correct : (modelData.accuracy >= 0.6 ? "#e0a21e" : ScoreIO.COLORS.wrong)
                                }
                            }
                            StyledTextLabel {
                                Layout.fillWidth: true
                                horizontalAlignment: Text.AlignLeft
                                color: ui.theme.fontSecondaryColor
                                text: Math.round(modelData.accuracy * 100) + "% · " + (modelData.avgMs / 1000).toFixed(1) + " s"
                                      + (modelData.confusion ? " · " + qsTr("often read as %1").arg(modelData.confusion) : "")
                            }
                        }
                    }
                    StyledTextLabel {
                        visible: Stats.weakest(root.stats, 1).length === 0
                        color: ui.theme.fontSecondaryColor
                        text: qsTr("Practise a little to see which notes need attention.")
                    }

                    SeparatorLine { Layout.fillWidth: true }
                    RowLayout {
                        FlatButton {
                            id: resetButton
                            property bool armed: false
                            text: armed ? qsTr("Click again to erase all statistics") : qsTr("Reset statistics")
                            onClicked: {
                                if (!armed) {
                                    armed = true;
                                    return;
                                }
                                armed = false;
                                root.stats = Stats.empty();
                                root.saveStats();
                            }
                        }
                    }
                    StyledTextLabel {
                        color: ui.theme.fontSecondaryColor
                        text: qsTr("Sight Reading Trainer %1").arg(root.version)
                    }
                }
            }
        }
    }
}
