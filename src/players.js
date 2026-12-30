// Players that push on the simulated instruments. They only apply forces.
// Whatever the instrument then does is what the sound engine receives.

export const DT = .002; // Seconds per control frame.
const JOINT = 3, GEOM = 5, SITE = 6;

const clamp = (x, low, high) => Math.min(Math.max(x, low), high);
const smooth = (x) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };

class Player {
  constructor(mj, xml, notes) {
    this.mj = mj;
    this.model = mj.MjModel.from_xml_string(xml);
    this.data = new mj.MjData(this.model);
    this.ticks = Math.round(DT / this.model.opt.timestep);
    this.notes = notes;
    this.held = new Map(); // Joints the visitor presses, with a force factor.
    this.time = 0;
    mj.mj_forward(this.model, this.data);
  }
  id(type, name) {
    const id = this.mj.mj_name2id(this.model, type, name);
    if (id < 0) throw new Error(`No element named ${name}`);
    return id;
  }
  joint(name) { return this.model.jnt_dofadr[this.id(JOINT, name)]; }
  site(name) { return Array.from(this.data.site_xpos.slice(3 * this.id(SITE, name), 3 * this.id(SITE, name) + 3)); }
  reset() {
    this.mj.mj_resetData(this.model, this.data);
    this.mj.mj_forward(this.model, this.data);
    this.time = 0;
  }
}

export class PianoPlayer extends Player {
  constructor(mj, xml, notes) {
    super(mj, xml, notes);
    this.first = 21;
    this.keys = Array.from({ length: 88 }, (_, i) => {
      const n = this.first + i, touch = this.id(SITE, `key${n}_touch`);
      return {
        dof: this.joint(`key${n}`), crown: this.id(SITE, `hammer${n}_crown`),
        lever: -this.model.site_pos[3 * touch + 1],
      };
    });
    this.sustain = this.joint('pedal_sustain');
    this.rest = this.keys.map(({ crown }) => this.data.site_xpos[3 * crown + 2]);
    this.latency = this.rehearse();
    this.plan();
  }
  static force(loud) { return 2 + 7 * loud; } // N on the key.
  // Time from first pressing a key until its hammer strikes, for some forces.
  rehearse() {
    const table = [];
    for (let force = 2; force <= 9; force++) {
      const { dof, lever, crown } = this.keys[45];
      this.mj.mj_resetData(this.model, this.data);
      this.data.qfrc_applied[dof] = force * lever;
      let k = 0;
      while (k < 800 && this.data.site_xpos[3 * crown + 2] - this.rest[45] < .94 * .048) { this.mj.mj_step(this.model, this.data); k++; }
      table.push(k * this.model.opt.timestep);
    }
    this.reset();
    return (force) => {
      const x = clamp(force - 2, 0, table.length - 1.001), i = Math.floor(x);
      return table[i] + (x - i) * (table[i + 1] - table[i]);
    };
  }
  plan() {
    this.presses = this.notes.map(([start, end, note, loud]) => {
      const force = PianoPlayer.force(loud);
      return { key: note - this.first, from: start - this.latency(force), to: end, force };
    }).sort((a, b) => a.from - b.from);
    // Lift early enough to strike the same key again.
    const last = new Map();
    for (const press of this.presses) {
      const before = last.get(press.key);
      if (before) before.to = Math.min(before.to, press.from - .07);
      last.set(press.key, press);
    }
  }
  step(playing) {
    const { data, model, mj } = this;
    const applied = data.qfrc_applied;
    applied.fill(0);
    if (playing) {
      for (const { key, from, to, force } of this.presses) {
        if (from > this.time) break;
        if (this.time < to) applied[this.keys[key].dof] = force * this.keys[key].lever;
      }
    }
    for (const [key, force] of this.held) applied[this.keys[key].dof] = force * this.keys[key].lever;
    for (let k = 1; k < this.ticks; k++) mj.mj_step(model, data);
    const before = this.keys.map(({ crown }) => data.site_xpos[3 * crown + 2]);
    mj.mj_step(model, data);
    const keys = [];
    this.keys.forEach(({ crown }, i) => {
      const z = data.site_xpos[3 * crown + 2], rise = z - this.rest[i];
      if (Math.abs(rise) > 2e-4) keys.push([i, rise, (z - before[i]) / model.opt.timestep]);
    });
    if (playing) this.time += DT;
    return { keys, sustain: Math.max(0, data.qpos[this.sustain]) };
  }
}

// Front keys closed from the top, then the register key. Real plain fingerings.
const FINGERING = new Map([73, 71, 69, 67, 66, 64, 62].flatMap((note, closed) => [[note, [closed, 0]], [note + 12, [closed, 1]]]));
FINGERING.set(74, [6, 1]);

export class OboePlayer extends Player {
  constructor(mj, xml, notes) {
    super(mj, xml, notes);
    const { model } = this;
    this.keys = Array.from({ length: 7 }, (_, i) => {
      const id = this.id(JOINT, `key${i}`), dof = model.jnt_dofadr[id];
      const travel = model.jnt_range[2 * id + 1], spring = model.qpos_spring[model.jnt_qposadr[id]];
      return { dof, close: 2.5 * model.jnt_stiffness[id] * (travel - spring) };
    });
    this.breath = 0;
  }
  step(playing) {
    const { data, model, mj, time } = this;
    // Off the score, blow whenever a visitor holds a key.
    let target = !playing && this.held.size ? 9000 * .56 : 0, fingers = [0, 0];
    if (playing) {
      // Fingers move a few milliseconds ahead of the beat.
      const lead = time + .012;
      const next = this.notes.find(([start, end]) => lead < end) ?? this.notes.at(-1);
      if (lead > next[0] - .15) fingers = FINGERING.get(next[2]);
      const note = this.notes.find(([start, end]) => time >= start - .03 && time < end - .03);
      if (note) {
        const [start, end, , loud] = note, age = time - start;
        const vibrato = end - start > .7 ? .03 * smooth((age - .25) / .4) * Math.sin(2 * Math.PI * 5.2 * age) : 0;
        const next = this.notes.find((other) => other[0] >= end - .001);
        const slurred = next && next[0] - end < .05;
        const fade = slurred ? 1 : smooth((end - .03 - time) / .18);
        // Start high notes softly after a rest, or they squeak.
        const fresh = !this.notes.some((other) => Math.abs(other[1] - start) < .05);
        const attack = fresh ? .88 + .12 * smooth(age / .15) : 1;
        target = 9000 * (.53 + .07 * loud) * (1 + vibrato) * fade * attack;
      }
    }
    this.breath += (target - this.breath) * (1 - Math.exp(-DT / .012));
    this.keys.forEach(({ dof, close }, i) => {
      const down = i < 6 ? i < fingers[0] : fingers[1];
      data.qfrc_applied[dof] = down || this.held.has(i) ? close : 0;
    });
    for (let k = 0; k < this.ticks; k++) mj.mj_step(model, data);
    if (playing) this.time += DT;
    return { pressure: this.breath < 1 ? 0 : this.breath, keys: this.keys.map(({ dof }) => data.qpos[dof]) };
  }
}

const OPEN = [36, 43, 50, 57]; // Cello strings.
const BOW_SIDE = [1.91, .83, .507, .504]; // Wave impedance in kg/s, sets a good bow force.
// The open G lies next to the lowest resonance of the body and wobbles, a wolf
// tone. Cellists tame it with a slow and heavy bow.
export const WOLF = { note: 43, weight: 3.2, speed: .6 };

export class CelloPlayer extends Player {
  constructor(mj, xml, notes) {
    super(mj, xml, notes);
    const { model } = this;
    for (const name of ['cross', 'press', 'draw']) this[name] = this.joint(name);
    this.finger = ['along', 'across', 'down'].map((axis) => this.joint(`finger_${axis}`));
    this.hair = this.id(GEOM, 'ribbon');
    this.tip = this.id(GEOM, 'fingertip');
    this.strings = OPEN.map((open, i) => {
      const nut = this.site(`string${i}_nut`), bridge = this.site(`string${i}_bridge`);
      const geom = this.id(GEOM, `string${i}`);
      const point = (u) => nut.map((a, k) => a + u * (bridge[k] - a));
      return { open, geom, nut, bridge, point, radius: model.geom_size[3 * geom], length: Math.hypot(...bridge.map((b, k) => b - nut[k])) };
    });
    this.crown = .062;
    this.buffer = new mj.DoubleBuffer(6);
    this.lean = 1; // Visitors can lean on the bow or take weight off.
    this.strokes = this.plan();
    this.ready();
  }
  ready() {
    this.data.qpos[this.press] = -.006;
    this.data.qpos[this.draw] = .2;
    this.data.qpos[this.finger[0]] = .15;
    this.mj.mj_forward(this.model, this.data);
    this.weight = 0;
    this.stroke = -1;
    this.string = this.strokes[0]?.string ?? 2;
  }
  reset() { super.reset(); this.ready(); }
  // Choose strings and stops for the whole part.
  plan() {
    return this.notes.map(([start, end, note, loud]) => {
      let string = OPEN.findLastIndex((open) => open <= note);
      const { length } = this.strings[string];
      const stop = length * (1 - 2 ** (-(note - OPEN[string]) / 12));
      return { start, end, note, loud, string, stop, speed: 0 };
    });
  }
  // Bow toward the longer side of the hair, slowly enough not to run out of it.
  aim(stroke) {
    const place = this.data.qpos[this.draw], side = place > 0 ? -1 : 1;
    const room = .25 + Math.abs(place);
    const wish = (.17 + .14 * stroke.loud) * (stroke.note === WOLF.note ? WOLF.speed : 1);
    stroke.speed = side * Math.min(wish, room / (stroke.end - stroke.start));
  }
  step(playing) {
    const { data, model, mj, time } = this;
    const { qpos, qvel, qfrc_applied: applied } = data;
    const index = playing ? this.strokes.findIndex(({ end }) => time < end) : -1;
    const now = this.strokes[index], next = this.strokes[index + 1];
    let velocity = 0, weight = -.4, string = this.string, stop = 0, vibrato = 0;
    if (index !== this.stroke) {
      this.stroke = index;
      if (now) this.aim(now);
    }
    if (now && time > now.start - .25) {
      const age = time - now.start, left = now.end - time;
      string = now.string;
      stop = now.stop;
      const crossing = next && next.string !== now.string && next.start - now.end < .05;
      const jump = crossing && Math.abs(next.string - now.string) > 1;
      const swell = smooth((age + .02) / .09) * smooth((left + .01) / (crossing ? .07 : .06));
      velocity = now.speed * swell;
      const good = this.lean * 4.4 * BOW_SIDE[string] * Math.abs(now.speed) * (.9 + .3 * now.loud)
        * (now.note === WOLF.note ? WOLF.weight : 1);
      weight = age < -.05 ? -.2 : good * (.35 + .65 * swell);
      if (jump && left < .06) weight = -1;
      else if (crossing && left < .03) string = next.string;
      vibrato = stop && now.end - now.start > .6 ? .0028 * smooth((age - .12) / .25) * Math.sin(2 * Math.PI * 5.4 * age) : 0;
    }
    // Roll over to a neighboring string. Lift off before any wider change.
    const s = this.strings[string];
    const angleOf = (i) => -Math.asin(clamp(this.strings[i].point(.9)[1] / this.crown, -1, 1));
    const lifting = Math.abs(string - this.string) > 1 && qpos[this.press] > -.004;
    if (!lifting) this.string = string;
    const angle = angleOf(this.string);
    const stopped = stop > 0;
    const place = s.point(clamp((stop + vibrato) / s.length, .02, .75));
    const reach = [place[0], place[1], .05 - (place[2] + s.radius + .0065)];
    const settled = Math.abs(qpos[this.finger[0]] - place[0]) < .006 && Math.abs(qpos[this.finger[1]] - place[1]) < .003;
    const bows = new Map(), fingers = new Map();
    for (let k = 0; k < this.ticks; k++) {
      // Arm: turn to the string, lean on it and draw the bow.
      applied[this.cross] = clamp(150 * (angle - qpos[this.cross]) - 3 * qvel[this.cross], -9, 9);
      const turn = Math.abs(angle - qpos[this.cross]);
      const raised = lifting || weight < 0 || turn > .2;
      const wanted = turn > .04 ? .35 * weight : weight;
      this.weight = raised ? .2 : this.weight + (wanted - this.weight) * .02;
      // Land at 10 cm/s, then lean on the string.
      const landing = qpos[this.press] < -.0015;
      applied[this.press] = raised ? clamp(2500 * (-.006 - qpos[this.press]) - 40 * qvel[this.press], -25, 8)
        : landing ? clamp(80 * (.1 - qvel[this.press]), -8, 8) : this.weight;
      applied[this.draw] = clamp(60 * (velocity - qvel[this.draw]), -12, 12) + 2 * velocity;
      // Finger: travel above the string, then press.
      const [x, y, z] = this.finger;
      applied[x] = clamp(250 * (reach[0] - qpos[x]) - 4 * qvel[x], -8, 8);
      applied[y] = clamp(250 * (reach[1] - qpos[y]) - 4 * qvel[y], -8, 8);
      applied[z] = stopped && settled ? 4 : clamp(300 * (reach[2] - .006 - qpos[z]) - 5 * qvel[z], -8, 8);
      mj.mj_step(model, data);
      if (data.ncon) this.listen(bows, fingers);
    }
    if (playing) this.time += DT;
    const mean = (map) => [...map].map(([i, total]) => [i, total / this.ticks]).filter(([, force]) => force > .005);
    return {
      bows: mean(bows).map(([i, force]) => [i, qvel[this.draw], force, .1 * this.strings[i].length]),
      fingers: mean(fingers).map(([i, force]) => [i, clamp(qpos[this.finger[0]] / this.strings[i].bridge[0], .001, .85) * this.strings[i].length, force]),
    };
  }
  // Add up the normal force of the hair and the fingertip on each string.
  listen(bows, fingers) {
    const contacts = this.data.contact;
    for (let k = 0; k < this.data.ncon; k++) {
      const contact = contacts.get(k), { geom1, geom2 } = contact;
      contact.delete();
      const string = this.strings.findIndex(({ geom }) => geom === geom1 || geom === geom2);
      if (string < 0) continue;
      const map = geom1 === this.hair || geom2 === this.hair ? bows : fingers;
      this.mj.mj_contactForce(this.model, this.data, k, this.buffer);
      map.set(string, (map.get(string) ?? 0) + this.buffer.GetView()[0]);
    }
    contacts.delete();
  }
}
