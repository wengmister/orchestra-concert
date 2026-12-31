// Studio voices use the same solver, filters, bow and string modes as the quartet.
import { RATE, FRAME, Engine, Sections, gaussian, Bowed, airColumn, pianoModes } from '../src/sound.js';

const unit = x => Math.max(0, Math.min(1, x));
const mix = (a, b, u) => a + (b - a) * u;

class Wind {
  constructor(e, t) {
    Object.assign(this, { e, t });
    this.handle = e.state(e.c.wind_bytes());
    this.controls = e.zeros(FRAME * 5);
    this.out = e.zeros(FRAME * 2);
    this.input = e.zeros(FRAME);
    this.bell = t.bell && new Sections(e, t.bell);
    this.edge = t.edge && new Sections(e, t.edge);
    this.filter = new Sections(e, t.listening);
    this.keys = new Float64Array(7);
    this.pressure = 0;
    this.jet = 0;
  }
  step({ pressure, keys, jet }) {
    const { t, e } = this;
    const u = e.view(this.controls, FRAME * 5), x = e.view(this.input, FRAME);
    const angles = new Float64Array(7);
    const end = keys.map((q, i) => unit(q / t.limits[i]) * t.limits[i]);
    for (let k = 0; k < FRAME; k++) {
      const phase = (k + 1) / FRAME;
      for (let i = 0; i < 7; i++) angles[i] = mix(this.keys[i], end[i], phase);
      const length = airColumn(t, angles);
      const hz = 343 / (t.kind === 1 ? 4 : 2) / length;
      const noise = gaussian(), strength = mix(this.pressure, pressure, phase) / t.scale;
      u[5*k] = hz;
      u[5*k+1] = strength;
      u[5*k+2] = (t.kind ? .006 : .054) * noise;
      u[5*k+3] = t.kind ? 0 : mix(this.jet || .25 / hz, jet || .25 / hz, phase);
      u[5*k+4] = t.kind ? mix(this.keys[6], end[6], phase) / t.limits[6] : 0;
      x[k] = noise * strength;
    }
    e.c.wind_run(this.handle, FRAME, this.controls, this.out, t.kind, t.cutoff, t.gain, t.offset);
    const y = e.view(this.out, FRAME * 2);
    const edge = this.edge && e.view(this.edge.run(this.input), FRAME);
    for (let k = 0; k < FRAME; k++) x[k] = y[2*k] + (edge ? .034 * edge[k] : 0);
    Object.assign(this, { keys: end, pressure, jet });
    return e.view(this.filter.run(this.bell ? this.bell.run(this.input) : this.input), FRAME);
  }
}

class Brass {
  constructor(e, t) {
    Object.assign(this, { e, t });
    this.lips = e.state(e.c.lip_bytes());
    this.bell = e.state(e.c.bell_bytes());
    this.kernel = e.put(t.kernel);
    this.control = e.zeros(FRAME * 3);
    this.valve = e.zeros(FRAME * 4);
    this.out = e.zeros(FRAME);
    this.filter = new Sections(e, t.listening);
    this.previous = { pressure: 0, lip: t.lip, slide: 0, valves: t.intervals.map(() => 0) };
  }
  step({ pressure, lip, valves, slide }) {
    const { e, t, previous: start } = this;
    const end = valves.map(q => unit(q / t.turn));
    const u = e.view(this.control, FRAME * 3), stretch = new Float64Array(FRAME);
    for (let k = 0; k < FRAME; k++) {
      const phase = (k + 1) / FRAME;
      let pull = 2 * mix(start.slide, slide, phase) / t.length;
      if (t.name === 'trumpet') pull *= mix(start.valves[2], end[2], phase);
      let ratio = 1 + pull;
      for (let i = 0; i < end.length; i++) {
        const q = mix(start.valves[i], end[i], phase), n = t.intervals[i];
        if (n < 0) ratio *= 2 ** (n * q / 12);
        else ratio += q * (2 ** (n / 12) - 1);
      }
      stretch[k] = ratio;
      u[3*k] = mix(start.pressure, pressure, phase);
      u[3*k+1] = mix(start.lip, lip, phase);
      u[3*k+2] = t.base / ratio;
    }
    this.previous = { pressure, lip, slide, valves: end };
    e.c.lip_run(this.lips, FRAME, this.control, this.valve, t.cutoff, t.peak, t.width, t.limit);
    const lips = e.view(this.valve, FRAME * 4);
    for (let k = 0; k < FRAME; k++) {
      const path = t.share + (t.family === 'rotary' ? t.share : 1) * (stretch[k] - 1);
      u[3*k] = .5 * (lips[4*k+1] + t.impedance * lips[4*k+3]);
      u[3*k+1] = t.steepening * t.length * path;
      u[3*k+2] = RATE * t.length * stretch[k] / t.airSpeed;
    }
    e.c.bell_run(this.bell, FRAME, this.control, this.out, this.kernel, t.cutoff);
    return e.view(this.filter.run(this.out), FRAME);
  }
}

// Piano hardness depends on measured hammer speed. Other modal instruments
// have fixed spectra, exported from Python per string, key or strike site.
class Modes {
  constructor(e, t) {
    Object.assign(this, { e, t });
    this.banks = new Map();
    this.part = e.zeros(FRAME);
    this.mix = e.zeros(FRAME);
    this.board = t.board && new Sections(e, t.board);
    this.filter = t.listening && new Sections(e, t.listening);
    this.power = this.attack = this.lastNoise = 0;
  }
  step({ hits, damping, wire }) {
    const { e, t, banks } = this;
    for (const [key, strength] of hits) {
      const rows = t.name === 'piano'
        ? pianoModes(t, key, t.notes[key], strength, t.hammer, .46 * RATE)
        : t.modes[key].flat();
      if (!banks.has(key)) banks.set(key, { ptr: e.zeros(rows.length), count: rows.length / 4 });
      const state = e.view(banks.get(key).ptr, rows.length);
      for (let i = 0; i < rows.length; i += 4) {
        state[i] = rows[i];
        state[i+1] = rows[i+1];
        state[i+2] += rows[i+2] * strength;
        state[i+3] += rows[i+3] * strength;
      }
      if (t.name === 'timpani' || t.name === 'bass_drum') this.attack += .15 * strength;
    }
    const out = e.view(this.mix, FRAME), part = e.view(this.part, FRAME);
    out.fill(0);
    for (const [key, { ptr, count }] of banks) {
      part.fill(0);
      e.c.modes_run(FRAME, count, ptr, this.part);
      const fade = Math.exp(-damping(key) / RATE);
      let gain = 1;
      for (let k = 0; k < FRAME; k++) {
        out[k] += part[k] * gain;
        gain *= fade;
      }
      const rows = e.view(ptr, 4 * count);
      let peak = 0;
      for (let i = 0; i < count; i++) {
        peak = Math.max(peak, Math.abs(rows[4*i+2] *= gain), Math.abs(rows[4*i+3] *= gain));
      }
      if (peak < 1e-10) {
        e.c.free(ptr);
        banks.delete(key);
      }
    }
    if (t.name === 'snare_drum') this.power += (wire * wire - this.power) * .86;
    if (this.attack > 1e-9 || this.power > 1e-10) {
      for (let k = 0; k < FRAME; k++) {
        const noise = gaussian();
        out[k] += this.attack * noise + .045 * Math.sqrt(this.power) * (noise - this.lastNoise);
        this.lastNoise = noise;
        this.attack *= Math.exp(-120 / RATE);
      }
    }
    const input = this.board ? this.board.run(this.mix) : this.mix;
    return e.view(this.filter ? this.filter.run(input) : input, FRAME);
  }
}

export function voice(module, t) {
  const Voice = { bowed: Bowed, woodwind: Wind, slide: Brass, rotary: Brass, piston: Brass }[t.family] || Modes;
  return new Voice(new Engine(module), t);
}
