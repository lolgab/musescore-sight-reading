// Headless smoke test, run by tests/musescore/run-smoke.mjs through
//   mscore -o out.musicxml in.mscx --extension musescore://extensions/v1/...
// It is copied next to the plugin's lib/ folder. No pluginType: it runs
// onRun without UI. It reads a scenario from the temp dir, writes the
// exercise into curScore and dumps what it expects as JSON.
import QtQuick
import MuseScore 3.0
import FileIO 3.0
import "lib/generator.js" as Gen
import "lib/score.js" as ScoreIO
import "lib/levels.js" as Levels
import "lib/theory.js" as Theory
import "lib/stats.js" as Stats
import "lib/env.js" as Env
import "lib/instruments.js" as Instruments

MuseScore {
    title: "SRT smoke test"
    version: "0.0.0"
    requiresScore: true

    id: smokeRoot

    FileIO { id: scenarioFile }
    FileIO { id: resultFile }

    function seeded(seed) {
        var a = seed >>> 0;
        return function () {
            a |= 0;
            a = (a + 0x6d2b79f5) | 0;
            var t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function api() {
        return {
            score: curScore, newElement: newElement, removeElement: removeElement,
            fraction: fraction, Element: Element, Cursor: Cursor, ClefType: ClefType,
            LayoutBreak: LayoutBreak
        };
    }

    // Loads the real plugin UI and drives its flows; simulates MIDI entry
    // by adding notes through a cursor synced with MuseScore's input state.
    function checkpoint(result, step) {
        result.lastStep = step;
        resultFile.write(JSON.stringify(result));
    }

    Settings {
        id: smokePrefs
        category: "SightReadingTrainerSmokeTest"
    }

    function runUi(result) {
        // isolated preferences: never touch the user's settings and stats,
        // and start every run from the defaults ("" reads as unset)
        Env.setSettingsCategory(smokePrefs.category);
        var keys = ["stats", "presets", "level", "custom", "wait", "retry", "highlight", "tempo", "instrument", "answerTab", "withTab", "keepGoing", "repeatCount", "repeatStep", "compact"];
        ["selection", "customForm", "customBase"].forEach(function (k) {
            keys.push(k, k + ".guitar", k + ".bass");
        });
        for (var ki = 0; ki < keys.length; ki++) {
            smokePrefs.setValue(keys[ki], "");
        }
        // "Check my notes" is off by default; these flows play along
        smokePrefs.setValue("wait", true);
        var comp = Qt.createComponent("SightReadingTrainer.qml");
        checkpoint(result, "component");
        result.componentStatus = comp.status;
        result.componentError = comp.errorString();
        if (comp.status !== Component.Ready) {
            result.error = "component not ready: " + comp.errorString();
            return;
        }
        var p = comp.createObject(smokeRoot);
        checkpoint(result, "created");
        if (!p) {
            result.error = "createObject failed";
            return;
        }
        result.pluginVersion = p.version;
        result.hasScore = !!p.ms().score;
        p.newExercise();
        checkpoint(result, "newExercise");
        checkpoint(result, "afterNew0");
        result.afterNew = { mode: p.mode, onsets: p.onsetList.length, answerStaff: p.answerStaff, staves: p.exerciseStaves, status: p.statusText, pending: p.pendingAction !== null };
        if (p.pendingAction !== null) {
            p.confirmPending(true);
            result.afterConfirm = { mode: p.mode, onsets: p.onsetList.length, answerStaff: p.answerStaff };
        }
        // play every onset: first a wrong note, then the right chord
        var played = [];
        for (var i = 0; i < p.onsetList.length && p.mode === "waiting"; i++) {
            var onset = p.onsetList[i];
            if (i === 0) {
                enterChord([onset.notes[0].pitch + 1]);
                p.poll();
                played.push({ i: i, wrong: true, index: p.session.index, status: p.statusText });
                result.played = played;
                checkpoint(result, "wrong-note");
            }
            var pitches = [];
            for (var k = 0; k < onset.notes.length; k++) {
                pitches.push(onset.notes[k].pitch);
            }
            enterChord(pitches);
            p.poll();
            played.push({ i: i, index: p.session.index, status: p.statusText });
            result.played = played;
            checkpoint(result, "note " + i);
        }
        result.played = played;
        checkpoint(result, "played");
        result.afterPlay = { mode: p.mode, result: p.resultText, sessions: p.stats.sessions.length };
        // flash cards: answer by letter, right then wrong
        p.startFlash();
        checkpoint(result, "startFlash");
        result.flashStart = { mode: p.mode, card: p.flashCard ? p.flashCard.key : null };
        if (p.flashCard) {
            var letter = Theory.letterOf(p.flashCard.note.step);
            p.answerLetter(letter);
        checkpoint(result, "answerRight");
            result.flashAfterRight = { correct: p.flashCorrect, total: p.flashTotal, feedback: p.flashFeedback };
            p.nextFlash();
        checkpoint(result, "nextFlash");
            p.answerLetter((Theory.letterOf(p.flashCard.note.step) + 1) % 7);
            result.flashAfterWrong = { correct: p.flashCorrect, total: p.flashTotal, feedback: p.flashFeedback };
            p.finishFlash(true);
        checkpoint(result, "finishFlash");
            result.flashResult = p.resultText;
        }
        result.weakest = Stats.weakest(p.stats, 3);
        // custom settings start from the selected level, save as a preset, delete
        var accIndex = -1;
        for (var li = 0; li < Levels.count(); li++) {
            if (Levels.get(li).name === "Accidentals") {
                accIndex = li;
            }
        }
        p.select("L" + accIndex);
        p.setCustomMode(true);
        var custom = { accidentals: p.customForm.accidentals };
        p.setCustom("accidentals", 30);
        p.saveCustomAs("Smoke preset");
        custom.selection = p.selection;
        custom.modelHasPreset = p.selectionModel().some(function (e) { return e.value === "P" + "Smoke preset"; });
        p.setCustomMode(false);
        custom.presetRate = p.currentOptions().accidentalRate;
        custom.title = p.exerciseTitle();
        custom.levelId = p.levelId();
        p.deleteSelectedPreset();
        custom.afterDelete = { selection: p.selection, presets: p.savedPresets.length };
        // unsaved custom changes: ask before replacing them
        p.setCustomMode(true);
        var prompt = { startSelection: p.selection, promptAfterEnable: p.replacePrompt !== null };
        p.setCustom("accidentals", 35);
        p.select("L1");
        prompt.selectPrompt = p.replacePrompt ? p.replacePrompt.kind : null;
        p.answerReplacePrompt(false);
        prompt.afterKeep = { selection: p.selection, acc: p.customForm.accidentals };
        p.select("L1");
        p.answerReplacePrompt(true);
        prompt.afterReplace = { selection: p.selection, acc: p.customForm.accidentals, dirty: p.customDirty() };
        p.setCustom("accidentals", 40);
        p.setCustomMode(false);
        p.setCustomMode(true);
        prompt.enablePrompt = p.replacePrompt ? p.replacePrompt.kind : null;
        prompt.keptWhileAsking = p.customForm.accidentals;
        p.answerReplacePrompt(true);
        prompt.afterEnableReplace = p.customForm.accidentals;
        p.setCustomMode(false);
        custom.prompt = prompt;
        result.custom = custom;
        checkpoint(result, "custom");
        result.guitar = playFretted(p, "guitar");
        checkpoint(result, "guitar");
        result.bass = playFretted(p, "bass");
        checkpoint(result, "bass");
        // closing and reopening the plugin brings back the last settings
        p.select("L1");
        p.setCustomMode(true);
        p.setCustom("position", 3);
        var reopen = { before: reopenState(p) };
        p.destroy();
        p = comp.createObject(smokeRoot);
        reopen.after = reopenState(p);
        result.reopen = reopen;
        checkpoint(result, "reopen");
        // compact view shrinks the window (MuseScore sizes it from
        // implicitHeight) and is remembered across reopening
        var compact = { full: p.implicitHeight };
        p.setCompact(true);
        compact.compact = p.implicitHeight;
        p.destroy();
        p = comp.createObject(smokeRoot);
        compact.reopened = p.compact;
        p.setCompact(false);
        compact.restored = p.implicitHeight;
        result.compact = compact;
        checkpoint(result, "compact");
        // "Keep going" is off by default and never touches MuseScore's
        // playback toolbar model then (headless mscore has no playback and
        // crashes when the model loads)
        result.keepGoing = { model: p.playbackModel !== null, playing: p.isPlaying() };
        p.setCustomMode(false);
        p.setInstrument("piano");
        p.destroy();
    }

    function reopenState(p) {
        return { instrument: p.instrument, selection: p.selection, title: p.exerciseTitle(), position: p.customForm.position };
    }

    // Switch instrument, play a whole exercise on the plugin's fretboard
    // (one wrong click first), then answer one fretboard flash card.
    function playFretted(p, instrument) {
        var out = {};
        p.setInstrument(instrument);
        out.fretted = p.fretted;
        out.title = p.exerciseTitle();
        p.newExercise();
        if (p.pendingAction !== null) {
            p.confirmPending(true);
        }
        out.afterNew = { mode: p.mode, onsets: p.onsetList.length, answerStaff: p.answerStaff, clef: p.exercise ? p.exercise.staves[0].clef : null };
        if (p.mode !== "waiting") {
            return out;
        }
        var first = p.onsetList[0].notes[0].pitch;
        var wrong = Instruments.fretPositions(instrument, first + 1, 15)[0];
        p.answerFromPanel(wrong.string, wrong.fret, first + 1);
        out.afterWrong = { index: p.session.index, marks: p.panelMarks.length, status: p.statusText };
        var clicks = 0;
        for (var i = 0; i < p.onsetList.length && p.mode === "waiting"; i++) {
            var notes = p.onsetList[i].notes;
            for (var k = 0; k < notes.length; k++) {
                var spot = Instruments.fretPositions(instrument, notes[k].pitch, 15)[0];
                p.answerFromPanel(spot.string, spot.fret, notes[k].pitch);
                clicks++;
            }
        }
        out.afterPlay = { mode: p.mode, result: p.resultText, clicks: clicks, level: p.stats.sessions[p.stats.sessions.length - 1].level };
        p.startFlash();
        if (p.flashCard) {
            var target = p.flashCard.note.pitch;
            var at = Instruments.fretPositions(instrument, target, 15)[0];
            p.answerFretboard(at.string, at.fret, target);
            out.flash = { correct: p.flashCorrect, total: p.flashTotal, marks: p.panelMarks.length, clef: p.flashCard.clef };
            p.finishFlash(false);
        }
        return out;
    }

    function enterChord(pitches) {
        var c = curScore.newCursor();
        c.inputStateMode = Cursor.INPUT_STATE_SYNC_WITH_SCORE;
        var track = c.track;
        var tick = c.tick;
        curScore.startCmd("simulated input");
        for (var i = 0; i < pitches.length; i++) {
            c.addNote(pitches[i], i > 0);
        }
        curScore.endCmd();
        // MuseScore selects the entered note in note-input mode; do the same
        var at = curScore.newCursor();
        at.track = track;
        at.rewindToTick(tick);
        curScore.startCmd("select entered");
        if (at.element && at.element.type === Element.CHORD) {
            curScore.selection.select(at.element.notes[at.element.notes.length - 1], false);
        }
        curScore.endCmd();
    }

    onRun: {
        var result = { ok: false, steps: [] };
        try {
            scenarioFile.source = scenarioFile.tempPath() + "/srt-smoke-scenario.json";
            // the temp dir is a symlink on macOS: FileIO refuses to overwrite
            // files there, so results go next to this plugin
            resultFile.source = Qt.resolvedUrl("result.json").toString().replace("file://", "");
            var scenario = JSON.parse(scenarioFile.read());
            var ms = api();
            if (scenario.ui) {
                runUi(result);
                result.ok = !result.error;
                resultFile.write(JSON.stringify(result));
                return;
            }
            var exercise = null;
            for (var i = 0; i < scenario.runs.length; i++) {
                var run = scenario.runs[i];
                var opts = run.level !== undefined ? Levels.get(run.level, run.instrument).opts : run.opts;
                curScore.startCmd("smoke " + i);
                if (run.flash) {
                    exercise = null;
                    ScoreIO.writeFlashCard(ms, run.flash.clef, run.flash.fifths, run.flash.note, { tempo: 60 });
                } else {
                    exercise = Gen.generate(opts, seeded(run.seed || 1));
                    ScoreIO.writeExercise(ms, exercise, {
                        tempo: run.tempo || 72, answerStaff: !!run.answerStaff, title: "Smoke " + i,
                        instrument: run.instrument || "piano", answerTab: !!run.answerTab,
                        withTab: !!run.withTab
                    });
                }
                curScore.endCmd();
                result.steps.push({ nstaves: curScore.nstaves, nmeasures: curScore.nmeasures, parts: curScore.parts.length });
            }
            if (exercise) {
                result.exercise = exercise;
                result.onsets = Gen.onsets(exercise);
                curScore.startCmd("color");
                ScoreIO.colorOnset(ms, result.onsets[0], exercise.staves.length, ScoreIO.COLORS.correct);
                curScore.endCmd();
                // what MuseScore actually holds, read back via the API
                var chord = ScoreIO.chordAt(ms, 0, result.onsets[0].tick);
                result.firstChordColor = chord ? String(chord.notes[0].color) : null;
                result.isPractice = ScoreIO.isPracticeScore(curScore);
                result.instruments = [];
                for (var pi = 0; pi < curScore.parts.length; pi++) {
                    result.instruments.push(curScore.parts[pi].instrumentId);
                }
                result.measureTicks = [];
                result.layoutBreaks = []; // "<bar>:<type>", bars from 1
                for (var mm = curScore.firstMeasure; mm; mm = mm.nextMeasure) {
                    result.measureTicks.push(mm.ticks.ticks);
                    for (var me = 0; me < mm.elements.length; me++) {
                        if (mm.elements[me].type === Element.LAYOUT_BREAK) {
                            result.layoutBreaks.push(result.measureTicks.length + ":"
                                + (mm.elements[me].layoutBreakType === LayoutBreak.LINE ? "line" : mm.elements[me].layoutBreakType));
                        }
                    }
                }
            }
            result.ok = true;
        } catch (e) {
            result.error = String(e) + " " + (e.stack || "");
            console.warn("SRT smoke error: " + result.error);
        }
        resultFile.write(JSON.stringify(result));
    }
}
