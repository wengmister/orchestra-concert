# Orchestra Concert

**[Play Canon in D in your browser](https://wengmister.github.io/orchestra-concert/)**

An oboe, a horn, a cello and a grand piano play Pachelbel's Canon in D, live in the browser. The instruments are
Orchestra Menagerie models simulated in MuJoCo. Simple players
push on them with forces, and the sound is calculated from what the instruments do. Nothing is a recording.

Visitors can join in: press piano keys, oboe keys or horn levers while the others play, or change the weight of the bow.

## Music

Pachelbel wrote the canon for three violins over a bass line. Here the oboe leads and the horn answers two bars later, an
octave lower. The piano fills in the harmony and takes two variations, and the cello and the horn each get a solo.

The variations follow the [edition by Michael Fischer v. Mollard](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2047)
for the Mutopia Project (Mutopia-2015/09/02-2047), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Changed: a selection of the variations, moved between instruments and octaves.

## Expression

The score in `src/score.js` holds only notes and lengths. There is no MIDI file and no recorded performance behind it.
[`src/expression.js`](src/expression.js) adds what a score leaves to the musicians, by rule: tempo that moves and settles,
the rise and fall of phrases, weight on strong beats and high notes, slurs, breaths, spread chords and pedal. The players
then do it physically: hammer speed, bow speed and weight, a rocking finger, lips, breath and tongue.

The Expression button switches to the bare notes for comparison.

## Run locally

Use [uv](https://docs.astral.sh/uv/) and Node.js 20 or later. The [browser exports](runtime/v0.0.1)
include the quartet's four models, the synthesis parameters and the WebAssembly sound engine.
You can run the concert without access to the Menagerie source.

```sh
npm ci
uv sync --locked --no-install-package orchestra-menagerie --no-install-package ziglang
uv run --no-sync tools/build.py --bundled
uv run --no-sync tools/serve.py    # http://localhost:8123
```

## Checks and hosting

CI builds the site and rehearses both performances on pushes to `main` and on pull requests. To run
the tuning and hammer checks locally, use `uv run --no-sync tools/check.py --bundled` and repeat
with `plain` appended. To deploy after both checks pass, run **Concert CI and Pages** from
`main` with **deploy** checked. Only `dist/` goes to GitHub Pages.

## Regenerate the exports

This step requires access to the [Orchestra Menagerie source](https://github.com/wengmister/orchestra-menagerie)
and GCC. [`pyproject.toml`](pyproject.toml) selects v0.0.1 and [`uv.lock`](uv.lock) fixes the exact commit.
The default build regenerates the browser files. The full checks also compare WebAssembly with Python.

```sh
uv run --locked tools/build.py
uv run --locked tools/check.py
uv run --locked tools/check.py plain
```

For a new Menagerie release, change the tag, run `uv lock`, then rebuild and check both performances.
Copy the six files from `dist/public/` into `runtime/<tag>/` for the bundled build.
[`tools/export.py`](tools/export.py) depends on the Python models and the C entry points in that release.

## License

The code uses the [Apache License 2.0](LICENSE). The [score attribution](#music) and [credits](NOTICE)
cover the arrangement, synthesis measurements and libraries bundled in the site.

## Files

| File | Role |
| --- | --- |
| `src/score.js` | The arrangement |
| `src/expression.js` | The interpretation: timing, loudness, joins and pedal |
| `src/players.js` | Players that turn notes into forces |
| `src/physics.js` | Worker that runs the players and MuJoCo slightly ahead of the sound |
| `src/sound.js`, `src/worklet.js` | The sound models, on the audio thread |
| `src/stage.js`, `src/main.js` | Scene, camera and controls |

## Simplifications

- The cello's strings are rigid in the physics and vibrate only in the sound model. Flexible strings are about ten times
  too slow for a browser.
- The breath, lips and tongue of the oboe and the horn are set directly instead of by a simulated player. The oboe's
  lip opening is an addition here, the menagerie's own oboe has a fixed one.
- The oboe's vibrato changes loudness and tone, not pitch.
- A little room echo is added at the end.
