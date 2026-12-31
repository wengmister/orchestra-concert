# Instrument Studio

Play any of the 28 Orchestra Menagerie instruments on its own. Each bowed instrument
comes with a matching bow. Switch between [Instrument Studio](https://wengmister.github.io/orchestra-concert/studio/)
and [Canon in D](https://wengmister.github.io/orchestra-concert/) in the header.
The [local build](../GUIDE.md#run-locally) serves both pages. Audio needs localhost or HTTPS.

## Try it

Choose **Play phrase** to hear a repeating pattern. Left-drag to play the instrument,
right-drag to rotate the view and scroll to zoom. The crosshair restores the view.
On a touchscreen, drag empty space to rotate and pinch to zoom. The gold button and
**Space** offer a playing shortcut.

| Instrument | Try this |
| --- | --- |
| Trumpet and tuba | Toggle a piston, blow, then vary finger force and lip resonance. Extend the trumpet slide with valve 3 down. |
| Horn and trombones | Press a rotor lever. On the horn the fourth lever changes sides. On a trombone move the handslide as you blow. |
| Woodwinds | Press 1 through 6 in order. T is the thumb or register key. The flute and piccolo also have a jet delay control. |
| Violin, viola, cello and double bass | Drag the bow to play. Click a string or its note label to pluck. Vary the finger stop and force. |
| Piano and celesta | Hold a key and watch its action. A light touch may leave the hammer short of a strike. Try sustain on the piano. |
| Harp | Hold a string, adjust its pull and release it. |
| Percussion | Strike a head, cymbal or individual glockenspiel bar. Change the impulse or damp a ringing note. |

For keys, harp strings and bars, use the range slider to reach every note and **A S D F G H J K**
to play the displayed group. Click a moving part directly or use the numbered labels on winds.

## Bow and pluck by hand

On the [viola](https://wengmister.github.io/orchestra-concert/studio/#viola), grab the stick or **Move** and drag along
the bow for a stroke. Move toward the neck or bridge to change the sounding point.
Try both at once. Reverse your hand to reverse the stroke. Hold still to stop.
If the instrument looks edge-on, rotate the view until you can see both directions.

Drag the tip or **Tilt** vertically to cross strings. You can leave the bow at an intermediate
angle. The string buttons in Controls align the bow with a particular string. Hold **Space**
for an assisted stroke at the panel's speed. When you drag the stick, your hand sets the speed.

Click a string or a note on the model to pluck. Pull across it and release for a louder note.
On the harp, point at a string to see its name.

## Disturb the instrument

Start **Play phrase**. Drag **Lift** upward, hold it clear and listen to the note decay.
Drag down to increase the load. You can also scroll up or down while holding the stick.
Grab the moving bow to take over a stroke. The phrase keeps time and the player resumes on release.

On winds, hold a key or valve to override the automatic fingering. Release to return control
to the player. Drag a trombone handslide along its tubes or pull the trumpet's third-valve
slide. Drag the instrument body, or hold **Shift** and drag from any part to pull on the mount.
**Reset** restores the scene, controls and camera.

The gold and mint traces show the last 1.8 seconds of playing, each with its own vertical scale.
For bows they show the normal force in newtons and clearance above the nearest string in
millimetres. Other instruments show the active joint's angle or travel from zero and the
body's distance from rest. The blue trace shows 24 ms of the 48 kHz signal sent to the audio
worklet, the part of the browser that sends samples to your speakers. The level is the
root mean square over that window, in decibels relative to digital full scale (dBFS).

**Download MuJoCo scene** saves the current instrument's standalone MuJoCo XML file (MJCF). For example, from
the built site folder run `python -m mujoco.viewer --mjcf studio/trumpet.xml`. The browser supplies
the player forces, sound, graphs and [detailed display surfaces](../GUIDE.md#instrument-surfaces) separately. The original Menagerie models move freely. These scenes add support springs.

## How it works

- [export_studio.py](../tools/export_studio.py) generates MuJoCo XML, adds three translational spring joints for the support,
  exports acoustic parameters and checks the shared WebAssembly solver. There are no
  prerecorded notes. The support is a demonstration fixture. It holds orientation fixed and
  allows translation along all three axes. The browser counterbalances keyboard weight so
  gravity still returns the hammers.
- [player.js](player.js) applies forces at the instrument joints. [worker.js](worker.js) runs
  MuJoCo in WebAssembly. Three.js reads the resulting body poses. The display reports degrees
  of freedom including the support and any bow carriage. The demo uses the standard seven-key
  woodwinds and the simplified training strings. Studio's bowed
  scenes use a 250 µs step and softer hair contact to keep the normal force steady.
  Each string has two independently sprung segments. In Studio they meet on the
  nut-to-bridge line at rest, with matching contact surfaces so a fast return stroke
  can cross the end of the fingerboard. The visible wire keeps its original thickness.
  The carriage supports stroke, distance along the strings, tilt and lift. The pointer
  moves spring targets. The hair can touch multiple strings, particularly near the nut.
- [sound.js](sound.js) drives the solver in 2 ms blocks at 48 kHz. The simulated hair contact
  sets bow force and the carriage sets bow speed. The finger stop and load are prescribed.
  On release, [studio_audio.c](../tools/studio_audio.c) uses the measured lateral pull to add
  a triangular deflection to the vibrating string at the picked position.
  The phrase eases into bow changes and adds light vibrato on stopped notes. The solo listening
  settings reduce bow noise and roll off the upper frequencies earlier.
  The wind models use measured valve, rotor, key and slide motion plus breath and lip or jet
  settings. Hammers trigger notes at 94% of travel. Harp releases use measured displacement.
  Of the pedals, only piano sustain affects the sound.
- Percussion sends the same strike impulse to the joint and the acoustic modes. Damping acts
  on the sound. Pulling the mount alone leaves the striker idle. The snare uses measured wire speed with
  an approximate noise response. Harp motion runs at 0.1× and percussion at 0.05× with the
  original MuJoCo timesteps. Sound plays at normal pitch.
- [check_studio.mjs](../tools/check_studio.mjs) checks the picker against the exports and exercises manual play,
  sound, motion, disturbance, release, reset and phrase playback for every instrument.
  It also checks all four strings on each bowed instrument, bow contact during fast
  drags across the end of the fingerboard, audio decay and recovery during a lift,
  wind fingerings and slide overrides, and every harp string. To check just one instrument,
  run `npm run test:studio -- violin`.

Both pages share the [solver bindings](../src/sound.js) and [mesh builder](../src/geometry.js).
See [NOTICE](../NOTICE) and [LICENSE](../LICENSE).
