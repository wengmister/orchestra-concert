// Run the built browser engines under Node, without a GPU or sound device.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { Group, Vector2, PerspectiveCamera } from 'three';
import { cameraControls } from '../dist/src/camera.js';
import { bowMotion } from '../dist/studio/strings.js';
import load from '../dist/vendor/mujoco/mujoco.js';
import { describeGeometry } from '../dist/src/model.js';
import { loadVisual } from '../dist/src/visuals.js';
import { attachMeshes } from '../dist/src/geometry.js';
import { Player } from '../dist/studio/player.js';
import { voice } from '../dist/studio/sound.js';
import { names } from '../dist/studio/library.js';

const read = name => fs.readFileSync(new URL('../dist/studio/' + name, import.meta.url));
const mj = await load();
const module = await WebAssembly.compile(fs.readFileSync(new URL('../dist/public/audio.wasm', import.meta.url)));
const files = fs.readdirSync(new URL('../dist/studio', import.meta.url)).filter(f => f.endsWith('.json'));
assert.equal(names.length, 28);
assert.deepEqual(files.sort(), names.map(n => n + '.json').sort(), 'Picker must match the exported catalog');

function testCamera() {
  const surface = Object.assign(new EventTarget(), {
    style: {}, clientHeight: 400, clientWidth: 800,
    getRootNode() { return this; }, setPointerCapture() {}, releasePointerCapture() {},
  });
  const camera = new PerspectiveCamera();
  camera.position.z = 3;
  const orbit = cameraControls(camera, surface);
  for (const button of [0, 2]) {
    const before = camera.position.clone();
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
      const x = type === 'pointerdown' ? 40 : 110;
      surface.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
        button, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: 100, pageX: x, pageY: 100,
      }));
    }
    assert.equal(camera.position.distanceTo(before) > .01, button === 2, 'Only right-drag should orbit');
    assert.ok(orbit.target.length() < 1e-8, 'Camera panned while rotating');
  }
  orbit.dispose();
}
testCamera();

function testProjection() {
  const grip = {
    kind: 'move', bow: { draw: -.1, bridge: 9.5 },
    along: new Vector2(350, 235), across: new Vector2(260, -300), scale: .37, extent: .29,
  };
  // Move 50 mm towards the nut and draw 120 mm in the same gesture.
  const delta = grip.along.clone().multiplyScalar(-.05).addScaledVector(grip.across, .12);
  const hand = bowMotion(grip, delta);
  assert.ok(Math.abs(hand.draw - .02) < .001);
  assert.ok(Math.abs(hand.bridge - (9.5 + 5 / grip.scale)) < .15);
  grip.along.copy(grip.across);
  assert.ok(Number.isFinite(bowMotion(grip, delta).draw), 'Edge-on view must stay finite');
}
testProjection();

function testPluck(p, index, pull) {
  p.reset();
  const synth = voice(module, p.t);
  p.pickString({ index, pull, fraction: .63 });
  let energy = 0;
  for (let k = 0; k < 140; k++) {
    if (k === 50) p.pickString({ index, release: true });
    const state = p.step(), hits = state.plucks ?? state.hits;
    if (k === 50) {
      assert.equal(hits[0][0], index);
      assert.ok(Math.abs(hits[0].at(-1)) > .1 * pull, 'String did not deflect');
    } else assert.equal(hits.length, 0, 'Pluck must excite the string exactly once');
    for (const y of synth.step(state)) energy += y * y;
    if (k === 49) assert.ok(energy < 1e-10, 'Pluck sounded before release');
  }
  assert.ok(Number.isFinite(energy) && energy > 1e-9, p.t.name + ' silent pluck on string ' + index);
  return energy;
}

function testHand(p) {
  const { name, scaleM } = p.t, { draw, station, cross } = p.j;
  p.reset();
  p.bowHand = { lift: -.012 };
  const rest = p.d.qpos[draw];
  for (let k = 0; k < 150; k++) p.step();
  assert.ok(p.monitor().force > .1 && Math.abs(p.d.qpos[draw] - rest) < .001,
    name + ' pressing the hair should not start a stroke');
  p.reset();
  const hand = p.bowHand = { bridge: 32, draw: -.10 };
  const synth = voice(module, p.t);
  const step = () => synth.step(p.step()).reduce((sum, y) => sum + y*y, 0);
  for (let k = 0; k < 160; k++) step();
  assert.ok(Math.abs(p.d.qpos[station] + .225 * scaleM) < .002, name + ' missed the fingerboard');
  assert.ok(p.monitor().force > .1, name + ' lost contact beyond the bridge segment');
  let energy = 0;
  for (let k = 0; k < 150; k++) {
    if (k % 8 === 0) hand.draw += .0032;
    energy += step();
    if (k > 100) assert.ok(Math.abs(p.d.qvel[draw] - .2) < .01, name + ' uneven stroke at 16 ms pointer cadence');
  }
  assert.ok(energy > 1e-6 && p.d.qvel[draw] > .1, name + ' failed forward stroke');
  for (let k = 0; k < 120; k++) step();
  assert.ok(Math.abs(p.d.qpos[draw] - hand.draw) < .001 && Math.abs(p.d.qvel[draw]) < .003,
    name + ' kept playing with the pointer still');
  for (let k = 0; k < 90; k++) {
    hand.draw -= .0005;
    step();
  }
  assert.ok(p.d.qvel[draw] < -.15, name + ' failed to reverse');
  hand.angle = -.062;
  for (let k = 0; k < 110; k++) step();
  assert.ok(Math.abs(p.d.qpos[cross] - hand.angle) < .005, name + ' tilt snapped to a preset');
  p.sequence = true;
  for (let k = 0; k < 200; k++) step();
  assert.ok(Math.abs(p.d.qvel[draw]) < .003, name + ' player fought the grip');
  p.bowHand = null;
  for (let k = 0; k < 190; k++) step();
  assert.ok(p.monitor().force > .1 && Math.abs(p.d.qvel[draw]) > .1, name + ' phrase failed to take over');
}

function testFastCrossing(p) {
  const { name, scaleM } = p.t;
  p.reset();
  p.sequence = true;
  const synth = voice(module, p.t);
  const extent = Math.min(.26, (p.site('hair_start')[1] - p.site('hair_end')[1]) / 2 - .035);
  let near = false, far = false, power = 0;
  // Reproduce a fast diagonal drag across the fingerboard end, with pointer
  // updates every 16 ms. Release while the phrase is still running.
  for (let k = 0; k < 1530; k++) {
    if (k >= 300 && k < 1200 && k % 8 === 0) {
      const out = Math.floor((k - 300) / 40) % 2 === 0;
      p.bowHand = { bridge: out ? 45 : 2, draw: out ? extent : -extent };
    }
    if (k === 1200) p.bowHand = null;
    const state = p.step(), block = synth.step(state);
    const energy = block.reduce((sum, x) => sum + x*x, 0);
    assert.ok(Number.isFinite(energy), name + ' unstable sound during rapid bowing');
    if (k >= 300 && k < 1200) {
      const distance = .095 - p.d.qpos[p.j.station] / scaleM;
      near ||= distance < .14;
      far ||= distance > .23;
    }
    // A contact pushing the hair down means the string is above the hair.
    if (p.d.ncon) {
      const contacts = p.d.contact, z = p.hair * 9 + 2;
      const axes = p.d.geom_xmat;
      for (let i = 0; i < p.d.ncon; i++) {
        const pair = contacts.get(i), n = pair.frame;
        const side = pair.geom1 === p.hair ? -1 : 1;
        const normal = side * (n[0]*axes[z] + n[1]*axes[z+3] + n[2]*axes[z+6]);
        pair.delete();
        assert.ok(normal >= -1e-6, name + ' hair caught under a string at frame ' + k);
      }
      contacts.delete();
    }
    if (k >= 1400) {
      assert.deepEqual(state.bows.map(b => b[0]), [p.controls.index], name + ' bow trapped after release');
      assert.ok(Math.abs(state.bows[0][2] - p.controls.weight) < .1, name + ' failed to restore bow pressure');
      power += energy;
    }
  }
  assert.ok(far && near, name + ' bow did not cross the joint in both directions');
  assert.ok(power > 1e-6 && p.sequence, name + ' silent after rapid drag');
}

function testBow(p) {
  testFastCrossing(p);
  testHand(p);
  const { name, notes } = p.t;
  for (const i of notes.keys()) {
    p.reset();
    p.controls.on = true;
    p.controls.index = i;
    let error = 0;
    for (let k = 0; k < 460; k++) {
      const { bows } = p.step();
      if (k < 110) continue; // allow the initial crossing and landing
      assert.deepEqual(bows.map(b => b[0]), [i], name + ' lost contact on string ' + i);
      error += (bows[0][2] - p.controls.weight) ** 2;
    }
    assert.ok(Math.sqrt(error / 350) < .04, name + ' unsteady bow force on string ' + i);
    p.bowHand = { lift: -.025 };
    for (let k = 0; k < 150; k++) p.step();
    assert.ok(p.monitor().force > p.controls.weight + .4, name + ' did not respond to extra pressure');
  }
  p.reset();
  p.sequence = true;
  const synth = voice(module, p.t);
  let playing = 0, ringing = 0, lifted = 0, resumed = 0;
  for (let k = 0; k < 800; k++) {
    if (k === 160) p.bowHand = { lift: .05 };
    if (k === 440) p.bowHand = null;
    const state = p.step(), meter = p.monitor();
    const energy = synth.step(state).reduce((sum, y) => sum + y*y, 0);
    if (k >= 110 && k < 160) playing += energy;
    if (k >= 200 && k < 440) {
      assert.equal(state.bows.length, 0, name + ' still driving the string');
      assert.ok(meter.gap > 45 && meter.force === 0, name + ' failed to lift');
      if (k < 250) ringing += energy;
      if (k >= 390) lifted += energy;
    }
    if (k >= 750) {
      assert.ok(meter.force > .1 && meter.gap < .1, name + ' failed to land');
      resumed += energy;
    }
  }
  assert.ok(ringing > lifted && lifted < playing / 25 && resumed > lifted * 25, name + ' failed to ring down and resume');
  assert.ok(p.sequence && Math.abs(p.time - 1.6) < 1e-6, name + ' phrase was interrupted');
}

function testWind(p) {
  p.reset();
  p.sequence = true;
  const { name, family, slide } = p.t;
  const woodwind = family === 'woodwind';
  const playing = () => p.active.includes(0);
  for (let k = 0; k < 50; k++) p.step();
  assert.equal(playing(), woodwind);
  p.controls.overrides = [[0, !woodwind]];
  if (slide) p.slidePull = slide / 2;
  for (let k = 0; k < 130; k++) p.step();
  assert.equal(playing(), !woodwind);
  const position = p.state.keys?.[0] ?? p.state.valves[0];
  if (slide) assert.ok(p.state.slide > .35 * slide, name + ' slide did not follow grab');
  p.controls.overrides = [];
  p.slidePull = null;
  for (let k = 0; k < 85; k++) p.step();
  assert.equal(playing(), woodwind);
  assert.ok(Math.abs((p.state.keys?.[0] ?? p.state.valves[0]) - position) > .001, name + ' key did not return');
  if (slide) assert.ok(p.state.slide < .15 * slide, name + ' slide did not return');
}

for (const file of files) {
  const t = JSON.parse(read(file)), name = t.name;
  if (process.argv.length > 2 && !process.argv.slice(2).includes(name)) continue;
  const p = new Player(mj, read(name + '.xml').toString(), t);
  const sound = voice(module, t);
  const groups = p.bodies.map(() => new Group());
  const visual = await loadVisual(name, url => new Response(fs.readFileSync(url)));
  const meshes = attachMeshes({ ...describeGeometry(p.m), bodies: p.bodies, visual }, groups);
  if (['trumpet', 'tuba'].includes(name) || t.family === 'bowed') {
    assert.ok(visual?.bodies[name], name + ' missing detailed drawing');
    const moving = t.family === 'bowed' ? [] : t.intervals.map((_, i) => 'piston' + i);
    if (name === 'trumpet') {
      moving.push('third_slide');
      for (const tube of ['loop2_0', 'loop2_1']) {
        const fixed = visual.bodies.trumpet.find(part => part.name === tube);
        assert.ok(fixed && 2 * fixed.size[1] > t.slide, tube + ' must span full slide travel');
      }
    }
    for (const body of [name, ...moving]) {
      const group = groups[p.bodies.indexOf(body)];
      assert.ok(visual.bodies[body].some(part => part.mesh), body + ' has no detail');
      const count = group.children.reduce((total, mesh) => {
        assert.equal(mesh.userData.body, p.bodies.indexOf(body));
        const { position, normal } = mesh.geometry.attributes;
        assert.ok(position.array.every(Number.isFinite) && normal.array.every(Number.isFinite));
        return total + position.count;
      }, 0);
      assert.ok(count > (body === name ? 100000 : 1000), body + ' missing surfaces');
    }
    if (t.family === 'bowed') {
      assert.ok(visual.meshes.detail_bridge && visual.meshes.detail_afterlength);
    } else {
      assert.ok(visual.meshes.body_detail_lacquer.normal.length > 0);
    }
  }
  assert.ok(meshes.length > 0, name + ' has no visible meshes');
  if (t.family === 'bowed') {
    assert.ok(groups[p.bodies.indexOf(name + '_bow')]?.children.length, name + ' has no grabbable bow');
    p.site('hair_start');
    p.site('hair_end');
  }
  for (const mesh of meshes) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  assert.deepEqual(p.names.slice(0, 3), ['mount_x', 'mount_y', 'mount_z']);
  for (const [i] of (t.intervals || t.limits || []).entries()) p.site('button' + i);
  const started = performance.now();
  let power = 0, travel = 0, contact = 0;
  for (let i = 0; i < 500; i++) {
    if (i === 10) p.controls.on = true;
    if (i === 100 && t.intervals) p.controls.down = [0];
    if (i === 155 && t.slide) p.controls.slide = 22;
    if (i === 240) { p.controls.on = false; p.controls.down = []; }
    const state = p.step();
    if (state.bows?.length) contact++;
    const block = sound.step(state);
    for (const sample of block) power += sample**2;
    const meter = p.monitor();
    if (i < 240) travel = Math.max(travel, Math.abs(meter.value));
  }
  assert.ok(Number.isFinite(power) && power > 1e-9, name + ' produced invalid or silent audio');
  assert.ok(travel > .001 && travel < 180, name + ' mechanism did not move as expected');
  assert.ok(Math.abs(p.d.time - t.speed) < 1e-7, name + ' lost simulation time');
  if (t.family === 'bowed') assert.ok(contact > 80, name + ' bow missed the string');
  if (t.slide) assert.ok(Math.abs(p.state.slide - .022) < .002, name + ' slide did not track the target');
  p.reset();
  assert.equal(p.d.time, 0);
  assert.equal(p.monitor().mount, 0);
  p.drag = [.03, -.02, .01];
  for (let k = 0; k < 180; k++) p.step();
  assert.ok(p.monitor().mount > 10, name + ' drag had no effect');
  p.drag = null;
  for (let k = 0; k < (t.speed < 1 ? 2000 : 650); k++) p.step();
  assert.ok(p.monitor().mount < 3, name + ' mount did not settle');
  if (name === 'harp') {
    // A control-frame damper becomes unstable near the top of the compass.
    for (let i = 0; i < t.notes.length; i++) {
      p.controls.down = [i];
      for (let k = 0; k < 90; k++) p.step();
      assert.ok(Math.abs(p.monitor().value - 2) < .15, 'Unstable harp string ' + i);
    }
  }
  p.reset();
  p.sequence = true;
  const phrase = voice(module, t);
  let energy = 0;
  for (let k = 0; k < 600; k++) {
    for (const y of phrase.step(p.step())) energy += y*y;
  }
  assert.ok(Number.isFinite(energy) && energy > 1e-9, name + ' phrase failed');
  if (t.family === 'bowed' || name === 'harp') {
    const indices = name === 'harp' ? [0, 14, 46] : t.notes.keys();
    for (const i of indices) {
      const soft = testPluck(p, i, .001);
      assert.ok(testPluck(p, i, .002) > 1.5 * soft, name + ' pull strength had little effect');
    }
  }
  if (t.family === 'bowed') testBow(p);
  if (t.intervals || t.family === 'woodwind') testWind(p);
  console.log(name, 'passed in', Math.round(performance.now() - started), 'ms');
  p.dispose();
}
