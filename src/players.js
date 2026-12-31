// Players that push on the simulated instruments. They only apply forces.
// Whatever the instrument then does is what the sound engine receives.
// src/expression.js says what to play and how.

export const DT = .002; // Seconds per control frame.
const JOINT = 3, GEOM = 5, SITE = 6;

const clamp = (x, low, high) => Math.min(Math.max(x, low), high);
const smooth = (x) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };

// Loudness at some moment of a note, on its way to the next one.
function level({ start, end, loud, next, swell }, time) {
  const u = clamp((time - start) / (end - start), 0, 1);
  return loud + swell * Math.sin(Math.PI * u) + (next - loud) * smooth((u - .3) / .7);
}
// A slightly uneven vibrato that sets in after the note has begun.
const waver = ({ start, vibrato }, time, rate) =>
  vibrato * smooth((time - start - .15) / .35) * Math.sin(2 * Math.PI * (rate * time + .12 * Math.sin(1.7 * time)));

// Does a note start from silence, and does silence follow it?
const connect = (notes) => notes.map((note, i, all) => ({
  ...note, fresh: !(note.start - all[i - 1]?.end < .05), last: !(all[i + 1]?.start - note.end < .05),
}));

class Player {
  constructor(mj, xml, performance) {
    this.mj = mj;
    this.model = mj.MjModel.from_xml_string(xml);
    this.data = new mj.MjData(this.model);
    this.ticks = Math.round(DT / this.model.opt.timestep);
    this.held = new Map(); // Joints the visitor presses, with a force factor.
    this.time = 0;
    mj.mj_forward(this.model, this.data);
    this.learn(performance);
  }
  learn({ parts }) { this.notes = parts[this.constructor.part].toSorted((a, b) => a.start - b.start); }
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

const AGAIN = .13; // Seconds a key needs to be ready for the next stroke.

export class PianoPlayer extends Player {
  static part = 'piano';
  constructor(mj, xml, performance) {
    super(mj, xml, performance);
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
    this.touches = this.rehearse();
    this.plan();
  }
  learn(performance) {
    super.learn(performance);
    this.pedal = performance.pedal;
    if (this.touches) this.plan();
  }
  // Try some forces on a key. Note the hammer's speed and how long it takes to strike.
  rehearse() {
    const { mj, model, data } = this, { dof, lever, crown } = this.keys[45], step = model.opt.timestep;
    const touches = [1, 1.3, 1.6, 2, 2.5, 3, 4, 5, 6.5, 8.5, 11, 14].map((force) => {
      mj.mj_resetData(model, data);
      data.qfrc_applied[dof] = force * lever;
      let height = this.rest[45], speed = 0, k = 0;
      while (k < 800 && height - this.rest[45] < .94 * .048) {
        mj.mj_step(model, data);
        k++;
        speed = (data.site_xpos[3 * crown + 2] - height) / step;
        height = data.site_xpos[3 * crown + 2];
      }
      return { force, speed, latency: k * step };
    });
    this.reset();
    return touches;
  }
  // Equal steps of loudness are equal ratios of hammer speed.
  touch(loud) {
    const speed = .7 * 7 ** loud, { touches } = this;
    const i = clamp(touches.findIndex((t) => t.speed > speed), 1, touches.length - 1);
    const u = clamp((speed - touches[i - 1].speed) / (touches[i].speed - touches[i - 1].speed), 0, 1);
    const mix = (name) => touches[i - 1][name] + u * (touches[i][name] - touches[i - 1][name]);
    return { force: mix('force'), latency: mix('latency') };
  }
  plan() {
    this.presses = this.notes.map(({ start, end, note, loud }) => {
      const { force, latency } = this.touch(loud);
      return { key: note - this.first, from: start - latency, to: end, force };
    }).sort((a, b) => a.from - b.from);
    // Lift early enough for the hammer to fall back and strike the same key again.
    const last = new Map();
    for (const press of this.presses) {
      const before = last.get(press.key);
      if (before) before.to = Math.min(before.to, press.from - AGAIN);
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
      if (this.pedal.some(([down, up]) => this.time >= down && this.time < up)) applied[this.sustain] = 2.5;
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
const REED = .003; // Metres pushed in, to match the pitch of the others.

export class OboePlayer extends Player {
  static part = 'oboe';
  constructor(mj, xml, performance) {
    super(mj, xml, performance);
    const { model } = this;
    this.keys = Array.from({ length: 7 }, (_, i) => {
      const id = this.id(JOINT, `key${i}`), dof = model.jnt_dofadr[id];
      const travel = model.jnt_range[2 * id + 1], spring = model.qpos_spring[model.jnt_qposadr[id]];
      return { dof, close: 2.5 * model.jnt_stiffness[id] * (travel - spring) };
    });
    this.breath = 0;
    this.lip = 1;
  }
  learn(performance) {
    super.learn(performance);
    this.notes = connect(this.notes).map((note, i, all) => {
      const upper = FINGERING.get(note.note)[1] === 1;
      // Coming down from the upper register the air column would stay an octave
      // high, so the tongue has to stop the reed.
      return { ...note, upper, stopped: note.fresh || (!upper && FINGERING.get(all[i - 1].note)[1] === 1) };
    });
  }
  step(playing) {
    const { data, model, mj, time } = this;
    // Off the score, blow whenever a visitor holds a key.
    let breath = !playing && this.held.size ? .56 : 0, lip = 1, tongue = false, fingers = [0, 0];
    const index = playing ? this.notes.findIndex(({ end }) => time < end) : -1;
    if (index >= 0 && time > this.notes[index].start - .1) {
      const note = this.notes[index], next = this.notes[index + 1], age = time - note.start, left = note.end - time;
      // Fingers move a few milliseconds ahead of the beat.
      fingers = FINGERING.get((!note.last && left < (next.stopped ? .034 : .012) ? next : note).note);
      // The breath hardly changes the loudness of a reed. How far the lips let it open does.
      // The upper register cracks when the reed is nearly closed or blown hard.
      lip = Math.max(.36 * 7 ** level(note, time), note.upper ? .95 : 0);
      // D5, with every front key closed, is the most fragile note.
      const fragile = note.note === 74;
      if (fragile) lip = clamp(lip, 1.1, 1.4);
      // Little breath keeps fast notes in the right octave. A nearly closed reed
      // needs more to keep sounding.
      breath = fragile ? .46 : note.upper ? .5 : .5 + .16 * smooth((.85 - lip) / .35);
      const wave = waver(note, time, 5.3);
      breath *= 1 + .03 * wave;
      // Keep the reed open through the quiet end of a vibrato cycle.
      lip *= 1 + .12 * wave;
      // A clean start: breath builds up behind the tongue, which then lets go of
      // a fairly open reed at once. A slow start lets chance pick the octave.
      tongue = age < 0 || (!note.last && next.stopped && left < .04);
      if (note.stopped) lip += Math.max(0, 1.2 - lip) * (1 - smooth((age - .02) / .08));
      // Other notes are parted by a light touch, or slurred.
      else if (!note.slur) lip *= 1 - .45 * Math.exp(-(((age - .01) / .012) ** 2));
      if (note.last) {
        lip *= .55 + .45 * smooth(left / .2);
        breath *= smooth(left / .09);
      }
    }
    this.breath += (9000 * breath - this.breath) * (1 - Math.exp(-DT / .012));
    if (tongue) this.lip *= .3;
    else this.lip += (lip - this.lip) * (this.lip < .1 ? 1 : 1 - Math.exp(-DT / .006));
    this.keys.forEach(({ dof, close }, i) => {
      const down = i < 6 ? i < fingers[0] : fingers[1];
      data.qfrc_applied[dof] = down || this.held.has(i) ? close : 0;
    });
    for (let k = 0; k < this.ticks; k++) mj.mj_step(model, data);
    if (playing) this.time += DT;
    return { pressure: this.breath < 1 ? 0 : this.breath, lip: this.lip, reed: REED, keys: this.keys.map(({ dof }) => data.qpos[dof]) };
  }
}

// For each note: levers, resonance of the free lips over the pitch, and seconds
// from the first breath to a full tone. The fourth lever is the short side.
const EMBOUCHURE = new Map([
  [50, [0, 0, 1, 1], .85, .136], [52, [0, 1, 0, 1], .87, .114], [54, [0, 1, 1, 1], .87, .12], [55, [0, 0, 1, 1], .87, .106],
  [57, [0, 1, 0, 1], .9, .094], [59, [1, 1, 0, 1], .88, .092], [61, [0, 1, 1, 1], .87, .098], [62, [0, 0, 1, 1], .88, .085],
  [64, [0, 1, 0, 1], .88, .072], [66, [0, 1, 1, 1], .9, .09], [67, [0, 0, 1, 1], .91, .068], [69, [0, 1, 0, 1], .91, .062],
  [71, [0, 1, 0, 1], .92, .066], [72, [0, 0, 0, 0], .92, .05], [73, [1, 1, 0, 0], .93, .036], [74, [0, 0, 1, 0], .93, .03],
].map(([note, levers, lips, latency]) => [note, { levers, hz: lips * 440 * 2 ** ((note - 69) / 12), latency }]));

export class HornPlayer extends Player {
  static part = 'horn';
  constructor(mj, xml, performance) {
    super(mj, xml, performance);
    const { model } = this;
    this.levers = Array.from({ length: 4 }, (_, i) => this.joint(`lever${i}`));
    this.rotors = Array.from({ length: 4 }, (_, i) => model.jnt_qposadr[this.id(JOINT, `rotor${i}`)]);
    this.breath = 0;
    this.lip = 0;
  }
  learn(performance) {
    super.learn(performance);
    this.notes = connect(this.notes).map((note) => ({ ...note, ...EMBOUCHURE.get(note.note) }));
  }
  step(playing) {
    const { data, model, mj, time } = this;
    let breath = 0, sudden = false, note = null, valves = null;
    if (playing) {
      // Fingers and lips get ready a little before the note.
      const at = (ahead) => this.notes.find(({ end }) => time + ahead < end);
      valves = at(.03);
      note = at(.012);
      const now = at(0);
      if (now && time > now.start - (now.fresh ? now.latency : 0)) {
        const age = time - now.start, left = now.end - time;
        breath = 2300 * 2.7 ** level(now, time);
        // The lips need a moment to start swinging. Tongue early, with a burst of air.
        sudden = now.fresh && age < .015;
        if (sudden) breath = Math.max(breath, 6000);
        else if (!now.fresh && !now.slur) breath *= 1 - .4 * Math.exp(-((age / .014) ** 2));
        if (now.last) breath *= smooth(left / .12);
      }
    } else if (this.held.size) breath = 3000;
    if (note) this.lip += (note.hz - this.lip) * (note.fresh && time < note.start - .02 ? 1 : 1 - Math.exp(-DT / .005));
    this.breath += (breath - this.breath) * (1 - Math.exp(-DT / (sudden ? .001 : .01)));
    this.levers.forEach((dof, i) => { data.qfrc_applied[dof] = valves?.levers[i] || this.held.has(dof) ? .18 : 0; });
    for (let k = 0; k < this.ticks; k++) mj.mj_step(model, data);
    if (playing) this.time += DT;
    return { pressure: this.breath < 1 ? 0 : this.breath, lip: this.lip || 170, rotors: this.rotors.map((i) => data.qpos[i]) };
  }
}

const OPEN = [36, 43, 50, 57]; // Cello strings.
const BOW_SIDE = [1.91, .83, .507, .504]; // Wave impedance in kg/s, sets a good bow force.
// The open G lies next to the lowest resonance of the body and wobbles, a wolf
// tone. Cellists tame it with a slow and heavy bow.
const GRIP = 10; // Bow force over string impedance and bow speed. Less leaves the string slipping twice.
export const WOLF = { note: 43, weight: 1.6, speed: .8 };
const JUMP = .06; // Seconds to lift off early for a string that is not next to this one.
const REST = .3; // N, enough to damp a string.
const VIBRATO = .0035; // Metres the finger rocks along the string.
const SLIDE = .035; // Seconds on either side of the beat for a change of stop.

export class CelloPlayer extends Player {
  static part = 'cello';
  constructor(mj, xml, performance) {
    super(mj, xml, performance);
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
    this.plan();
    this.ready();
  }
  learn(performance) {
    super.learn(performance);
    if (this.strings) this.plan();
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
    this.strokes = this.notes.map((note) => {
      const string = OPEN.findLastIndex((open) => open <= note.note);
      const stop = this.strings[string].length * (1 - 2 ** (-(note.note - OPEN[string]) / 12));
      return { ...note, string, stop, reach: 1 };
    });
    // With one finger, slide between stopped notes on the same string.
    this.strokes.forEach((now, i, all) => {
      const before = all[i - 1];
      now.slide = before?.string === now.string && before.stop > 0 && now.stop > 0 && now.start - before.end < .05;
    });
    this.stroke = -1;
  }
  static speed({ note }, loud) { return .085 * 4.6 ** loud * (note === WOLF.note ? WOLF.speed : 1); }
  // Bow toward the longer side of the hair, slowly enough not to run out of it.
  aim(stroke) {
    const place = this.data.qpos[this.draw], room = .25 + Math.abs(place);
    const wish = CelloPlayer.speed(stroke, Math.max(stroke.loud, stroke.next) + .7 * stroke.swell);
    stroke.reach = (place > 0 ? -1 : 1) * Math.min(1, room / wish / (stroke.end - stroke.start));
  }
  step(playing) {
    const { data, model, mj, time } = this;
    const { qpos, qvel, qfrc_applied: applied } = data;
    const index = playing ? this.strokes.findIndex(({ end }) => time < end) : -1;
    const now = this.strokes[index], next = this.strokes[index + 1], before = this.strokes[index - 1];
    let velocity = 0, weight = -.4, string = this.string, hand = string, stop = 0, sliding = false, press = 4;
    if (index !== this.stroke) {
      this.stroke = index;
      if (now) this.aim(now);
    }
    if (now && time > now.start - .25) {
      const age = time - now.start, left = now.end - time;
      string = hand = now.string;
      stop = now.stop;
      const crossing = next && next.string !== now.string && next.start - now.end < .05;
      const jump = crossing && Math.abs(next.string - now.string) > 1;
      const swell = smooth((age + .02) / .09) * smooth((left + .01) / (crossing ? .07 : .06));
      const loud = level(now, time), speed = CelloPlayer.speed(now, loud) * Math.abs(now.reach);
      velocity = Math.sign(now.reach) * speed * swell;
      const good = this.lean * GRIP * BOW_SIDE[string] * speed * (.9 + .3 * loud) * (now.note === WOLF.note ? WOLF.weight : 1);
      weight = age < -.05 ? -.2 : good * (.35 + .65 * swell);
      if (jump && left < JUMP) weight = -1;
      else if (crossing && left < .045) string = next.string;
      if (next?.slide && left < SLIDE) { sliding = true; stop += (next.stop - stop) * smooth(.5 - left / SLIDE / 2); }
      else if (now.slide && age < SLIDE) { sliding = true; stop += (before.stop - stop) * smooth(.5 - age / SLIDE / 2); }
      if (stop) stop += VIBRATO * waver(now, time, 5.5);
      // An open string needs no finger. Rest it on the last one, whose sound a light
      // touch damps, and then get the next note ready.
      else {
        const place = left < .1 ? next : before;
        if (place?.stop && place.string !== string) { hand = place.string; stop = place.stop; }
        if (place === before && age > .06) press = REST;
      }
    }
    // Roll over to a neighboring string. Lift off before any wider change.
    const s = this.strings[hand];
    const angleOf = (i) => -Math.asin(clamp(this.strings[i].point(.9)[1] / this.crown, -1, 1));
    const lifting = Math.abs(string - this.string) > 1 && qpos[this.press] > -.004;
    if (!lifting) this.string = string;
    const angle = angleOf(this.string);
    const stopped = stop > 0;
    const place = s.point(clamp(stop / s.length, .02, .75));
    const reach = [place[0], place[1], .05 - (place[2] + s.radius + .0065)];
    const settled = Math.abs(qpos[this.finger[0]] - place[0]) < (sliding ? .04 : .009) && Math.abs(qpos[this.finger[1]] - place[1]) < .003;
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
      // Once down, it needs a firm hand to rock against the friction and not to
      // roll off the side of the string.
      const firm = stopped && settled, hold = firm ? 3000 : 250, damp = firm ? 15 : 4;
      applied[x] = clamp(hold * (reach[0] - qpos[x]) - damp * qvel[x], -8, 8);
      applied[y] = clamp(hold * (reach[1] - qpos[y]) - damp * qvel[y], -8, 8);
      applied[z] = firm ? press : clamp(300 * (reach[2] - .006 - qpos[z]) - 5 * qvel[z], -8, 8);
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
