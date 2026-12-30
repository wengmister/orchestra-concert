import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DT } from './players.js';
import { perform } from './expression.js';
import { createStage, Instrument } from './stage.js';

const $ = (id) => document.getElementById(id);
const TONES = { oboe: '#e9b949', horn: '#e58a3c', piano: '#f1e4cc', cello: '#e0603d' };
const NAMES = { oboe: 'Oboe', horn: 'Horn', piano: 'Piano', cello: 'Cello' };
const STRINGS = ['C', 'G', 'D', 'A'];
const performances = { plain: perform(false), expressive: perform(true) };
let music = performances.expressive; // What is being heard.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const { renderer, scene, camera } = createStage($('stage'));
const controls = new OrbitControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, minDistance: .7, maxDistance: 11, maxPolarAngle: 1.52, enablePan: false });

// ---------------------------------------------------------------- the players
// The models have Z up. Each is placed by where its X and Z axes point on stage.
const PLACES = {
  piano: { at: [0, 0, -.35], x: [1, 0, 0], z: [0, 1, 0] },
  oboe: { at: [-1.06, 1.52, 1.35], x: [.34, -.93, .1], z: [.25, .16, 1] },
  horn: { at: [-.52, .85, 1.45], x: [.95, .32, .06], z: [.1, .16, 1] },
  cello: { at: [1.25, 1.27, .55], x: [-.02, -.985, -.13], z: [-.2, -.13, 1] },
};
const ensemble = {};
function place(name, instrument) {
  const { at, x, z } = PLACES[name];
  const right = new THREE.Vector3(...x).normalize();
  const up = new THREE.Vector3(...z), side = up.clone().cross(right).normalize();
  const holder = new THREE.Group();
  holder.applyMatrix4(new THREE.Matrix4().makeBasis(right, side, right.clone().cross(side)));
  holder.position.set(...at);
  holder.add(instrument.root);
  scene.add(holder);
  ensemble[name] = instrument;
}

// Notes glide toward the piano keys and arrive when they sound.
const RUNWAY = 7; // Seconds of music in view.
let ribbons = null;
function layRibbons() {
  const piano = ensemble.piano, notes = music.parts.piano;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: .45, emissiveIntensity: .5 }), notes.length);
  mesh.frustumCulled = false;
  const bass = new THREE.Color('#a8472c'), middle = new THREE.Color('#caa35a'), high = new THREE.Color('#f3e3c3');
  const spot = new THREE.Vector3();
  const lanes = notes.map(({ note }, i) => {
    const body = piano.body(`key${note}`);
    piano.groups[body].getWorldPosition(spot);
    mesh.setColorAt(i, note < 56 ? bass : note < 70 ? middle : high);
    return { x: spot.x, sharp: [1, 3, 6, 8, 10].includes(note % 12) };
  });
  scene.add(mesh);
  const box = new THREE.Box3().setFromObject(piano.groups[piano.body('key60')]);
  ribbons = { mesh, lanes, front: box.max.z + .012, top: box.max.y - .03 };
}
const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), .2), size = new THREE.Vector3(), spot = new THREE.Vector3();
function moveRibbons(time) {
  const reach = .27; // Metres per second.
  music.parts.piano.forEach(({ start, end }, i) => {
    const from = Math.max(0, start - time), to = Math.min(RUNWAY, end - .08 * (end - start) - time);
    const { x, sharp } = ribbons.lanes[i];
    if (to <= from) matrix.makeScale(0, 0, 0);
    else {
      const middle = (from + to) / 2 * reach;
      size.set(sharp ? .009 : .015, .006, (to - from) * reach);
      spot.set(x, ribbons.top - Math.sin(.2) * middle, ribbons.front + Math.cos(.2) * middle);
      matrix.compose(spot, turn, size);
    }
    ribbons.mesh.setMatrixAt(i, matrix);
  });
  ribbons.mesh.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------- camera
const SHOTS = {
  wide: { from: [-.25, 1.75, 4.5], to: [.06, .8, 0] },
  oboe: { from: [-1.28, 1.42, 2.55], to: [-.9, 1.2, 1.35] },
  horn: { from: [-.42, 1.02, 2.75], to: [-.46, .7, 1.45] },
  winds: { from: [-.72, 1.3, 3.5], to: [-.72, .98, 1.4] },
  cello: { from: [.75, 1.0, 2.35], to: [1.2, .74, .5] },
  bow: { from: [1.95, .95, 1.75], to: [1.18, .68, .55] },
  keys: { from: [-.75, 1.6, 1.25], to: [.1, .72, -.45] },
  inside: { from: [-1.15, 1.75, .6], to: [.1, .8, -.9] },
};
const PLAN = [[0, 'cello'], [5, 'wide'], [8, 'oboe'], [15.5, 'winds'], [24, 'wide'], [32, 'keys'], [40, 'inside'], [48, 'oboe'], [55.5, 'bow'], [60, 'cello'], [64, 'horn'], [71.5, 'winds'], [80, 'wide'], [88, 'keys'], [95.5, 'wide']];
let following = true;
const aim = new THREE.Vector3(...SHOTS.wide.to);
camera.position.set(...SHOTS.wide.from);
controls.target.copy(aim);
function direct(time, delta) {
  if (!following) return;
  const beat = music.beat(time), name = started ? PLAN.findLast(([from]) => beat >= from)[1] : 'wide';
  const shot = SHOTS[name], sway = calm ? 0 : .07, narrow = Math.min(2.7, Math.max(1, 1.25 / camera.aspect));
  spot.set(...shot.to);
  const goal = new THREE.Vector3(...shot.from).sub(spot).multiplyScalar(narrow).add(spot);
  goal.x += sway * Math.sin(time * .22);
  goal.y += sway * .5 * Math.sin(time * .17);
  const ease = calm ? 1 : 1 - Math.exp(-delta * 1.1);
  camera.position.lerp(goal, ease);
  controls.target.lerp(spot, ease);
}
const setFollowing = (on) => { following = on; $('follow').setAttribute('aria-pressed', on); };
$('follow').onclick = () => setFollowing(!following);
renderer.domElement.addEventListener('wheel', () => setFollowing(false), { passive: true });

// ---------------------------------------------------------------- physics and sound
const physics = new Worker(new URL('./physics.js', import.meta.url), { type: 'module' });
let started = false, playing = false, context = null, gains = {}, heard = 0, shown = null;
const snapshots = [];
physics.onerror = (event) => { $('loading').textContent = `The simulation could not start: ${event.message}`; };
physics.onmessage = ({ data }) => {
  if (data.progress) $('loading').textContent = { piano: 'Regulating the piano…', oboe: 'Soaking the reed…', horn: 'Oiling the valves…', cello: 'Rosining the bow…' }[data.progress];
  else if (data.scenes) {
    for (const name of ['piano', 'oboe', 'horn', 'cello']) place(name, new Instrument(data.scenes[name]));
    scene.updateMatrixWorld(true);
    layRibbons();
    $('loading').hidden = true;
    $('begin').hidden = false;
    $('begin').focus({ preventScroll: true });
  } else if (data.poses) {
    snapshots.push(data);
    if (snapshots.length > 60) snapshots.shift(); // The tab may be hidden.
    if (data.load !== undefined) judge(openSound.load = data.load);
    if (data.done) setPlaying(false);
  }
};
let late = 0;
function judge(load) {
  const slow = load > .92 || late > 40;
  late = 0;
  $('health').hidden = !slow;
  if (slow) $('health').textContent = 'This device is a bit slow for four simulations, so the sound may stutter. Closing other tabs can help.';
}

function echo() { // Decaying noise stands in for a small hall.
  const length = 1.9 * context.sampleRate, buffer = context.createBuffer(2, length, context.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let low = 0;
    for (let i = 0; i < length; i++) {
      low += (.55 - .35 * i / length) * (Math.random() * 2 - 1 - low);
      data[i] = low * Math.exp(-3.4 * i / context.sampleRate) * Math.min(1, i / 500);
    }
  }
  return buffer;
}

async function openSound(assets) {
  context = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  await context.audioWorklet.addModule(new URL('./worklet.js', import.meta.url));
  const node = new AudioWorkletNode(context, 'players', { numberOfInputs: 0, numberOfOutputs: 4, outputChannelCount: [1, 1, 1, 1], processorOptions: assets });
  node.onprocessorerror = () => { $('health').hidden = false; $('health').textContent = 'The sound engine stopped. Reload the page to try again.'; };
  const master = new DynamicsCompressorNode(context, { threshold: -4, knee: 4, ratio: 12, attack: .003, release: .2 });
  const hall = new ConvolverNode(context, { buffer: echo() }), wet = new GainNode(context, { gain: .3 });
  ['cello', 'oboe', 'horn', 'piano'].forEach((name, i) => {
    gains[name] = new GainNode(context, { gain: 1 });
    node.connect(gains[name], i).connect(new StereoPannerNode(context, { pan: { cello: .38, oboe: -.42, horn: -.18, piano: 0 }[name] })).connect(master);
    gains[name].connect(hall);
  });
  hall.connect(wet).connect(master);
  master.connect(context.destination);
  const { port1, port2 } = new MessageChannel();
  node.port.onmessage = ({ data }) => { heard = data.played; late = Math.max(late, data.late - (openSound.late ?? 0)); openSound.late = data.late; };
  node.port.postMessage({ physics: port1 }, [port1]);
  physics.postMessage({ sound: port2 }, [port2]);
}

const fetchText = (path) => fetch(path).then((r) => { if (!r.ok) throw new Error(`${path} is missing`); return r.text(); });
const assets = Promise.all([fetch('public/audio.wasm').then((r) => r.arrayBuffer()), fetchText('public/tables.json')]).then(([wasm, tables]) => ({ wasm, tables: JSON.parse(tables) }));
Promise.all(['piano', 'oboe', 'horn', 'cello'].map((name) => fetchText(`public/${name}.xml`)))
  .then(([piano, oboe, horn, cello]) => physics.postMessage({ start: { piano, oboe, horn, cello } }))
  .catch((error) => { $('loading').textContent = `Could not load the instruments: ${error.message}`; });

// ---------------------------------------------------------------- controls
function setPlaying(on) {
  playing = on;
  $('play').classList.toggle('paused', !on);
  $('play').setAttribute('aria-label', on ? 'Pause' : 'Play');
}
$('begin').onclick = async () => {
  $('begin').disabled = true;
  await openSound(await assets);
  started = true;
  $('curtain').classList.add('gone');
  $('dock').hidden = false;
  fit();
  setPlaying(true);
  physics.postMessage({ play: true });
};
$('play').onclick = () => {
  if (!playing && shown && shown.time >= music.length) physics.postMessage({ restart: true });
  else physics.postMessage({ play: !playing });
  setPlaying(!playing);
};
$('again').onclick = () => { physics.postMessage({ restart: true }); setPlaying(true); };
$('expression').onclick = ({ target }) => {
  const on = target.getAttribute('aria-pressed') !== 'true';
  target.setAttribute('aria-pressed', on);
  physics.postMessage({ expressive: on });
};
$('lean').oninput = ({ target }) => physics.postMessage({ lean: 3 ** target.value });
$('lean').ondblclick = ({ target }) => { target.value = 0; physics.postMessage({ lean: 1 }); };
const showNotes = (on) => { $('notes').hidden = !on; $('about').setAttribute('aria-expanded', on); };
$('about').onclick = () => showNotes($('notes').hidden);
$('close').onclick = () => { showNotes(false); $('about').focus(); };

const readings = {};
for (const name of ['oboe', 'horn', 'piano', 'cello']) {
  const chip = document.createElement('button');
  chip.className = 'part';
  chip.style.setProperty('--tone', TONES[name]);
  chip.setAttribute('aria-pressed', 'true');
  chip.title = `Mute the ${name}`;
  chip.innerHTML = `<i></i><b>${NAMES[name]}</b><span><em>${{ oboe: 'Breath', horn: 'Breath', piano: 'Hammer', cello: 'Bow' }[name]}</em> <output></output></span>`;
  chip.onclick = () => {
    const on = chip.getAttribute('aria-pressed') !== 'true';
    chip.setAttribute('aria-pressed', on);
    chip.title = `${on ? 'Mute' : 'Unmute'} the ${name}`;
    gains[name].gain.setTargetAtTime(on ? 1 : 0, context.currentTime, .03);
  };
  readings[name] = chip.querySelector('output');
  $('parts').append(chip);
}
let peak = 0, wroteAt = 0;
function read(state, now) {
  peak = Math.max(peak, state.hammer);
  if (now - wroteAt < 130) return;
  wroteAt = now;
  const { bow, breath, lips } = state;
  readings.oboe.textContent = breath > 50 ? `${(breath / 1000).toFixed(1)} kPa` : 'Resting';
  readings.horn.textContent = lips > 50 ? `${(lips / 1000).toFixed(1)} kPa` : 'Resting';
  readings.cello.textContent = bow ? `${STRINGS[bow.string]}, ${bow.force.toFixed(1)} N` : 'Lifted';
  readings.piano.textContent = peak > .15 ? `${peak.toFixed(1)} m/s` : 'At rest';
  peak = 0;
}

// Press keys with the pointer. Farther back on a piano key takes more force.
const pointer = new THREE.Vector2(), ray = new THREE.Raycaster(), fingers = new Map();
const hold = (name, key, force) => physics.postMessage({ hold: { name, key, force } });
function keyUnder(event) {
  const box = renderer.domElement.getBoundingClientRect();
  pointer.set((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2);
  ray.setFromCamera(pointer, camera);
  const [hit] = ray.intersectObjects([...(ensemble.piano?.meshes ?? []), ...(ensemble.oboe?.meshes ?? []), ...(ensemble.horn?.meshes ?? [])], false);
  if (!hit) return null;
  const { instrument, body } = hit.object.userData, label = instrument.description.bodies.names[body];
  if (instrument === ensemble.piano && /^key\d+$/.test(label)) {
    // Torque follows the distance from the pivot, 25 cm behind the usual touch point.
    const reach = Math.abs(instrument.groups[body].worldToLocal(hit.point.clone()).y);
    return { name: 'piano', key: +label.slice(3) - 21, body, force: 5.5 * Math.min(1.1, reach / .252) };
  }
  const joint = instrument.moving[body]?.[0];
  const name = instrument === ensemble.horn ? 'horn' : 'oboe';
  if (instrument !== ensemble.piano && joint !== undefined && !label.startsWith('rotor')) return { name, key: instrument.description.joints.address[joint], body, force: 1 };
  return null;
}
const SHORTEST = 170; // ms. A quick click must still carry the hammer to the string.
const release = (id) => {
  const held = fingers.get(id);
  if (!held) return;
  fingers.delete(id);
  setTimeout(() => {
    if ([...fingers.values()].some(({ name, key }) => name === held.name && key === held.key)) return;
    hold(held.name, held.key, 0);
    ensemble[held.name].glow(held.body, new THREE.Color(0), 0);
  }, Math.max(0, held.since + SHORTEST - performance.now()));
};
function press(id, target) {
  release(id);
  target.since = performance.now();
  fingers.set(id, target);
  hold(target.name, target.key, target.force);
  ensemble[target.name].glow(target.body, new THREE.Color(TONES.oboe), .55);
}
renderer.domElement.addEventListener('pointerdown', (event) => {
  const target = started && keyUnder(event);
  controls.enabled = !target;
  if (target) press(event.pointerId, target);
  else setFollowing(false);
}, true);
addEventListener('pointermove', (event) => {
  if (fingers.has(event.pointerId)) {
    const target = keyUnder(event), held = fingers.get(event.pointerId);
    if (target && target.name === held.name && target.key !== held.key) press(event.pointerId, target);
  } else if (event.target === renderer.domElement && event.pointerType === 'mouse') {
    renderer.domElement.style.cursor = started && keyUnder(event) ? 'pointer' : 'grab';
  }
});
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, (event) => { release(event.pointerId); controls.enabled = true; });
const TYPED = 'awsedftgyhujkolp;';
addEventListener('keydown', (event) => {
  if (!started || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target.matches?.('input')) return;
  const i = TYPED.indexOf(event.key.toLowerCase());
  if (i >= 0) press(`key ${event.key.toLowerCase()}`, { name: 'piano', key: 39 + i, body: ensemble.piano.body(`key${60 + i}`), force: 5.5 });
  else if (event.key === ' ' && !event.target.matches?.('button')) { event.preventDefault(); $('play').click(); }
});
addEventListener('keyup', (event) => release(`key ${event.key.toLowerCase()}`));
addEventListener('blur', () => [...fingers.keys()].forEach(release));

// ---------------------------------------------------------------- score
const roll = $('roll'), pen = roll.getContext('2d');
const LOW = 36, HIGH = 84;
function drawRoll(time) {
  const scale = devicePixelRatio, w = roll.clientWidth, h = roll.clientHeight;
  if (roll.width !== Math.round(w * scale)) { roll.width = w * scale; roll.height = h * scale; }
  pen.setTransform(scale, 0, 0, scale, 0, 0);
  pen.clearRect(0, 0, w, h);
  const now = .22 * w, speed = w / 11, row = h / (HIGH - LOW);
  for (const name of ['piano', 'cello', 'horn', 'oboe']) {
    pen.fillStyle = TONES[name];
    for (const { start, end, note, loud } of music.parts[name]) {
      const x = now + (start - time) * speed, length = (end - start) * speed - 2;
      if (x > w || x + length < 0) continue;
      const sounding = x <= now && x + length > now;
      pen.globalAlpha = (name === 'piano' ? .34 : .8) + (sounding ? .2 : 0) - (x + length < now ? .3 : 0) * (name === 'piano' ? .6 : 1);
      const tall = (name === 'piano' ? 1.2 : 1.6) + (name === 'piano' ? 2.6 : 4.4) * loud; // Louder notes are thicker.
      pen.beginPath();
      pen.roundRect(x, h - (note - LOW) * row - 2 - tall / 2, Math.max(length, 2), tall, 1.5);
      pen.fill();
    }
  }
  pen.globalAlpha = .55;
  pen.fillStyle = '#f6ead6';
  pen.fillRect(now, 0, 1, h);
}

// ---------------------------------------------------------------- frame loop
function fit() {
  const { innerWidth: w, innerHeight: h } = window;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.setViewOffset(w, h, 0, started ? h * .08 : 0, w, h); // Leave room for the dock.
  camera.updateProjectionMatrix();
}
addEventListener('resize', fit);
fit();
let before = performance.now();
renderer.setAnimationLoop((now) => {
  const delta = Math.min(.1, (now - before) / 1000);
  before = now;
  while (snapshots.length && (snapshots[0].index <= heard + 8 || snapshots.length > 40)) shown = snapshots.shift();
  if (shown) {
    music = shown.expressive ? performances.expressive : performances.plain;
    for (const [name, pose] of Object.entries(shown.poses)) ensemble[name].pose(pose);
    read(shown, now);
  }
  const time = shown?.time ?? 0;
  if (ribbons) moveRibbons(time);
  if (started) drawRoll(time);
  direct(time, delta);
  controls.update();
  renderer.render(scene, camera);
});

window.concert = { SHOTS, get context() { return context; }, get gains() { return gains; }, get state() { return { started, playing, heard, waiting: snapshots.length, late: openSound.late, load: openSound.load, time: shown?.time, beat: music.beat(shown?.time ?? 0), expressive: music.expressive, sound: context?.state, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; }, DT };
