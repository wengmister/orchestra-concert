// All mechanisms are driven with forces. Only reset sets initial coordinates.
// Bow guidance and wind loads adapted from Orchestra Concert's players.js.
export const DT = .002;
const REST_GAP = .004;
export const START_DRAW = -.10;
export const MAX_DRAW = .18;
export const MIN_BRIDGE = 2;
export const MAX_BRIDGE = 96;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ramp = x => { const a = clamp(x, 0, 1); return a * a * (3 - 2 * a); };
const range = n => Array.from({ length: n }, (_, i) => i);

export function defaults(t) {
  const { family, name } = t;
  const base = { on: false, down: [], pedals: [], index: 0 };
  if (family === 'bowed') return { ...base, index: 1, speed: .21, stop: 0, finger: 2,
    weight: { violin: .4, viola: .42, cello: .77, double_bass: 1.2 }[name], bridge: 9.5 };
  if (family === 'woodwind') return { ...base, pressure: Math.round(t.scale * (t.kind ? .63 : 1.15)),
    down: t.kind ? [0, 1, 2] : [0, 1, 2, 6], jet: 0, force: 100 };
  if (family === 'keyboard') return { ...base, index: t.notes.indexOf(name === 'piano' ? 60 : 72), force: 3 };
  if (family === 'harp') return { ...base, index: 14, pull: 2 };
  if (family === 'percussion') return { ...base, impulse: 26, mute: 0 };
  return { ...base, pressure: 3950, lip: t.lip, slide: 0, force: name === 'tuba' ? 6 : 3 };
}

// A short, repeatable gesture in each family. Manual keys can join the phrase.
function phrase(t, u, time) {
  const beat = Math.floor(time / .55) % 8, phase = (time / .55) % 1;
  const v = { ...u, down: [...u.down], on: phase < .9 };
  if (t.family === 'bowed') {
    v.stop = Math.min(12, u.stop + [0, 2, 4, 5, 7, 4, 2, 0][beat]);
    // Roll a stopped finger after the attack, leaving open strings alone.
    if (v.stop) v.stop += .14 * ramp(phase / .35) * ramp((1 - phase) / .15) * Math.sin(2 * Math.PI * 5.4 * time);
    // Release the stop before moving to the next pitch. Give each pair of
    // notes one stroke, easing off the load before changing direction.
    const stroke = (beat % 2 + phase) / 2;
    const swell = ramp(stroke / .045) * ramp((1 - stroke) / .045);
    v.finger *= ramp(phase / .022) * ramp((1 - phase) / .022);
    v.speed *= swell * (.84 + .16 * Math.sin(Math.PI * phase));
    v.weight *= .26 + .74 * swell;
    v.on = true;
  } else if (t.family === 'woodwind') {
    v.down = range([6, 5, 4, 3, 2, 4, 5, 6][beat]);
    if (!t.kind) v.down.push(6);
  } else if (t.intervals) {
    const n = [0, 2, 1, 3, 2, 1, 2, 0][beat];
    v.lip = u.lip * 2 ** (-n / 12);
    if (t.family === 'slide') v.slide = Math.min(t.slide * 1000, u.slide + t.length * (2 ** (n / 12) - 1) * 500);
    else if (n) v.down.push([0, 1, 0, 2][n]);
  } else {
    const offset = (t.name === 'harp' ? [0, 2, 4, 7, 6, 4, 2, 0] : [0, 4, 7, 12, 11, 7, 4, 0])[beat];
    v.index = t.notes.length ? Math.min(t.notes.length - 1, u.index + offset) : 0;
    v.on = phase < (t.name === 'harp' ? .26 : .67);
    if (t.family === 'percussion' && beat % 2) v.impulse *= .6;
  }
  return v;
}

export class Player {
  constructor(mj, xml, t) {
    const m = mj.MjModel.from_xml_string(xml);
    const d = new mj.MjData(m);
    Object.assign(this, { mj, m, d, t, ticks: Math.round(DT * t.speed / m.opt.timestep) });
    // Every joint in the mounted scene is a scalar slide or hinge.
    if (m.nq !== m.nv || m.nv !== m.njnt) throw Error('Unexpected joint layout');
    const ids = type => n => range(n).map(i => mj.mj_id2name(m, type, i));
    this.names = ids(3)(m.njnt);
    this.bodies = ids(1)(m.nbody);
    this.j = Object.fromEntries(this.names.map((name, i) => [name, i]));
    this.pedals = this.names.filter(n => n.startsWith('pedal_'));
    this.site = name => {
      const i = mj.mj_name2id(m, 6, name);
      if (i < 0) throw Error('Missing site ' + name);
      return Array.from(m.site_pos.slice(3*i, 3*i+3));
    };
    this.stiffness = m.jnt_stiffness.slice();
    this.fingerDrag = this.stiffness.map((spring, k) => 1.4 * Math.sqrt(m.body_mass[m.jnt_bodyid[k]] * spring));
    this.limits = m.jnt_range.slice();
    this.springs = m.qpos_spring.slice();
    this.touch = t.family === 'keyboard' ? t.notes.map(n => -this.site('key' + n + '_touch')[1]) : [];
    if (t.family === 'bowed') {
      this.contact = new mj.DoubleBuffer(6);
      this.hair = mj.mj_name2id(m, 5, 'hair');
      this.strings = t.notes.map((_, i) => ({
        geom: mj.mj_name2id(m, 5, 'string' + i + '_bowed'),
        stopped: mj.mj_name2id(m, 5, 'string' + i + '_stopped'),
        nut: this.site('string' + i + '_nut'), bridge: this.site('string' + i + '_bridge'),
      }));
    }
    this.reset();
  }
  reset() {
    this.mj.mj_resetData(this.m, this.d);
    this.controls = defaults(this.t);
    this.direction = 1;
    this.time = 0;
    this.drag = null;
    this.bowHand = null;
    this.gripHistory = null;
    this.picks = new Map();
    this.ringUntil = new Float64Array(this.t.notes?.length || 0);
    this.slidePull = null;
    this.strokeSpeed = 0;
    this.strokeLoad = 0;
    this.state = null;
    this.on = false;
    this.sequence = false;
    this.held = new Map();
    this.spent = new Set();
    this.hit = null;
    this.strikeUntil = 0;
    this.last = this.controls.index;
    this.active = [];
    this.monitorSlide = this.t.family === 'slide';
    this.slideTarget = 0;
    this.pressure = 0;
    if (this.strings) {
      this.d.qpos[this.j.press] = -REST_GAP;
      this.d.qpos[this.j.draw] = START_DRAW;
      this.d.qpos[this.j.cross] = this.bowAngle(this.controls);
    }
    this.mj.mj_forward(this.m, this.d);
  }
  dispose() {
    this.contact?.delete();
    this.d.delete();
    this.m.delete();
  }
  pickString({ index, pull, fraction, release, cancel }) {
    // Keep even a fast tap in contact long enough for MuJoCo to load the
    // spring. Release the measured displacement, never the cursor target.
    if (cancel) {
      this.picks.delete(index);
      this.held.delete(index);
    } else if (release) {
      const held = this.picks.get(index);
      if (held) held.release = true;
    } else {
      const old = this.picks.get(index);
      this.picks.set(index, { pull, fraction, age: old?.age ?? 0 });
    }
  }
  step() {
    const { t, m, d, j, mj, ticks } = this;
    let u = this.sequence ? phrase(t, this.controls, this.time) : this.controls;
    const hand = this.bowHand;
    if (hand) {
      u = { ...u, bridge: hand.bridge ?? u.bridge, on: u.on || hand.draw !== undefined || hand.lift < 0 };
      if (hand.angle !== undefined) {
        const errors = this.strings.map((_, index) => Math.abs(this.bowAngle({ ...u, index }) - hand.angle));
        u.index = errors.indexOf(Math.min(...errors));
      }
    }
    this.time += DT;
    const q = d.qpos, v = d.qvel, f = d.qfrc_applied;
    f.fill(0);
    // Dragging the body adds a damped spring to the pointer target.
    const w = t.omega;
    for (let i = 0; i < 3; i++) {
      if (this.drag) f[i] = t.mass * (3*w*w * (this.drag[i] - q[i]) - 2*w*v[i]);
    }
    if (t.family === 'keyboard') f[2] += t.mass * 9.81;
    for (const name of u.pedals) f[j[name]] = 2;
    const down = new Set(u.down);
    // Override individual automatic fingerings for the duration of a grab.
    for (const [i, pressed] of u.overrides || []) {
      if (pressed) down.add(i);
      else down.delete(i);
    }
    if (u.on && !t.intervals && t.family !== 'woodwind') down.add(u.index);
    const released = [];
    for (const [i, pick] of this.picks) {
      const key = this.strings ? j['string' + i + '_stopped_side'] : j['pluck' + t.notes[i]];
      if (pick.release && pick.age >= .04) {
        if (this.strings) {
          released.push([i, pick.fraction, q[key]]);
          this.ringUntil[i] = this.time + .22;
        } else down.delete(i);
        this.picks.delete(i);
      } else {
        pick.age += DT;
        if (this.strings) f[key] = this.stiffness[key] * pick.pull;
        else down.add(i);
      }
    }
    if (t.family === 'bowed') {
      this.state = this.bow(u, q, v, f);
      this.state.plucks = released;
      this.last = u.index;
    } else {
      if (t.family === 'woodwind' || t.intervals) {
        this.wind(u, down, q, v, f);
      } else if (t.family === 'keyboard') {
        for (const i of down) f[j['key' + t.notes[i]]] = u.force * this.touch[i];
      } else if (t.family === 'percussion') {
        for (const i of down) if (!this.held.has(i)) this.hit = i;
        this.held = new Map([...down].map(i => [i, true]));
        if (this.hit !== null) {
          this.last = this.hit;
          this.strikeUntil = this.time + .10;
          f[j[t.notes.length ? 'bar' + this.hit : 'head']] = u.impulse * .001 / m.opt.timestep;
        }
      }
      if (t.family !== 'percussion') {
        const changed = [...down].find(i => !this.active.includes(i)) ?? this.active.find(i => !down.has(i));
        if (changed !== undefined) {
          this.last = changed;
          this.monitorSlide = false;
        }
        if (t.slide && (u.slide !== this.slideTarget || this.slidePull !== null)) {
          this.monitorSlide = true;
          this.slideTarget = u.slide;
        }
      }
      const plucks = t.family === 'harp' ? [...down].map(i =>
        [j['pluck' + t.notes[i]], this.picks.get(i)?.pull ?? u.pull * .001]) : [];
      for (let k = 0; k < ticks; k++) {
        // Resolve the fingertip damper at the string timestep. The highest
        // courses oscillate several times within one sound control frame.
        for (const [key, pull] of plucks) f[key] = this.stiffness[key] * pull - v[key] * this.fingerDrag[key];
        mj.mj_step(m, d);
        if (k === 0 && this.hit !== null) f[j[t.notes.length ? 'bar' + this.hit : 'head']] = 0;
      }
      this.state = this.read(u, down, q, v);
    }
    this.active = t.family === 'percussion' ? (this.time < this.strikeUntil ? [this.last] : [])
      : this.strings ? [...this.state.bows.map(bow => bow[0]), ...this.picks.keys()] : [...down];
    this.on = u.on;
    return this.state;
  }
  wind(u, down, q, v, f) {
    const { t, j, stiffness, limits, springs } = this;
    this.pressure += ((u.on ? u.pressure : 0) - this.pressure) * .22;
    for (const i of down) {
      if (t.family === 'woodwind') {
        const k = j['key' + i];
        f[k] = u.force / 100 * 2.5 * stiffness[k] * (limits[2*k+1] - springs[k]);
      } else if (t.family === 'piston') f[j['valve' + i]] = u.force;
      else f[j['lever' + i]] = u.force * .045;
    }
    if (t.slide) {
      const k = j.slide, error = (this.slidePull ?? u.slide * .001) - q[k];
      const small = t.name === 'trumpet';
      f[k] = clamp((small ? 1100 : 240) * error - (small ? 11 : 14) * v[k], -20, 20);
    }
  }
  read(u, down, q, v) {
    const { t, j } = this;
    const pressure = this.pressure < .1 ? 0 : this.pressure;
    if (t.family === 'woodwind') {
      return { pressure, jet: u.jet * .001, keys: t.limits.map((_, i) => q[j['key' + i]]) };
    }
    if (t.intervals) {
      const stem = t.family === 'piston' ? 'valve' : 'rotor';
      return { pressure, lip: u.lip, valves: t.intervals.map((_, i) => q[j[stem + i]]),
        slide: t.slide ? clamp(q[j.slide], 0, t.slide) : 0 };
    }
    const hits = [];
    if (t.family === 'keyboard') {
      // Crown rise in the instrument frame, independent of mount motion.
      const rise = a => .15 * Math.sin(a) + .015 * (Math.cos(a) - 1);
      for (let i = 0; i < t.notes.length; i++) {
        const k = j['hammer' + t.notes[i]], a = q[k], h = rise(a);
        if (h < .3 * t.stroke) this.spent.delete(i);
        if (h >= .94 * t.stroke && v[k] > 0 && !this.spent.has(i)) {
          hits.push([i, v[k] * (.15 * Math.cos(a) - .015 * Math.sin(a))]);
          this.spent.add(i);
        }
      }
      const lift = (q[j.pedal_sustain] || 0) / .09;
      return { hits, damping: i => 16 * clamp(1 - Math.max(lift, rise(q[j['hammer' + t.notes[i]]]) / (.2 * t.stroke)), 0, 1) };
    }
    if (t.family === 'harp') {
      for (const [i, x] of this.held) if (!down.has(i)) hits.push([i, x]);
      this.held = new Map([...down].map(i => [i, q[j['pluck' + t.notes[i]]]]));
      return { hits, damping: i => down.has(i) ? 120 : 0 };
    }
    if (this.hit !== null) hits.push([this.hit, u.impulse * .001]);
    this.hit = null;
    return { hits, damping: () => 80 * u.mute / (1 + u.mute), wire: v[j.wires] || 0 };
  }
  bowAngle(u) {
    const selected = this.strings[u.index], point = 1 - u.bridge / 100;
    const y = selected.nut[1] * (1 - point) + selected.bridge[1] * point;
    return -Math.asin(y / this.t.radius);
  }
  clearance() {
    const distance = geom => this.mj.mj_geomDistance(this.m, this.d, this.hair, geom, .3, this.contact);
    const gap = Math.min(...this.strings.map(s => Math.min(distance(s.geom), distance(s.stopped))));
    return Math.max(0, gap - this.m.geom_margin[this.hair]);
  }
  bow(u, q, v, f) {
    const { t, j, strings, mj, m, d, ticks } = this;
    const angle = this.bowHand?.angle ?? u.angle ?? this.bowAngle(u), point = 1 - u.bridge / 100, loads = [0, 0, 0, 0];
    const lift = this.bowHand?.lift ?? 0;
    const assisted = this.sequence || this.controls.on;
    let handDraw = this.bowHand?.draw ?? (assisted ? undefined : u.draw);
    // A typical pointer reports once per display frame. Average its target
    // over 16 ms to avoid exciting a 60 Hz buzz in the simulated friction.
    if (handDraw === undefined) this.gripHistory = null;
    else {
      const recent = this.gripHistory ??= new Float64Array(8).fill(q[j.draw]);
      recent.copyWithin(0, 1);
      recent[recent.length - 1] = handDraw;
      handDraw = recent.reduce((a, b) => a + b, 0) / recent.length;
    }
    // The fingerboard slopes away from the nominal bridge plane. Approach
    // the actual string surface so short strokes still make contact.
    const gap = u.on && (handDraw !== undefined || u.bridge > 13) ? this.clearance() : null;
    const plucking = this.picks.has(u.index) || this.ringUntil[u.index] > this.time;
    const fingers = [];
    if (u.stop && u.finger) {
      f[j['string' + u.index + '_stopped_down']] = u.finger;
      fingers.push([u.index, (1 - 2 ** (-u.stop / 12)) * t.strings[u.index][0], u.finger]);
    }
    if (this.sequence && this.time % 1.1 < DT && this.time > .5) {
      this.direction = -Math.sign(q[j.draw]) || 1;
    }
    const dt = DT / ticks;
    for (let k = 0; k < ticks; k++) {
      const turn = angle - q[j.cross];
      f[j.cross] = clamp(110 * turn - 1.5 * v[j.cross], -6, 6);
      f[j.station] = clamp(1800 * ((point - .905) * t.scaleM - q[j.station]) - 38 * v[j.station], -55, 55);
      const raised = !u.on || !u.weight || Math.abs(turn) > .07 || plucking;
      const load = raised ? 0 : clamp(u.weight - Math.min(0, lift) * 24, 0, 2);
      const height = -q[j.press];
      // A hand pulling on the stick acts against the player through the
      // press joint. On release approach the string slowly for a soft landing.
      const landing = (gap ?? height) > .0002;
      const pulling = lift > 0 && !raised;
      this.strokeLoad += ((landing && !pulling ? .15 * load : load) - this.strokeLoad) * dt / .014;
      const approach = clamp(gap === null ? 14 * height : 86 * gap, .055, .68);
      if (raised) {
        f[j.press] = clamp(1900 * (height - Math.max(REST_GAP, lift)) - 32 * v[j.press], -24, 12);
      } else if (pulling) {
        // Small movements unload the hair first. A firmer grip then
        // holds the bow clear against the player's ongoing downward force.
        const spring = 300 + 1600 * ramp(lift / .012);
        f[j.press] = clamp(this.strokeLoad + spring * (height - lift) - 32 * v[j.press], -24, 12);
      } else if (landing) {
        f[j.press] = clamp(60 * (approach - v[j.press]), -12, 12);
      } else {
        // Limit the travel of the hand if the hair misses a string.
        f[j.press] = this.strokeLoad - 8 * v[j.press] + 1500 * Math.min(0, height + .011);
      }
      if (handDraw !== undefined) {
        // The grip is a moving spring anchor. A stationary pointer holds
        // the hair still, including during a phrase and at either end.
        this.strokeSpeed = 0;
        const desired = clamp(53 * (handDraw - q[j.draw]), -1.6, 1.6);
        f[j.draw] = clamp(17 * (desired - v[j.draw]), -22, 22);
      } else {
        if (Math.abs(q[j.draw]) > MAX_DRAW) this.direction = -Math.sign(q[j.draw]);
        const speed = raised || !assisted ? 0 : this.direction * u.speed;
        this.strokeSpeed += (speed - this.strokeSpeed) * dt / .016;
        f[j.draw] = clamp(40 * (this.strokeSpeed - v[j.draw]), -10, 10) + 2 * this.strokeSpeed;
      }
      mj.mj_step(m, d);
      if (!d.ncon) continue;
      const contacts = d.contact;
      for (let c = 0; c < d.ncon; c++) {
        const pair = contacts.get(c);
        const other = pair.geom1 === this.hair ? pair.geom2 : pair.geom1;
        const i = strings.findIndex(s => s.geom === other || s.stopped === other);
        pair.delete();
        if (i < 0) continue;
        mj.mj_contactForce(m, d, c, this.contact);
        loads[i] += this.contact.GetView()[0] / ticks;
      }
      contacts.delete();
    }
    const bows = [];
    loads.forEach((load, i) => {
      const distance = clamp(.095 * t.scaleM - q[j.station], .01 * t.scaleM, .99 * t.scaleM);
      if (load > .005) bows.push([i, v[j.draw], load, distance]);
    });
    return { bows, fingers };
  }
  monitor() {
    const { t, last: i, j, d } = this;
    let name;
    switch (t.family) {
      case 'piston': name = this.monitorSlide ? 'slide' : 'valve' + i; break;
      case 'slide': name = this.monitorSlide ? 'slide' : 'rotor' + i; break;
      case 'rotary': name = 'rotor' + i; break;
      case 'woodwind': name = 'key' + i; break;
      case 'bowed': name = 'string' + i + '_bowed_down'; break;
      case 'harp': name = 'pluck' + t.notes[i]; break;
      case 'keyboard': name = 'key' + t.notes[i]; break;
      case 'percussion': name = t.notes.length ? 'bar' + i : 'head'; break;
    }
    const k = j[name], hinge = this.m.jnt_type[k] === 3;
    const meter = { name, value: d.qpos[k] * (hinge ? 180 / Math.PI : 1000), unit: hinge ? '°' : 'mm',
      mount: Math.hypot(...d.qpos.slice(0, 3)) * 1000 };
    if (this.strings) {
      meter.force = this.state?.bows.reduce((sum, bow) => sum + bow[2], 0) || 0;
      meter.gap = this.clearance() * 1000;
    }
    return meter;
  }
}
