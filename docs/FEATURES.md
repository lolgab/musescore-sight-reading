# Feature survey and roadmap

This page lists the features of existing note-reading and sight-reading
software, says which ones this plugin implements, and explains why the rest
are out of reach for a MuseScore plugin. The survey was done in December 2026.

## What other tools do

**Open source**

| Tool | Notable features |
|---|---|
| [ScoreDate](http://scoredate.sourceforge.net/) | Line, rhythm and score games; 4 clefs; up to 4 extra ledger lines; keys and time signatures; MIDI or on-screen piano input; exercise editor; daily statistics |
| [kspgh/sight-reading-trainer](https://github.com/kspgh/sight-reading-trainer) | MuseScore 3 plugin; random 4/4 notes and rests; 20 levels; no checking |
| [ftrain/sightreading](https://github.com/ftrain/sightreading) | 23 levels in order: rhythm, then keys around the circle of fifths; drills each hand, then both; mastery gating; tempo rises as you master levels |
| [sightreading.training](https://github.com/leafo/sightreading.training) | Generated staves and flash cards, MIDI input, statistics |
| [Piano Booster](https://www.pianobooster.org/) | Follow-you mode; play one hand while it plays the other; loop bars |

**Commercial**

| Tool | Notable features |
|---|---|
| [Sight Reading Factory](https://www.sightreadingfactory.com/) | Unlimited exercises; fine control of rhythm, range, leaps, accidentals and keys; rhythm-only mode |
| [Piano Marvel](https://pianomarvel.com/feature/sasr) | SASR adaptive placement test; wait-for-you practice mode; progress chart |
| [Tenuto / musictheory.net](https://www.musictheory.net/products/tenuto) | Note, key and interval drills; 8 clefs; ledger-line range per clef; lines only or spaces only; timed challenge with high scores |
| [Note Rush](https://apps.apple.com/app/id1083801827) | 15 levels from the C position to the grand staff with ledger lines; microphone or MIDI input |
| [Read Ahead](https://apps.apple.com/app/id806292431) | Hides the bar you are playing; short daily sessions |
| Simply Piano, Flowkey, Synthesia, Melodics | Wait mode; hands separately; streaks and daily goals; memory mode |
| Note Sight (iOS) | Per-note heatmap with the note you most often confuse it with; reaction time; weak-spot review; "Two bars from memory" |
| EarMaster, Rhythm Sight Reading Trainer | Tap rhythms with timing feedback; sight-singing |
| Guitar and bass reading methods, Fret Pro, Yousician | Reading by position (open, 2nd, 5th, 7th...) and string by string; guitar keys; fretboard note finding; tablature alongside notation; microphone input |

## Implemented

| Feature | Inspired by |
|---|---|
| Graded levels: C position → rhythm → keys → ledger lines → grand staff → 6/8 → accidentals → dyads → syncopation → alto/tenor | ftrain, Note Rush, Sight Reading Factory |
| Custom generator: clef, ledger range, key, minor, time, measures, note values, leap, rests, accidentals, chords, syncopation, five-finger position | Sight Reading Factory, ScoreDate |
| Beat-aware rhythm grouping | Sight Reading Factory |
| Rhythm-only drills: one repeated note, rests and every note value | Sight Reading Factory, ScoreDate |
| Keep going: a new exercise starts when playback reaches the end; repeat rounds with rising tempo | Sight Reading Factory (continuous mode), Melodics (tempo ramp) |
| Wait mode with MIDI or note-input checking, green/red notes, next-note highlight, retry on mistakes | Piano Marvel, Synthesia, Flowkey |
| Read ahead (current bar hidden) | Read Ahead |
| Memory mode (study, then play with notes hidden) | Melodics, Note Sight |
| Listen, metronome and count-in through MuseScore playback; tempo per level | everyone |
| Mastery gating with next-level / go-back suggestions | ftrain, Piano Marvel |
| Flash cards: clefs, ledger lines, lines/spaces, keys, accidentals; buttons, keyboard, on-screen piano or MIDI input | Tenuto, Note Rush, ScoreDate |
| Timed 60-second challenge, 20-note runs, high score, streaks | Tenuto, Note Rush |
| Adaptive weak-spot weighting | Note Sight, spaced-repetition apps |
| Accuracy history chart, notes to work on with the usual confusion, day streak, daily goal | Note Sight, Melodics, ScoreDate |
| English, solfège and German note names | ScoreDate |
| Saved custom presets (★ in the exercise list) | Sight Reading Factory |
| Guitar and bass guitar: octave clefs, instrument playback, level ladders by position and string, position/strings custom ranges limited to playable notes | guitar and bass reading methods |
| On-screen fretboard answers with "where it was" feedback; tablature answer staff; fretboard flash cards | Fret Pro, Yousician |
| Notation with a linked tablature staff, fingered in the exercise's position | guitar and bass reading methods |

## Roadmap (feasible)

- Interval and landmark-note drills, key-signature identification
- Triplets and ties in generated rhythms (`Cursor.addTuplet` is available)
- Hands-separate drills on the grand staff (left hand only / right hand only)
- Practise wait mode on any open score (real repertoire)
- Rhythm tapping in the plugin window with latency calibration
- SASR-style placement test that picks your starting level
- Export and import of presets and results for teachers

## Not feasible inside a MuseScore plugin

- **Live rhythm or timing grading.** Plugins cannot read MIDI events or the playback position. Notes arrive through step-time input.
- **Microphone pitch detection.** There is no audio input API, and MuseScore does not ship Qt Multimedia. A guitar or bass is answered on the fretboard, on tablature or with a MIDI instrument instead.
- **Falling-notes view, leaderboards, cloud sync.**
