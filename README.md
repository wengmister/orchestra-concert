# Orchestra Concert

An oboe, a cello and a grand piano play Pachelbel's Canon in D, live in the browser. The instruments are
[Orchestra Menagerie](https://github.com/wengmister/orchestra-menagerie) models simulated in MuJoCo. Simple players
push on them with forces, and the sound is calculated from what the instruments do. Nothing is a recording.

Visitors can join in: press piano or oboe keys while the trio plays, or change the weight of the bow.

## Run it

Needs [uv](https://docs.astral.sh/uv/), Node.js 20 or later and GCC.

```sh
npm install
uv run tools/build.py     # writes dist
uv run tools/serve.py     # http://localhost:8123
uv run tools/check.py     # tuning, timing and agreement with the Python sound
```

`dist` works on any static host.

## Orchestra Menagerie

The models, the C sound engine and its constants come from the menagerie at the commit pinned in
[`pyproject.toml`](pyproject.toml). Nothing is copied into this repository. To move to a newer version, change `rev`, then
run `uv sync`, the build and the check. [`tools/export.py`](tools/export.py) reads some internals of the sound classes, so
it may need changes when they do. `src/sound.js` is a port of the Python code around the C engine.

## Files

| File | Role |
| --- | --- |
| `src/score.js` | The arrangement |
| `src/players.js` | Players that turn notes into forces |
| `src/physics.js` | Worker that runs the players and MuJoCo slightly ahead of the sound |
| `src/sound.js`, `src/worklet.js` | The sound models, on the audio thread |
| `src/stage.js`, `src/main.js` | Scene, camera and controls |

## Simplifications

- The cello's strings are rigid in the physics and vibrate only in the sound model. Flexible strings are about ten times
  too slow for a browser.
- The oboe's breath follows the score instead of a simulated player.
- A little room echo is added at the end.
