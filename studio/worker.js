// The same MuJoCo step feeds both the renderer and the acoustic solver.
import load from '../vendor/mujoco/mujoco.js';
import { describeGeometry } from '../src/model.js';
import { Player, DT } from './player.js';
import { FRAME } from '../src/sound.js';
import { voice } from './sound.js';

const levels = {
  piano: 6, celesta: 4, harp: .045, snare_drum: .8, cymbal: .38, glockenspiel: 2.3, timpani: 5, bass_drum: 3,
  violin: 27, viola: 40, cello: 30, double_bass: 23,
  trumpet: .000035, tuba: .000055, trombone: .00006, bass_trombone: .000065, french_horn: .00005,
  oboe: .08, piccolo: .08, clarinet: .42, saxophone: .26, cor_anglais: .27,
  bass_clarinet: .3, eb_clarinet: .24, contrabass_clarinet: .28,
};
let player, module, sound, audio, timer, last, report, idle;
const pending = [];
// Keep the most recent 48 ms of the signal sent to the audio worklet.
const waveform = new Float32Array(24 * FRAME);

function scene({ m, bodies, pedals, site, strings, t }) {
  return {
    bodies, pedals, ...describeGeometry(m),
    harp: t.family === 'harp' && t.notes.map(n => ['bridge', 'nut'].map(end => site('string' + n + '_' + end))),
    bow: t.family === 'bowed' && [site('hair_start'), site('hair_end')],
    strings: strings?.map(s => [s.nut, s.bridge]),
    buttons: (t.intervals || t.limits || []).map((_, i) => site('button' + i)),
    coords: m.nv, us: m.opt.timestep * 1e6,
  };
}

function pose(meter = player.monitor()) {
  const { d, active, on, last, j, t, controls } = player;
  const bow = player.strings && {
    angle: d.qpos[j.cross], draw: d.qpos[j.draw], bridge: 9.5 - 100 * d.qpos[j.station] / t.scaleM,
    targets: t.notes.map((_, index) => player.bowAngle({ ...controls, index })),
  };
  return { pos: Float32Array.from(d.xpos), quat: Float32Array.from(d.xquat), active, on, last,
    meter, bow, pull: controls.pull, slide: player.state?.slide ?? 0, time: d.time };
}

function tick() {
  const now = performance.now();
  const frames = Math.min(16, Math.floor((now - last) / (1000 * DT)));
  if (frames <= 0) return;
  last = Math.max(last + frames * 1000 * DT, now - 32);
  const gain = levels[player.t.name] ?? .14;
  const samples = new Float32Array(frames * FRAME);
  const history = [];
  let meter;
  for (let i = 0; i < frames; i++) {
    const state = player.step();
    meter = player.monitor();
    history.push(meter.force ?? meter.value, meter.gap ?? meter.mount);
    const block = sound.step(state);
    for (let k = 0; k < FRAME; k++) samples[i*FRAME+k] = .55 * Math.tanh(gain * block[k] / .55);
  }
  waveform.copyWithin(0, samples.length);
  waveform.set(samples, waveform.length - samples.length);
  if (audio) audio.postMessage(samples, [samples.buffer]);
  else {
    // Preserve the onset of the first strike while AudioWorklet initializes.
    pending.push(samples);
    if (pending.length > 8) pending.shift();
  }
  report.push(...history);
  if (report.length >= 16) {
    postMessage({ pose: pose(meter), history: report, waveform });
    report = [];
  }
  if (!player.sequence && !player.controls.on && !player.drag && !player.bowHand && !player.picks.size && now > idle) {
    clearInterval(timer);
    timer = null;
  }
}

function run() {
  idle = performance.now() + 9000;
  if (!timer) {
    last = performance.now();
    timer = setInterval(tick, 8);
  }
}

onmessage = async ({ data }) => {
  try {
    if (data.settings) {
      const [mj, wasm] = await Promise.all([load(), WebAssembly.compileStreaming(fetch('../public/audio.wasm'))]);
      module = wasm;
      player = new Player(mj, data.xml, data.settings);
      sound = voice(module, player.t);
      report = [];
      postMessage({ scene: scene(player), pose: pose() });
    } else if (data.reset) {
      player.reset();
      waveform.fill(0);
      report = [];
      pending.length = 0;
      sound = voice(module, player.t);
      audio?.postMessage(null);
    } else if (data.audio) {
      audio = data.audio;
      for (const block of pending.splice(0)) audio.postMessage(block, [block.buffer]);
    } else if (data.controls) {
      player.controls = data.controls;
    } else if ('sequence' in data) {
      player.sequence = data.sequence;
      player.time = 0;
    } else if ('drag' in data) {
      player.drag = data.drag;
    } else if ('bowHand' in data) player.bowHand = data.bowHand;
    else if (data.pick) player.pickString(data.pick);
    else if ('slidePull' in data) player.slidePull = data.slidePull;
    else if ('hit' in data) player.hit = data.hit;
    run();
  } catch (error) {
    clearInterval(timer);
    postMessage({ error: String(error) });
  }
};
