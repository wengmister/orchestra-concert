// Streaming sound of the instruments, computed from their physical state.
// This mirrors orchestra_menagerie/audio in Python and shares its C solver.

export const RATE = 48000;
export const FRAME = 96; // Samples per control frame, 2 ms.

export class Engine {
  constructor(module) {
    this.c = new WebAssembly.Instance(module, {}).exports;
    this.c._initialize?.();
  }
  zeros(n) {
    const pointer = this.c.malloc(8 * n);
    this.view(pointer, n).fill(0);
    return pointer;
  }
  put(values) {
    const pointer = this.c.malloc(8 * values.length);
    this.view(pointer, values.length).set(values);
    return pointer;
  }
  view(pointer, n) { return new Float64Array(this.c.memory.buffer, pointer, n); }
  state(bytes) { return this.zeros(Math.ceil(bytes / 8)); }
}

// Second-order filters in series, or resonators in parallel.
export class Sections {
  constructor(engine, { rows, direct, parallel }) {
    Object.assign(this, { engine, direct, parallel, count: rows.length });
    this.rows = engine.put(rows.flat());
    this.out = engine.zeros(FRAME);
  }
  run(input) {
    this.engine.c.sections_run(FRAME, this.count, this.rows, input, this.out, this.direct, this.parallel);
    return this.out;
  }
}

export const gaussian = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

export class Bowed {
  constructor(engine, t) {
    this.engine = engine;
    const { c } = engine;
    this.handle = engine.state(c.stream_bytes());
    this.length = t.strings.map((row) => row[0]);
    c.stream_init(this.handle, 2 * RATE, 0, engine.put(t.strings.flat()), t.modes.length,
      engine.put(t.modes.flat()), t.corner, t.cutoff, engine.put(t.fir));
    c.stream_listening(this.handle, 2 * RATE, 0, t.body.length, t.body[0].length,
      engine.put(t.body.flat()), t.noise, t.hill, t.impedance);
    if (t.presence) c.stream_presence(this.handle, 2 * RATE, t.scale, t.presence);
    this.controls = engine.zeros(FRAME * 20);
    this.out = engine.zeros(FRAME * 5);
    this.previous = new Float64Array(20);
    this.present = new Uint8Array(8);
    this.sound = new Float64Array(FRAME);
  }
  // bows: [string, velocity, force, distance from the bridge]
  // fingers: [string, distance from the nut, force]
  step({ bows, fingers, plucks = [] }) {
    for (const [i, fraction, pull] of plucks) {
      const stop = fingers.find(f => f[0] === i);
      const length = this.length[i] - (stop?.[1] || 0);
      const distance = Math.min(.88 * length, Math.max(.12 * length, (1 - fraction) * this.length[i]));
      this.engine.c.stream_pluck(this.handle, i, distance, length, pull);
    }
    const end = new Float64Array(20), present = new Uint8Array(8);
    for (const [i, velocity, force, position] of bows) {
      end.set([velocity, force, position], 5 * i);
      present[2 * i] = 1;
    }
    for (const [i, position, force] of fingers) {
      end.set([force, position], 5 * i + 3);
      present[2 * i + 1] = 1;
    }
    // A contact enters and leaves in place. Only its force fades.
    const start = this.previous.slice();
    for (const [left, right, defined] of [[start, end, this.present], [end, start, present]]) {
      for (let i = 0; i < 4; i++) {
        if (!defined[2 * i]) { left[5 * i] = right[5 * i]; left[5 * i + 2] = right[5 * i + 2]; }
        if (!defined[2 * i + 1]) left[5 * i + 4] = right[5 * i + 4];
      }
    }
    const u = this.engine.view(this.controls, FRAME * 20);
    for (let k = 0; k < FRAME; k++) {
      const phase = (k + 1) / FRAME;
      for (let j = 0; j < 20; j++) u[20 * k + j] = start[j] + phase * (end[j] - start[j]);
    }
    this.engine.c.stream_run(this.handle, FRAME, this.controls, this.out);
    const y = this.engine.view(this.out, FRAME * 5);
    for (let k = 0; k < FRAME; k++) this.sound[k] = y[5 * k];
    this.previous = end;
    this.present = present;
    return this.sound;
  }
}

// Air column in m. Each partly open pad shunts the tube below it.
export function airColumn(t, keys) {
  let length = t.full;
  for (const i of t.order) {
    const opening = t.opening[i] * Math.tan(t.limits[i] - keys[i]);
    const shunt = t.shunt[i] * opening / Math.hypot(1, opening);
    const below = length - t.holes[i];
    length = t.holes[i] + below / (1 + below * shunt);
  }
  return length;
}

export class Oboe {
  constructor(engine, t, noise = gaussian) {
    Object.assign(this, { engine, t, noise });
    this.handle = engine.state(engine.c.wind_bytes());
    this.controls = engine.zeros(FRAME * 5);
    this.out = engine.zeros(FRAME * 2);
    this.input = engine.zeros(FRAME);
    this.bell = new Sections(engine, t.bell);
    this.listening = new Sections(engine, t.listening);
    this.keys = new Float64Array(7);
    this.pressure = 0;
    this.lip = 1;
  }
  // Beyond the Python voice, the lips can open the reed more or less than usual,
  // and the reed can be pushed in to raise the pitch. That distance is in metres.
  step({ pressure, keys, lip = 1, reed = 0 }) {
    const { t, engine } = this;
    const end = Float64Array.from(keys, (q, i) => Math.min(Math.max(q, 0), t.limits[i]));
    const angles = new Float64Array(7);
    const u = engine.view(this.controls, FRAME * 5);
    for (let k = 0; k < FRAME; k++) {
      const phase = (k + 1) / FRAME;
      for (let i = 0; i < 7; i++) angles[i] = this.keys[i] + phase * (end[i] - this.keys[i]);
      u[5 * k] = 343 / 2 / (airColumn(t, angles) - reed);
      u[5 * k + 1] = (this.pressure + phase * (pressure - this.pressure)) / t.scale;
      u[5 * k + 2] = Math.min(Math.max(.006 * this.noise(), -.5), .5);
      u[5 * k + 3] = 0;
      u[5 * k + 4] = angles[6] / t.limits[6];
    }
    const PART = FRAME / 4; // Move the lips in small steps.
    for (let k = 0; k < FRAME; k += PART) {
      const now = this.lip + (k + PART) / FRAME * (lip - this.lip);
      engine.c.wind_run(this.handle, PART, this.controls + 8 * 5 * k, this.out + 8 * 2 * k, t.kind, t.cutoff, t.gain * now, t.offset);
    }
    const y = engine.view(this.out, FRAME * 2), x = engine.view(this.input, FRAME);
    for (let k = 0; k < FRAME; k++) x[k] = y[2 * k];
    this.keys = end;
    this.pressure = pressure;
    this.lip = lip;
    return engine.view(this.listening.run(this.bell.run(this.input)), FRAME);
  }
}

// The lips of the player are a valve that swings with the resonances of the tube.
export class Horn {
  constructor(engine, t) {
    Object.assign(this, { engine, t });
    this.lips = engine.state(engine.c.lip_bytes());
    this.bell = engine.state(engine.c.bell_bytes());
    this.kernel = engine.put(Horn.wall(t.wall));
    this.control = engine.zeros(FRAME * 3);
    this.valve = engine.zeros(FRAME * 4);
    this.out = engine.zeros(FRAME);
    this.listening = new Sections(engine, t.listening);
    this.silence = new Float64Array(FRAME);
    this.previous = new Float64Array(6);
  }
  // Friction of the air along the tube wall.
  static wall(a) {
    const h = new Float64Array(2048);
    h[0] = Math.exp(-a);
    h[1] = .5 * a * h[0];
    for (let n = 0; n < h.length - 2; n++) h[n + 2] = ((n + .5) * h[n + 1] + .25 * a * a * h[n] / (n + 1)) / (n + 2);
    return h;
  }
  // Tube length relative to the open horn. The fourth rotor changes to the short side.
  static stretch(q, at) {
    const sum = 1 + q[at] * (2 ** (2 / 12) - 1) + q[at + 1] * (2 ** (1 / 12) - 1) + q[at + 2] * (2 ** (3 / 12) - 1);
    return sum * 2 ** (-5 * q[at + 3] / 12);
  }
  // Breath in Pa, resonance of the free lips in Hz and four rotor angles.
  step({ pressure, lip, rotors }) {
    const { engine, t } = this, end = new Float64Array(6), start = this.previous;
    end[0] = pressure;
    end[1] = lip || start[1];
    rotors.forEach((q, i) => { end[2 + i] = Math.min(Math.max(q / t.turn, 0), 1); });
    if (!start[1]) start[1] = end[1];
    this.previous = end;
    if (!end[1]) return this.silence;
    const u = engine.view(this.control, FRAME * 3), now = new Float64Array(6), stretch = new Float64Array(FRAME);
    for (let k = 0; k < FRAME; k++) {
      const phase = (k + 1) / FRAME;
      for (let i = 0; i < 6; i++) now[i] = start[i] + phase * (end[i] - start[i]);
      stretch[k] = Horn.stretch(now, 2);
      u[3 * k] = now[0];
      u[3 * k + 1] = now[1];
      u[3 * k + 2] = t.base / stretch[k];
    }
    engine.c.lip_run(this.lips, FRAME, this.control, this.valve, t.cutoff, t.peak, t.width, t.limit);
    const lips = engine.view(this.valve, FRAME * 4);
    for (let k = 0; k < FRAME; k++) {
      u[3 * k] = .5 * (lips[4 * k + 1] + t.impedance * lips[4 * k + 3]);
      u[3 * k + 1] = t.steepening * t.length * t.share * stretch[k];
      u[3 * k + 2] = RATE * t.length * stretch[k] / t.speed;
    }
    engine.c.bell_run(this.bell, FRAME, this.control, this.out, this.kernel, t.cutoff);
    return engine.view(this.listening.run(this.out), FRAME);
  }
}

// Partials of a stiff wire struck at the given hammer speed.
export function pianoModes(t, key, midi, speed, impulse, cutoff) {
  const rows = [];
  const f = 440 * 2 ** ((midi - 69) / 12);
  const b = Math.PI ** 3 * 2e11 * .00045 ** 4 / (4 * 690 * t.length[key] ** 2);
  const hardness = 750 + 460 * speed;
  for (const detune of { 1: [0], 2: [-1, 1], 3: [-1.4, 0, 1.1] }[t.unisons[key]]) {
    for (let n = 1; n < 64; n++) {
      const hz = f * n * Math.sqrt((1 + b * n * n) / (1 + b)) * 2 ** (detune / 1200);
      if (hz > cutoff) break;
      const loss = .68 + .001 * hz + .015 * n * n;
      const gain = impulse * Math.sin(n * Math.PI * t.strike[key]) / (n ** 1.12 * (1 + (hz / hardness) ** 2));
      const angle = 2 * Math.PI * hz / RATE, decay = Math.exp(-loss / RATE);
      rows.push(decay * Math.cos(angle), decay * Math.sin(angle), 0, gain);
    }
  }
  return rows;
}

export class Piano {
  constructor(engine, t) {
    Object.assign(this, { engine, t });
    this.board = new Sections(engine, t.board);
    this.listening = new Sections(engine, t.listening);
    this.mix = engine.zeros(FRAME);
    this.part = engine.zeros(FRAME);
    this.banks = new Map();
    this.previous = new Map();
    this.spent = new Set();
    this.pedal = 0;
    this.pool = [];
  }
  strike(key, speed) {
    const { t } = this;
    return pianoModes(t, key, t.first + key, speed, t.hammer * speed, 18000);
  }
  ring(bank, from, to, damping, y) {
    if (to <= from) return;
    const { engine } = this, n = to - from;
    const part = engine.view(this.part, FRAME);
    part.fill(0);
    engine.c.modes_run(n, bank.count, bank.rows, this.part);
    let gain = 1;
    for (let k = 0; k < n; k++) {
      y[from + k] += part[k] * gain;
      gain *= Math.exp(-damping[from + k] / RATE);
    }
    if (gain < 1) {
      const rows = engine.view(bank.rows, 4 * bank.count);
      for (let i = 0; i < bank.count; i++) { rows[4 * i + 2] *= gain; rows[4 * i + 3] *= gain; }
    }
  }
  silent(bank) {
    const rows = this.engine.view(bank.rows, 4 * bank.count);
    for (let i = 0; i < bank.count; i++) {
      if (Math.abs(rows[4 * i + 2]) > 1e-10 || Math.abs(rows[4 * i + 3]) > 1e-10) return false;
    }
    return true;
  }
  // keys: [index, hammer rise in m, upward speed in m/s]
  step({ keys, sustain }) {
    const { engine, t } = this;
    const end = new Map(keys.map(([key, rise, speed]) => [key, { rise, speed }]));
    const hit = .94 * t.stroke;
    const y = engine.view(this.mix, FRAME);
    y.fill(0);
    const damping = new Float64Array(FRAME);
    for (const key of new Set([...this.previous.keys(), ...end.keys(), ...this.banks.keys()])) {
      const start = this.previous.get(key), stop = end.get(key);
      const a = start?.rise ?? 0, b = stop?.rise ?? 0;
      let rows = null, j = FRAME;
      if (b <= .3 * t.stroke) this.spent.delete(key);
      else if (!this.spent.has(key) && a < hit && hit <= b) {
        this.spent.add(key);
        const fraction = (hit - a) / (b - a);
        const speed = start ? start.speed + fraction * (stop.speed - start.speed) : stop.speed;
        if (speed > 0) {
          rows = this.strike(key, speed);
          j = Math.max(0, Math.ceil(fraction * FRAME - 1e-9) - 1);
        }
      }
      let bank = this.banks.get(key);
      if (!bank && !rows) continue;
      for (let k = 0; k < FRAME; k++) {
        const phase = (k + 1) / FRAME;
        const lift = Math.max((a + phase * (b - a)) / (.2 * t.stroke), (this.pedal + phase * (sustain - this.pedal)) / .09);
        damping[k] = 16 * Math.min(Math.max(1 - lift, 0), 1);
      }
      if (bank) this.ring(bank, 0, j, damping, y);
      if (rows) {
        if (!bank) {
          bank = { count: rows.length / 4, rows: engine.c.malloc(8 * rows.length) };
          engine.view(bank.rows, rows.length).set(rows);
          this.banks.set(key, bank);
        } else {
          const live = engine.view(bank.rows, rows.length);
          for (let i = 0; i < rows.length; i += 4) { live[i + 2] += rows[i + 2]; live[i + 3] += rows[i + 3]; }
        }
        this.ring(bank, j, FRAME, damping, y);
      }
      if (this.silent(bank)) {
        engine.c.free(bank.rows);
        this.banks.delete(key);
      }
    }
    this.previous = end;
    this.pedal = sustain;
    return engine.view(this.listening.run(this.board.run(this.mix)), FRAME);
  }
}
