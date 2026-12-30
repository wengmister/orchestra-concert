// Compare the browser sound with Python. Run by tools/check.py.
import fs from 'fs';
import { Cello, Engine, FRAME, Horn, Oboe, Piano } from '../src/sound.js';
const [site, folder] = process.argv.slice(2);
const engine = new Engine(new WebAssembly.Module(fs.readFileSync(`${site}/audio.wasm`)));
const tables = JSON.parse(fs.readFileSync(`${site}/tables.json`));
for (const [name, voice] of [['cello', new Cello(engine, tables.cello)], ['oboe', new Oboe(engine, tables.oboe, () => 0)], ['horn', new Horn(engine, tables.horn)], ['piano', new Piano(engine, tables.piano)]]) {
  const frames = JSON.parse(fs.readFileSync(`${folder}/${name}_frames.json`));
  const expected = new Float64Array(new Uint8Array(fs.readFileSync(`${folder}/${name}_sound.f64`)).buffer);
  let worst = 0, peak = 0; const t = performance.now(); const y = frames.map((f) => Float64Array.from(voice.step(f)));
  const ms = performance.now() - t;
  y.forEach((block, i) => block.forEach((x, k) => { worst = Math.max(worst, Math.abs(x - expected[i * FRAME + k])); peak = Math.max(peak, Math.abs(expected[i * FRAME + k])); }));
  if (!frames.length || expected.length !== frames.length * FRAME || y.some(block => block.length !== FRAME)
      || !(peak > 0) || !Number.isFinite(worst / peak) || worst / peak > 1e-9) process.exitCode = 1;
  console.log(name.padEnd(6), `largest error ${(worst / peak).toExponential(1)} of peak ${peak.toPrecision(3)}, ${(100 * ms / (frames.length * 2)).toFixed(1)}% of real time`);
}
