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

Use [uv](https://docs.astral.sh/uv/) and Node.js 20 or later. The [quartet exports](runtime/v0.2.0)
and [Studio exports](runtime/studio) include all the models and synthesis parameters.
Both pages use one WebAssembly sound engine. The bundled build needs no Menagerie checkout.

```sh
npm ci
uv sync --locked --no-install-package orchestra-menagerie --no-install-package ziglang
uv run --no-sync tools/build.py --bundled
npm test
uv run --no-sync tools/serve.py    # http://localhost:8123
```

Open [Canon in D](http://localhost:8123/) or [Instrument Studio](http://localhost:8123/studio/).
The header switches between the two. Returning to Studio restores the last instrument
when the browser allows session storage.
Each instrument has a direct link, including [viola](http://localhost:8123/studio/#viola).
Right-drag to rotate the camera on either page. In Studio, left-drag the bow to play
or pull and release a string to pluck it. See the [Studio guide](studio/) for more gestures.
Serve the whole `dist/` folder so both pages can load `src/`, `public/` and `vendor/`.

## Instrument surfaces

[Six detailed drawings](runtime/visuals/) add curved brass tubing, moving valve caps,
carved bridges and open sound holes. Studio fetches one compressed drawing when
you select a trumpet, tuba, violin, viola, cello or double bass. The quartet uses
the same cello. Each surface follows its named MuJoCo body. The original models
still determine contact forces and sound, so small clearances can differ from
what you see. XML downloads contain the standalone simulation.

To refresh these optional assets from verified Menagerie drawings, run
`uv run --no-sync tools/export_visuals.py PATH_TO_GEOMETRY` with the folder
containing the brass and strings models and their manifests. Rebuild the
bundled site and rerun `npm test` before publishing.

## Checks and hosting

CI builds the site, checks all 28 Studio instruments and rehearses both performances on pushes
to `main` and on pull requests. To run
the tuning and hammer checks locally, use `uv run --no-sync tools/check.py --bundled` and repeat
with `plain` appended. To deploy after the checks pass, run **Concert CI and Pages** from
`main` with **deploy** checked. Only `dist/` goes to GitHub Pages.

## Regenerate the exports

Both demos use Orchestra Menagerie v0.2.0. The bundled build above works from this
public repository alone. Regenerating the exports requires access to the Menagerie
source repository, GCC and the pinned Zig compiler. [pyproject.toml](pyproject.toml)
selects the tag and [uv.lock](uv.lock) records its exact commit.

```sh
uv run --locked tools/build.py
uv run --locked tools/check.py
uv run --locked tools/check.py plain
```

For a new release, update the tag and run `uv lock` before these checks. Compare the
browser and Python voices, then copy the six files from `dist/public/` into the
matching `runtime/<tag>/` folder. [export.py](tools/export.py) uses both the Python
models and the native audio interface.

### Studio models

```sh
uv run --locked tools/export_studio.py
uv run --no-sync tools/build.py --bundled
npm test
```

The exporter checks the version and compares the compiled sound engine with the
quartet bundle before writing all 28 XML and JSON pairs. Review the files in
[runtime/studio](runtime/studio) with the exporter changes. Studio uses the
lightweight training strings, a guided bow and seven-key woodwinds. These
choices keep the scenes responsive in a browser. See the [Studio guide](studio/)
for controls and limits.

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
| `src/model.js`, `src/geometry.js` | MuJoCo geometry and Three.js meshes for both pages |
| `studio/` | Individual instrument viewer, player and controls |

## Simplifications

- The quartet uses rigid cello strings for contact. The sound engine models their vibration.
- The wind players control breath, lips and tongue directly. Concert adds a variable lip opening to the oboe.
- The oboe player varies breath and reed opening to shape the tone and loudness.
- A little room echo is added at the end.
