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
import "ui"

MuseScore {
    title: "Sight Reading Trainer"
    description: "Generates graded sight-reading exercises and note flash cards, checks what you play on a MIDI keyboard and tracks your progress."
    // x-release-please-start-version
    version: "0.0.0"
    // x-release-please-end
    pluginType: "dialog"
    requiresScore: true
    thumbnailName: "thumbnail.png"
    categoryCode: "composing-arranging-tools"
    implicitWidth: 480
    implicitHeight: 760

    id: root

    // ---------------------------------------------------------------- state
    property var stats: Stats.empty()
    property var exercise: null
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
    property real memorizeEndsAt: 0
    property real now: Date.now()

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
    readonly property var durationKeys: ["1", "2.", "2", "4.", "4", "8.", "8", "16"]
    readonly property var durationLabels: ["𝅝", "𝅗𝅥.", "𝅗𝅥", "♩.", "♩", "♪.", "♪", "𝅘𝅥𝅯"]

    // --------------------------------------------------------- persistence
    Settings {
        id: prefs
        category: "SightReadingTrainer"
    }

    function pref(key, fallback) {
        var v = prefs.value(key, fallback);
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
        prefs.setValue(key, value);
    }

    function saveStats() {
        setPref("stats", Stats.serialize(stats));
        statsChanged();
    }

    function ms() {
        return {
            score: curScore, newElement: newElement, removeElement: removeElement,
            fraction: fraction, Element: Element, Cursor: Cursor, ClefType: ClefType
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
    function stavesFor(clef, ledgers) {
        if (clef === "grand") {
            var t = Theory.clefRange("treble", ledgers);
            var b = Theory.clefRange("bass", ledgers);
            return [{ clef: "treble", low: t.low, high: t.high }, { clef: "bass", low: b.low, high: b.high }];
        }
        var r = Theory.clefRange(clef, ledgers);
        return [{ clef: clef, low: r.low, high: r.high }];
    }

    function customOptions() {
        var durations = [];
        for (var i = 0; i < durationKeys.length; i++) {
            if (durationRepeater.itemAt(i) && durationRepeater.itemAt(i).checked) {
                durations.push(durationKeys[i]);
            }
        }
        if (durations.length === 0) {
            durations = ["4"];
        }
        return {
            staves: stavesFor(clefModel[customClef.currentIndex].value, customLedgers.currentValue),
            keyFifths: customKey.currentIndex - 7,
            minor: customMinor.checked,
            timeSig: Gen.TIME_SIGNATURES[customTime.currentIndex],
            measures: customMeasures.currentValue,
            durations: durations,
            restRate: customRests.currentValue / 100,
            maxInterval: customLeap.currentValue,
            accidentalRate: customAccidentals.currentValue / 100,
            chordRate: customChords.currentValue / 100,
            chordIntervals: [3, 5, 6],
            syncopation: customSyncopation.checked,
            fiveFinger: customFiveFinger.checked
        };
    }

    function currentOptions() {
        return customMode.checked ? customOptions() : Levels.get(levelDropdown.currentIndex).opts;
    }

    function levelId() {
        return customMode.checked ? -1 : levelDropdown.currentIndex;
    }

    function newExercise() {
        stopAll();
        withPracticeScore(function () {
            var opts = currentOptions();
            var ex = Gen.generate(opts);
            var useAnswer = waitMode.checked;
            var title = customMode.checked ? qsTr("Custom exercise") : Levels.names()[levelDropdown.currentIndex];
            var layout = edit(qsTr("New sight-reading exercise"), function () {
                return ScoreIO.writeExercise(ms(), ex, { tempo: tempoControl.currentValue, answerStaff: useAnswer, title: title });
            });
            if (!layout) {
                return;
            }
            exercise = ex;
            onsetList = Gen.onsets(ex);
            exerciseStaves = layout.exerciseStaves;
            answerStaff = layout.answerStaff;
            resultText = "";
            recommendation = null;
            statusText = Theory.keyName(ex.keyFifths, ex.minor) + " · " + ex.timeSig.num + "/" + ex.timeSig.den
                + " · " + qsTr("%1 notes to play").arg(onsetList.length);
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
        if (exercise && curScore && ScoreIO.isPracticeScore(curScore)) {
            edit(qsTr("Change tempo"), function () {
                ScoreIO.addTempo(ms(), tempoControl.currentValue);
            });
        }
    }

    // ----------------------------------------------------------- wait mode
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
        statusText = qsTr("Click the score, press N for note input and play the notes on your MIDI keyboard (or type them).");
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
            return;
        }
        var onset = onsetList[r.index];
        var ok = r.status === "correct";
        if (firstTry || !ok) {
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
    }

    function finishWaiting() {
        pollTimer.stop();
        mode = "idle";
        var s = Checker.summary(session);
        Stats.recordSession(stats, { mode: "read", level: levelId(), correct: s.correct, total: s.total, ms: s.elapsedMs });
        saveStats();
        resultText = qsTr("Accuracy %1% · %2 mistakes · %3 notes/min · %4 s per note")
            .arg(Math.round(s.accuracy * 100)).arg(s.mistakes)
            .arg(Math.round(s.notesPerMinute)).arg((s.avgReactionMs / 1000).toFixed(1));
        if (!customMode.checked) {
            recommendation = Levels.recommend(levelDropdown.currentIndex, Stats.recentAccuracies(stats, "read", levelDropdown.currentIndex, 5));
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
        var clefChoice = clefModel[flashClef.currentIndex].value;
        var clef = clefChoice === "grand" ? (Math.random() < 0.5 ? "treble" : "bass") : clefChoice;
        var p = flashPool(clef);
        var fifths = flashKey.currentIndex - 7;
        var opts = { keyFifths: fifths, accidentalRate: flashAccidentals.checked ? 0.3 : 0, noteSet: p.pool };
        var prev = flashCard ? flashCard.note.step : null;
        var note = null;
        for (var attempt = 0; attempt < 6; attempt++) {
            note = Gen.flashNote({ clef: clef, low: p.low, high: p.high }, opts, Math.random, function (step) {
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
            return ScoreIO.writeFlashCard(ms(), clef, fifths, note, { answerStaff: useAnswer });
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

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 12
        spacing: 8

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

                    StyledTextLabel { text: qsTr("Exercise"); font: ui.theme.bodyBoldFont }

                    StyledDropdown {
                        id: levelDropdown
                        Layout.fillWidth: true
                        enabled: !customMode.checked
                        model: {
                            var out = [];
                            var names = Levels.names();
                            for (var i = 0; i < names.length; i++) {
                                out.push({ text: names[i], value: i });
                            }
                            return out;
                        }
                        currentIndex: root.pref("level", 0)
                        onActivated: function (index, value) {
                            currentIndex = index;
                            root.setPref("level", index);
                            tempoControl.currentValue = Levels.get(index).tempo;
                        }
                    }

                    CheckBox {
                        id: customMode
                        text: qsTr("Custom settings")
                        checked: root.pref("custom", false)
                        onClicked: { checked = !checked; root.setPref("custom", checked); }
                    }

                    GridLayout {
                        visible: customMode.checked
                        Layout.fillWidth: true
                        columns: 2
                        columnSpacing: 8
                        rowSpacing: 6

                        StyledTextLabel { text: qsTr("Clef") }
                        StyledDropdown {
                            id: customClef
                            Layout.fillWidth: true
                            model: root.clefModel
                            currentIndex: root.pref("c.clef", 0)
                            onActivated: function (index, value) { currentIndex = index; root.setPref("c.clef", index); }
                        }

                        StyledTextLabel { text: qsTr("Ledger lines") }
                        NumberStepper {
                            id: customLedgers
                            Layout.fillWidth: true
                            currentValue: root.pref("c.ledgers", 1)
                            minValue: 0; maxValue: 5; step: 1
                            onValueEdited: function (v) { currentValue = v; root.setPref("c.ledgers", v); }
                        }

                        StyledTextLabel { text: qsTr("Key") }
                        StyledDropdown {
                            id: customKey
                            Layout.fillWidth: true
                            model: {
                                var out = [];
                                for (var f = -7; f <= 7; f++) {
                                    out.push({ text: Theory.keyName(f, false) + " / " + Theory.keyName(f, true), value: f });
                                }
                                return out;
                            }
                            currentIndex: root.pref("c.key", 7)
                            onActivated: function (index, value) { currentIndex = index; root.setPref("c.key", index); }
                        }

                        StyledTextLabel { text: qsTr("Mode") }
                        CheckBox {
                            id: customMinor
                            text: qsTr("Minor (raised 7th)")
                            checked: root.pref("c.minor", false)
                            onClicked: { checked = !checked; root.setPref("c.minor", checked); }
                        }

                        StyledTextLabel { text: qsTr("Time") }
                        StyledDropdown {
                            id: customTime
                            Layout.fillWidth: true
                            model: {
                                var out = [];
                                for (var i = 0; i < Gen.TIME_SIGNATURES.length; i++) {
                                    out.push({ text: Gen.TIME_SIGNATURES[i], value: i });
                                }
                                return out;
                            }
                            currentIndex: root.pref("c.time", 2)
                            onActivated: function (index, value) { currentIndex = index; root.setPref("c.time", index); }
                        }

                        StyledTextLabel { text: qsTr("Measures") }
                        NumberStepper {
                            id: customMeasures
                            Layout.fillWidth: true
                            currentValue: root.pref("c.measures", 8)
                            minValue: 1; maxValue: 64; step: 1
                            onValueEdited: function (v) { currentValue = v; root.setPref("c.measures", v); }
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
                                    checked: String(root.pref("c.dur." + root.durationKeys[index], index === 2 || index === 4)) === "true"
                                    onClicked: { checked = !checked; root.setPref("c.dur." + root.durationKeys[index], checked); }
                                }
                            }
                        }

                        StyledTextLabel { text: qsTr("Largest leap") }
                        NumberStepper {
                            id: customLeap
                            Layout.fillWidth: true
                            currentValue: root.pref("c.leap", 4)
                            minValue: 1; maxValue: 8; step: 1
                            measureUnitsSymbol: qsTr("steps")
                            onValueEdited: function (v) { currentValue = v; root.setPref("c.leap", v); }
                        }

                        StyledTextLabel { text: qsTr("Rests") }
                        NumberStepper {
                            id: customRests
                            Layout.fillWidth: true
                            currentValue: root.pref("c.rests", 10)
                            minValue: 0; maxValue: 60; step: 5
                            measureUnitsSymbol: "%"
                            onValueEdited: function (v) { currentValue = v; root.setPref("c.rests", v); }
                        }

                        StyledTextLabel { text: qsTr("Accidentals") }
                        NumberStepper {
                            id: customAccidentals
                            Layout.fillWidth: true
                            currentValue: root.pref("c.acc", 0)
                            minValue: 0; maxValue: 50; step: 5
                            measureUnitsSymbol: "%"
                            onValueEdited: function (v) { currentValue = v; root.setPref("c.acc", v); }
                        }

                        StyledTextLabel { text: qsTr("Two-note chords") }
                        NumberStepper {
                            id: customChords
                            Layout.fillWidth: true
                            currentValue: root.pref("c.chords", 0)
                            minValue: 0; maxValue: 100; step: 10
                            measureUnitsSymbol: "%"
                            onValueEdited: function (v) { currentValue = v; root.setPref("c.chords", v); }
                        }

                        CheckBox {
                            id: customSyncopation
                            Layout.columnSpan: 2
                            text: qsTr("Allow syncopation")
                            checked: root.pref("c.sync", false)
                            onClicked: { checked = !checked; root.setPref("c.sync", checked); }
                        }
                        CheckBox {
                            id: customFiveFinger
                            Layout.columnSpan: 2
                            text: qsTr("Five-finger position (no hand shifts)")
                            checked: root.pref("c.five", false)
                            onClicked: { checked = !checked; root.setPref("c.five", checked); }
                        }
                    }

                    RowLayout {
                        Layout.fillWidth: true
                        StyledTextLabel { text: qsTr("Tempo ♩=") }
                        NumberStepper {
                            id: tempoControl
                            Layout.preferredWidth: 110
                            currentValue: root.pref("tempo", 60)
                            minValue: 20; maxValue: 240; step: 2
                            onValueEdited: function (v) { currentValue = v; }
                            onValueEditingFinished: function (v) { root.applyTempo(); }
                        }
                    }

                    SeparatorLine { Layout.fillWidth: true }
                    StyledTextLabel { text: qsTr("Play along"); font: ui.theme.bodyBoldFont }

                    CheckBox {
                        id: waitMode
                        text: qsTr("Check my notes (wait mode, MIDI keyboard or note input)")
                        checked: root.pref("wait", true)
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
                            id: readAhead
                            text: qsTr("Read ahead (hide current bar)")
                            checked: root.pref("readAhead", false)
                            onClicked: { checked = !checked; root.setPref("readAhead", checked); }
                        }
                        StyledTextLabel { text: qsTr("Memorize first") }
                        NumberStepper {
                            id: memorizeSeconds
                            Layout.preferredWidth: 110
                            currentValue: root.pref("memorize", 0)
                            minValue: 0; maxValue: 120; step: 5
                            measureUnitsSymbol: "s"
                            onValueEdited: function (v) { currentValue = v; root.setPref("memorize", v); }
                        }
                    }

                    Flow {
                        Layout.fillWidth: true
                        spacing: 6
                        FlatButton { text: qsTr("New exercise"); accentButton: true; onClicked: root.newExercise() }
                        FlatButton {
                            text: qsTr("Try again")
                            enabled: root.exercise !== null && waitMode.checked && root.answerStaff >= 0
                            onClicked: {
                                root.stopAll();
                                if (memorizeSeconds.currentValue > 0) {
                                    root.startMemorize();
                                } else {
                                    root.startWaiting();
                                }
                            }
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
                        FlatButton { text: qsTr("▶ Listen"); minWidth: 90; onClicked: { cmd("rewind"); cmd("play"); } }
                        FlatButton { text: qsTr("■ Stop"); minWidth: 90; onClicked: cmd("stop") }
                        FlatButton { text: qsTr("Metronome"); minWidth: 90; toolTipTitle: qsTr("Toggle the metronome"); onClicked: cmd("metronome") }
                        FlatButton { text: qsTr("Count-in"); minWidth: 90; toolTipTitle: qsTr("Toggle the count-in"); onClicked: cmd("countin") }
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
                                levelDropdown.currentIndex = root.recommendation.level;
                                root.setPref("level", root.recommendation.level);
                                tempoControl.currentValue = Levels.get(root.recommendation.level).tempo;
                                root.recommendation = null;
                                root.newExercise();
                            }
                        }
                    }
                    StyledTextLabel {
                        Layout.fillWidth: true
                        wrapMode: Text.WordWrap
                        horizontalAlignment: Text.AlignLeft
                        color: ui.theme.fontSecondaryColor
                        text: qsTr("How to play along: after “New exercise”, click into the score window, press N and play each note on your MIDI keyboard (or type letters A–G). Your notes appear in the “Your notes” staff; the exercise turns green or red. Rhythm is not graded: use ▶ Listen and the metronome to practise the timing.")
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

                        StyledTextLabel { text: qsTr("Clef") }
                        StyledDropdown {
                            id: flashClef
                            Layout.fillWidth: true
                            model: root.clefModel
                            currentIndex: root.pref("f.clef", 0)
                            onActivated: function (index, value) { currentIndex = index; root.setPref("f.clef", index); }
                        }
                        StyledTextLabel { text: qsTr("Ledger lines") }
                        NumberStepper {
                            id: flashLedgers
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
                            model: customKey.model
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
                    StyledTextLabel { text: qsTr("…or press it on the keyboard:") }
                    PianoKeyboard {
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
                            Layout.preferredWidth: 110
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
                                text: modelData.key.replace(":", " ")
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
