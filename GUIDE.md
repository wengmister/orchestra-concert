# How Orchestra Concert works

The quartet uses four Orchestra Menagerie models. Scripted players apply forces to the instruments
and the sound engine responds to the simulation. No samples are used.

## Music

Pachelbel wrote the canon for three violins over a bass line. Here the oboe leads and the horn answers two bars later, an
octave lower. The piano fills in the harmony and takes two variations, and the cello and the horn each get a solo.

The variations follow the [edition by Michael Fischer v. Mollard](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2047)
for the Mutopia Project (Mutopia-2015/09/02-2047), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
We selected variations and moved them between instruments and octaves.

## Expression

The score in `src/score.js` holds only notes and lengths. There is no MIDI file and no recorded performance behind it.
[`src/expression.js`](src/expression.js) shapes the tempo, phrasing, accents, slurs, breaths, spread chords and pedal.
The players translate those choices into hammer speed, bow weight, finger motion, breath and tongue movement.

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
| `src/expression.js` | Timing, dynamics, articulation and pedal |
| `src/players.js` | Players that turn notes into forces |
| `src/physics.js` | Worker that runs the players and MuJoCo slightly ahead of the sound |
| `src/sound.js`, `src/worklet.js` | The sound models, on the audio thread |
| `src/stage.js`, `src/main.js` | Scene, camera and controls |

## Simplifications

- The cello's strings are rigid in the physics and vibrate only in the sound model. Flexible strings are about ten times
  too slow for a browser.
- The wind players control breath, lips and tongue directly. Concert adds a variable lip opening to the oboe.
- The oboe's vibrato changes loudness and tone while keeping pitch constant.
- A little room echo is added at the end.
