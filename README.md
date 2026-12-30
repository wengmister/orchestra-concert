# Orchestra Concert

An oboe, a horn, a cello and a grand piano play Pachelbel's Canon in D, live in the browser. The instruments are
[Orchestra Menagerie](https://github.com/wengmister/orchestra-menagerie) models simulated in MuJoCo. Simple players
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

## Run it

Needs [uv](https://docs.astral.sh/uv/), Node.js 20 or later and GCC.

```sh
npm ci
uv run --locked tools/build.py
uv run --locked tools/check.py
uv run --locked tools/check.py plain
uv run --locked tools/serve.py    # http://localhost:8123
```

`dist` works on any static host.

## Orchestra Menagerie

The models and sound engine come from [Orchestra Menagerie v0.0.1](https://github.com/wengmister/orchestra-menagerie/tree/v0.0.1).
[`pyproject.toml`](pyproject.toml) selects the tag and [`uv.lock`](uv.lock) pins the commit. For an upgrade, change
the tag and run `uv lock`, then rebuild and check both performances. [`tools/export.py`](tools/export.py) uses some
private Python APIs. The WebAssembly build also depends on the C entry points in that release.

## Checks and hosting

CI checks the scripts and both versions of the score on pushes and pull requests. During private review,
the full build needs Git access to Menagerie. Run both rehearsal commands above to compare WebAssembly
with Python, measure tuning and check hammer strikes.

Once both repositories are public, CI will also build and rehearse the site. For an approved deployment,
select GitHub Actions as the Pages source, then run **Concert CI and Pages** from `main` with **deploy**
checked. Only `dist/` goes to Pages. A push alone never publishes the site.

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
