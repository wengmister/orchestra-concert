// Play the whole piece without graphics and write one recording per part.
//   node tools/rehearse.mjs dist/public rehearsal [part]
import fs from 'fs';
import load from '@mujoco/mujoco';
import { CelloPlayer, DT, OboePlayer, PianoPlayer } from '../src/players.js';
import { Cello, Engine, FRAME, Oboe, Piano } from '../src/sound.js';
import { LENGTH, PARTS, seconds } from '../src/score.js';

const [site, folder, only] = process.argv.slice(2);
const mj = await load();
const engine = new Engine(new WebAssembly.Module(fs.readFileSync(`${site}/audio.wasm`)));
const tables = JSON.parse(fs.readFileSync(`${site}/tables.json`));
const parts = { cello: [CelloPlayer, Cello], oboe: [OboePlayer, Oboe], piano: [PianoPlayer, Piano] };
for (const [name, [Player, Voice]] of Object.entries(parts)) {
  if (only && only !== name) continue;
  const notes = PARTS[name].map(([beat, span, note, loud]) => [seconds(beat), seconds(beat + span), note, loud]).sort((a, b) => a[0] - b[0]);
  let t = performance.now();
  const player = new Player(mj, fs.readFileSync(`${site}/${name}.xml`, 'utf8'), notes);
  const ready = performance.now() - t;
  const voice = new Voice(engine, tables[name]);
  const frames = Math.round(seconds(LENGTH) / DT), sound = new Float32Array(frames * FRAME), trace = [];
  let physics = 0, audio = 0;
  for (let i = 0; i < frames; i++) {
    t = performance.now(); const state = player.step(true); const t1 = performance.now();
    const y = voice.step(state); audio += performance.now() - t1; physics += t1 - t;
    for (let k = 0; k < FRAME; k++) sound[i * FRAME + k] = y[k];
    if (name !== 'piano') trace.push(name === 'cello' ? [state.bows, state.fingers] : [state.pressure, state.keys]);
  }
  fs.writeFileSync(`${folder}/${name}.f32`, sound);
  fs.writeFileSync(`${folder}/${name}.json`, JSON.stringify({ notes, trace }));
  console.log(`${name.padEnd(6)} ready in ${ready.toFixed(0)} ms, physics ${(physics / frames / DT / 10).toFixed(1)}% and sound ${(audio / frames / DT / 10).toFixed(1)}% of real time, warnings ${Array.from({ length: 8 }, (_, i) => player.data.warning?.get?.(i)?.number ?? 0).join('')}`);
}
