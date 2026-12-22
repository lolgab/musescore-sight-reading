# Sight Reading Trainer for MuseScore Studio

A MuseScore Studio plugin for learning to read music. It writes graded
sight-reading exercises straight into a score, so you get MuseScore's real
engraving and playback. Play along on a MIDI keyboard and every note turns
green or red. There is also a flash-card drill for note names and a progress
page that tracks your weak spots.

It plays the role ScoreDate used to play, and runs inside the notation
program you already use.

![thumbnail](src/SightReadingTrainer/thumbnail.png)

## Features

**Read & play (generated exercises)**
- 25 graded levels. They start at the C position with whole and half notes and go on to:
  - rests, 3/4, dotted rhythms, eighths, 6/8 and sixteenths;
  - G, F, D and B♭ major/minor;
  - ledger lines, grand staff, accidentals, dyads and syncopation;
  - wide leaps, and alto and tenor clefs.
- Custom mode to set each parameter yourself. It starts from the level or preset you have selected, and you can save your settings as named presets; they appear in the exercise list with a ★:
  - clef (treble, bass, grand staff, alto, tenor) and range in ledger lines;
  - any key, major or minor (harmonic minor with a raised 7th);
  - 9 time signatures and 1–64 measures;
  - which note values to use (whole to 16th, dotted values included);
  - largest leap, rests %, accidentals % and two-note chords %;
  - syncopation and five-finger position.
- **Rhythm only** drills (3 per instrument, after the levels): one repeated note, lots of rests and every note value from whole to 16th. Play them along with ▶ Listen and the metronome.
- Rhythms are grouped to show the beat: a note value never hides beat 3 in 4/4 unless syncopation is on.
- **Wait mode** (“Check my notes”, off by default) checks what you play on a MIDI keyboard, or with MuseScore's note input (letters A–G, the on-screen piano).
  - Each note turns green or red, and the next note is highlighted.
  - You can retry wrong notes, and choose whether the octave counts.
- **Read ahead**: the bar you are playing is hidden, so you have to look ahead (like *Read Ahead*).
- **Memory mode**: study the music for N seconds, then play it with the notes hidden.
- Listen, metronome and count-in use MuseScore's own playback. The tempo marking follows the level.
- **Keep going**: when playback reaches the last barline, a new exercise is written and played right away (after MuseScore's count-in, if it is on), so you can read along without stopping.
  - Play each exercise several times before the next one, a few BPM faster each round.
- **Compact view**: MuseScore keeps plugin windows above the score, so one click shrinks the trainer to a small bar (New exercise, Try again, Listen, Stop and your result). Move it to a corner to see the whole exercise.
- **Mastery gating**: three runs at ≥90 % suggest the next level; two runs under 60 % suggest going back.

**Guitar and bass guitar**
- Pick the instrument at the top of the window. The score becomes a classical guitar (treble clef with an 8 below) or an electric bass (written an octave up), and plays back with that sound.
- Their own level ladders (20 for guitar, 17 for bass):
  - open position string by string, then the whole first position;
  - the keys these instruments read in (G, D, A minor, E minor; F, B♭, A, E for bass);
  - 2nd, 5th, 7th and 9th position.
- Custom settings choose a **position** and which **strings** to use instead of clef and ledger lines. Notes are always playable there; for example, no E♭ below the open low E.
- **Tablature under the notes** (optional): the exercise is written on a staff and on a linked tablature staff, fingered in the exercise's position.
- **No MIDI needed:**
  - click the notes on the on-screen **fretboard**; after a mistake it shows where the note is;
  - or put "Your notes" on **tablature** and type fret numbers in MuseScore.
- Flash cards: name the note, or **find it on the fretboard**, where the octave counts. Feedback shows every place on the neck where the note can be played.

**Flash cards (note naming)**
- Treble, bass, alto or tenor clef, or a random grand staff.
- 0–5 ledger lines, with lines only, spaces only or both.
- Any key signature, and optional accidentals.
- Answer with the note-name buttons, the letters on your computer keyboard, the on-screen piano or a MIDI keyboard.
- Session length: a 60-second challenge, 20 notes, or endless. Your best score is kept.
- **Adaptive drill**: notes you miss or answer slowly come up more often (weak-spot review).
- English (C D E), solfège (Do Re Mi) or German (H) note names.

**Progress**
- Day streak, minutes today against a daily goal, session count and best score.
- Accuracy chart of the last 30 sessions.
- "Notes to work on": accuracy, average reaction time and the note you most often confuse each one with.

See [docs/FEATURES.md](docs/FEATURES.md) for the survey of open-source and commercial trainers this feature set comes from, and the roadmap.

## Requirements

MuseScore Studio **4.7 or newer**. The plugin uses part and staff editing functions that were added to the plugin API in 4.7. CI tests it against the oldest supported release and the latest one every week.

## Installation

1. Download `SightReadingTrainer-x.y.z.zip` from the [latest release](https://github.com/lolgab/musescore-sight-reading/releases/latest).
2. Unzip it into your MuseScore plugins folder, so you end up with `…/Plugins/SightReadingTrainer/SightReadingTrainer.qml`.
   - macOS / Linux: `~/Documents/MuseScore4/Plugins`
   - Windows: `%USERPROFILE%\Documents\MuseScore4\Plugins`
3. In MuseScore, go to **Home › Plugins** (or **Plugins › Manage plugins**) and enable **Sight Reading Trainer**.

## Usage

1. Create a new empty score (**File › New**, any instrument) and open **Plugins › Sight Reading Trainer**.
   - The trainer turns the score into a practice score: a piano part plus a "Your notes" staff.
   - If you open it on a score that already has music, it asks before replacing anything. The change can be undone.
2. **Read & play**: pick a level and press **New exercise**.
3. To have your playing checked:
   1. Click into the score window and press **N** (note input).
   2. Play the notes on your MIDI keyboard. Typing letters works too.
   3. The trainer moves the input cursor to the next note for you.
   4. When you finish, you get your accuracy, notes per minute and reaction time.
4. **Flash cards**: choose a clef and range, press **Start**, and name the notes as fast as you can.

> **What is graded.** MuseScore gives plugins no access to raw MIDI events, so
> notes reach the plugin through step-time note input. The trainer therefore
> grades **pitch only**. Practise the rhythm with ▶ Listen, the metronome and
> the count-in.

## Development

```
src/SightReadingTrainer/        the plugin folder that ships in the zip
  SightReadingTrainer.qml       UI and session logic
  lib/                          pure JS (QML ".pragma library") modules
    theory.js generator.js levels.js stats.js checker.js
    presets.js                  custom settings form and saved presets
    instruments.js              piano / guitar / bass: tuning, positions, fret lookup
    score.js                    writes exercises into MuseScore / reads input
    playback.js                 notices when playback reaches the end ("Keep going")
  ui/                           small QML components
tests/                          Node unit tests for lib/
tests/musescore/                end-to-end smoke tests inside a real MuseScore
```

```sh
node --test tests/*.test.mjs             # unit tests (no MuseScore needed)
node scripts/lint-qml.mjs                # qmllint, fails on syntax errors
node --test tests/musescore/smoke.mjs    # runs inside MuseScore (set MSCORE=/path/to/mscore)
scripts/package.sh                       # builds dist/SightReadingTrainer-<version>.zip
```

How the smoke tests work:
1. They copy a headless test plugin next to `lib/` into your plugins folder.
2. They run `mscore -o out.musicxml in.mscx --extension musescore://extensions/v1/srtsmoketest/smoketest.qml`.
3. They check the exported MusicXML (pitches, spelling, clefs, keys, time signatures, colours).
4. They also load the real plugin UI and drive the wait-mode and flash-card flows, simulating MIDI input.

To try your working copy in MuseScore, create a real `SightReadingTrainer` folder in your plugins folder and
symlink the files inside it. MuseScore does not descend into a symlinked folder, so linking the folder itself
makes the plugin invisible. Restart MuseScore afterwards; plugins are only scanned at startup.

```sh
P=~/Documents/MuseScore4/Plugins/SightReadingTrainer
mkdir -p "$P" && ln -s "$PWD"/src/SightReadingTrainer/* "$P"/
```

## Releases

Releases are automatic:
1. Commits on `main` follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat: …`, `fix: …`).
2. [release-please](https://github.com/googleapis/release-please) keeps a release PR open that bumps the plugin version and `CHANGELOG.md`.
3. Merging that PR tags the release, and the workflow attaches the plugin zip to it.

## License

GPL-3.0, the same license family as MuseScore. See [LICENSE](LICENSE).
