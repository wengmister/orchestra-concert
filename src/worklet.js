// Runs on the audio thread. Turns control frames into sound, 2 ms at a time.
import { Cello, Engine, FRAME, Horn, Oboe, Piano } from './sound.js';

const SILENT = { cello: { bows: [], fingers: [] }, oboe: { pressure: 0, lip: 1, reed: 0, keys: [0, 0, 0, 0, 0, 0, 0] }, horn: { pressure: 0, lip: 170, rotors: [0, 0, 0, 0] }, piano: { keys: [], sustain: 0 } };
const LEVEL = { cello: 10.5, oboe: .046, horn: 2.1e-5, piano: 4.7 };

class Players extends AudioWorkletProcessor {
  constructor({ processorOptions: { wasm, tables } }) {
    super();
    const engine = new Engine(new WebAssembly.Module(wasm));
    this.voices = { cello: new Cello(engine, tables.cello), oboe: new Oboe(engine, tables.oboe), horn: new Horn(engine, tables.horn), piano: new Piano(engine, tables.piano) };
    this.names = Object.keys(this.voices);
    this.blocks = this.names.map(() => new Float32Array(FRAME));
    this.used = FRAME;
    this.queue = [];
    this.played = 0; // Index of the frame being heard.
    this.last = SILENT;
    this.late = 0;
    this.port.onmessage = ({ data }) => {
      if (data.physics) {
        this.physics = data.physics;
        this.physics.onmessage = ({ data: frames }) => this.queue.push(...frames);
      }
    };
  }
  next() {
    const frame = this.queue.shift();
    if (frame) this.last = frame;
    else if (this.played) this.late++; // Hold everything still until the physics catches up.
    const state = frame ?? { ...SILENT, index: this.played };
    this.names.forEach((name, i) => {
      const sound = this.voices[name].step(state[name] ?? SILENT[name]);
      for (let k = 0; k < FRAME; k++) this.blocks[i][k] = LEVEL[name] * sound[k];
    });
    if (frame) this.played = frame.index;
    this.used = 0;
    if (++this.count % 4 === 0 || !frame) this.physics?.postMessage(this.played);
    if (this.count % 8 === 0) this.port.postMessage({ played: this.played, late: this.late });
  }
  count = 0;
  process(_, outputs) {
    for (let k = 0; k < outputs[0][0].length; k++) {
      if (this.used === FRAME) this.next();
      for (let i = 0; i < this.names.length; i++) outputs[i][0][k] = this.blocks[i][this.used];
      this.used++;
    }
    return true;
  }
}
registerProcessor('players', Players);
