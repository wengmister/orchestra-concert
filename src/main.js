import * as THREE from 'three';
import { loadVisual } from './visuals.js';
import { cameraControls } from './camera.js';
import { DT } from './players.js';
import { perform } from './expression.js';
import { createSeat, createStage, Instrument } from './stage.js';

const $ = (id) => document.getElementById(id);
const TONES = { oboe: '#e9b949', horn: '#e58a3c', piano: '#f1e4cc', cello: '#e0603d' };
const NAMES = { oboe: 'Oboe', horn: 'Horn', piano: 'Piano', cello: 'Cello' };
const STRINGS = ['C', 'G', 'D', 'A'];
const performances = { plain: perform(false), expressive: perform(true) };
let music = performances.expressive; // What is being heard.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const { renderer, scene, camera } = createStage($('stage'));
const controls = cameraControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, minDistance: .7, maxDistance: 18, maxPolarAngle: 1.52, enablePan: false });

// ---------------------------------------------------------------- the players
// Everyone sits on a chair or bench at a spot on the stage, facing some way. The
// instrument is held in front of it. Its place, and where the X and Z axes of the
// model point, are given as seen by the player: to the left, up and forward.
const SEATS = {
  piano: { spot: [-1.6, .06], facing: [.87, -.5], bench: true, at: [0, 0, .42], x: [-1, 0, 0], z: [0, 1, 0] },
  horn: { spot: [-.42, 1.1], facing: [.95, .3], at: [-.02, 1.08, .39], x: [0, -.3, .95], z: [-1, .1, 0] },
  oboe: { spot: [.5, .5], facing: [.12, 1], at: [0, 1.1, .17], x: [.05, -.72, .69], z: [0, .69, .72] },
  cello: { spot: [1.3, .82], facing: [-.5, .87], at: [.1, 1.2, .12], x: [-.09, -.93, .36], z: [0, .36, .93] },
};
// The same seating for the ears. The piano's sound comes from under its lid.
const PAN = { piano: -.3, horn: -.08, oboe: .16, cello: .46 };
const ensemble = {}, spot = new THREE.Vector3();
function place(name, instrument) {
  const { spot: [across, front], facing, bench, at, x, z } = SEATS[name];
  const seat = new THREE.Group(), holder = new THREE.Group();
  seat.position.set(across, 0, front);
  seat.rotation.y = Math.atan2(...facing);
  const right = new THREE.Vector3(...x).normalize();
  const side = new THREE.Vector3(...z).cross(right).normalize();
  holder.applyMatrix4(new THREE.Matrix4().makeBasis(right, side, right.clone().cross(side)));
  holder.position.set(...at);
  holder.add(instrument.root);
  seat.add(holder, createSeat(bench));
  scene.add(seat);
  if (name === 'piano' || name === 'cello') { // These stand on the floor.
    seat.updateMatrixWorld(true);
    holder.position.y -= new THREE.Box3().setFromObject(holder, true).min.y;
  }
  ensemble[name] = instrument;
}

// Return to the last instrument in this tab, including after back navigation.
function studioLink() {
  try {
    const name = sessionStorage.getItem('concert.instrument');
    if (/^[a-z_]+$/.test(name || '')) document.querySelector('.demo-switch a').hash = name;
  } catch { /* Private browsing can disable storage. */ }
}
addEventListener('pageshow', studioLink);
studioLink();

// ---------------------------------------------------------------- camera
const SHOTS = {
  wide: { from: [-.05, 1.9, 5.15], to: [-.12, .76, .2] },
  oboe: { from: [1.05, 1.45, 2.75], to: [.52, .8, .75] },
  horn: { from: [.35, 1.3, 3.0], to: [-.02, .88, 1.2] },
  winds: { from: [.75, 1.5, 3.6], to: [.28, .8, .9] },
  cello: { from: [.5, 1.3, 3.4], to: [1.04, .6, 1.1] },
  bow: { from: [.15, 1.0, 2.45], to: [1.02, .56, 1.2] },
  keys: { from: [-2.35, 1.75, 1.05], to: [-1.1, .74, -.25] },
  inside: { from: [-.35, 1.75, 1.75], to: [-.45, .95, -.75] },
};
const PLAN = [[0, 'cello'], [5, 'wide'], [8, 'oboe'], [15.5, 'winds'], [24, 'wide'], [32, 'keys'], [40, 'inside'], [48, 'oboe'], [55.5, 'bow'], [60, 'cello'], [64, 'horn'], [71.5, 'winds'], [80, 'wide'], [88, 'keys'], [95.5, 'wide']];
let following = true;
// Step back when the window is narrow.
const closeness = (name) => Math.min(name === 'wide' ? 3.4 : 2.5, Math.max(1, 1.45 / camera.aspect));
function jump(name) {
  controls.target.set(...SHOTS[name].to);
  camera.position.set(...SHOTS[name].from).sub(controls.target).multiplyScalar(closeness(name)).add(controls.target);
}
function direct(time, delta) {
  if (!following) return;
  const beat = music.beat(time), name = started ? PLAN.findLast(([from]) => beat >= from)[1] : 'wide';
  const shot = SHOTS[name], sway = calm ? 0 : .07;
  spot.set(...shot.to);
  const goal = new THREE.Vector3(...shot.from).sub(spot).multiplyScalar(closeness(name)).add(spot);
  goal.x += sway * Math.sin(time * .22);
  goal.y += sway * .5 * Math.sin(time * .17);
  const ease = calm ? 1 : 1 - Math.exp(-delta * 1.1);
  camera.position.lerp(goal, ease);
  controls.target.lerp(spot, ease);
}
const setFollowing = (on) => { following = on; $('follow').setAttribute('aria-pressed', on); };
controls.addEventListener('start', () => setFollowing(false));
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
    data.scenes.cello.visual = celloVisual;
    for (const name of ['piano', 'oboe', 'horn', 'cello']) place(name, new Instrument(data.scenes[name]));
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
    node.connect(gains[name], i).connect(new StereoPannerNode(context, { pan: PAN[name] })).connect(master);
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
let celloVisual;
Promise.all([loadVisual('cello'), ...['piano', 'oboe', 'horn', 'cello'].map(name => fetchText(`public/${name}.xml`))])
  .then(([visual, piano, oboe, horn, cello]) => {
    celloVisual = visual;
    physics.postMessage({ start: { piano, oboe, horn, cello } });
  })
  .catch((error) => { $('loading').textContent = `Could not load the instruments: ${error.message}`; });

// ---------------------------------------------------------------- controls
function setPlaying(on) {
  playing = on;
  $('play').classList.toggle('paused', !on);
  $('play').setAttribute('aria-label', on ? 'Pause' : 'Play');
}
$('begin').onclick = async () => {
  $('begin').disabled = true;
  try {
    await openSound(await assets);
  } catch (error) {
    console.error(error);
    $('loading').hidden = false;
    $('loading').textContent = 'Audio could not start. Reload the page and allow sound in your browser.';
    $('begin').hidden = true;
    return;
  }
  started = true;
  $('curtain').classList.add('gone');
  $('curtain').inert = true;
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
  const about = { oboe: 'breath pressure', horn: 'breath pressure', piano: 'hammer speed', cello: 'string and bow force' }[name];
  chip.title = `Mute the ${name}. It shows the ${about}.`;
  chip.innerHTML = `<i></i><b>${NAMES[name]}</b><span><output></output></span>`;
  chip.onclick = () => {
    const on = chip.getAttribute('aria-pressed') !== 'true';
    chip.setAttribute('aria-pressed', on);
    chip.title = `${on ? 'Mute' : 'Unmute'} the ${name}. It shows the ${about}.`;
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
  if (event.button !== 0) return;
  const target = started && keyUnder(event);
  controls.enabled = !target;
  if (target) press(event.pointerId, target);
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
  if (!started && following) jump('wide');
  camera.setViewOffset(w, h, 0, started ? h * .08 : 0, w, h); // Leave room for the dock.
  camera.updateProjectionMatrix();
  // Keep the haze behind the players, however far away the camera is.
  Object.assign(scene.fog, { near: 6.5 * closeness('wide'), far: 15 * closeness('wide') });
}
addEventListener('resize', fit);
fit();
jump('wide');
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
  if (started) drawRoll(time);
  direct(time, delta);
  controls.update();
  renderer.render(scene, camera);
});

// Jump to a camera view, to check it.
const view = (name) => { setFollowing(false); jump(name); };
window.concert = { SHOTS, view, get context() { return context; }, get gains() { return gains; }, get state() { return { started, playing, heard, waiting: snapshots.length, late: openSound.late, load: openSound.load, time: shown?.time, beat: music.beat(shown?.time ?? 0), expressive: music.expressive, sound: context?.state, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; }, DT };
