import { library, names, title, families } from './library.js';
import { loadVisual } from '../src/visuals.js';
import { Stage } from './stage.js';
import { defaults } from './player.js';
import { panel, note } from './controls.js';
import { RATE } from '../src/sound.js';

const $ = id => document.getElementById(id);
const send = data => worker?.postMessage(data);
let worker, loadId = 0, stage, t, u, pedals, ui, sequence, pose;
let muted = false, context, output, connected, starting;
const held = new Map(), keys = new Map(), overrides = new Map();

function connect() {
  if (!output || !worker || !ui || connected === worker) return;
  const channel = new MessageChannel();
  worker.postMessage({ audio: channel.port1 }, [channel.port1]);
  output.port.postMessage(channel.port2, [channel.port2]);
  connected = worker;
}

async function listen() {
  if (muted) return;
  try {
    if (!context) {
      context = new AudioContext({ sampleRate: 48000 });
      starting = context.audioWorklet.addModule('./output.js').then(() => {
        output = new AudioWorkletNode(context, 'studio-output', { numberOfInputs: 0, outputChannelCount: [1] });
        if (!muted) output.connect(context.destination);
      });
    }
    if (context.state === 'suspended') await context.resume();
    await starting;
    connect();
  } catch (err) {
    $('tip').textContent = 'Sound unavailable. Open the demo on localhost or HTTPS in a browser with AudioWorklet support.';
    console.error(err);
  }
}

$('sound').onclick = () => {
  muted = !muted;
  $('sound').querySelector('use').setAttribute('href', muted ? '#muted' : '#speaker');
  $('sound').title = muted ? 'Enable audio' : 'Mute audio';
  $('sound').setAttribute('aria-label', $('sound').title);
  if (muted) output?.disconnect();
  else {
    output?.connect(context.destination);
    listen();
  }
};
$('help').onclick = () => $('guide').showModal();
$('count').textContent = names.length;
library($('library'), $('picker'));

function change() {
  listen();
  send({ controls: { ...u, on: u.on || !!keys.get(' ')?.breath || (t.family === 'bowed' && !!held.size),
    down: [...new Set([...u.down, ...held.keys()])], overrides: [...overrides] } });
}
function demo(on) {
  sequence = on;
  if (on && u?.draw !== undefined) {
    delete u.draw;
    change();
  }
  if (overrides.size) {
    overrides.clear();
    change();
  }
  $('demo').setAttribute('aria-pressed', on);
  $('demo').querySelector('span').textContent = on ? 'Stop phrase' : 'Play phrase';
  $('demo').querySelector('use').setAttribute('href', on ? '#stop' : '#play');
  send({ sequence });
}
function manual() { if (sequence) demo(false); }
function play(i, down) {
  if (!ui) return;
  if (sequence && (t.intervals || t.family === 'woodwind')) {
    if (down) overrides.set(i, !pose.active?.includes(i));
    else overrides.delete(i);
    change();
    return;
  }
  if (t.family === 'percussion') {
    if (down) { listen(); send({ hit: i }); }
    return;
  }
  if (down) {
    if (t.family === 'bowed') {
      delete u.draw;
      if (i !== u.index) delete u.angle;
      u.index = i;
    }
    held.set(i, performance.now());
  } else {
    // A tap must last long enough for a hammer to reach the string.
    const start = held.get(i);
    if (start === undefined) return;
    const remaining = start + (t.family === 'bowed' ? 0 : 85) - performance.now();
    if (remaining > 1) {
      setTimeout(() => { if (held.get(i) === start) play(i, false); }, remaining);
      return;
    }
    held.delete(i);
  }
  change();
}
function bindPanel() {
  keys.clear();
  held.clear();
  overrides.clear();
  u = defaults(t);
  const id = loadId;
  ui = panel($('panel'), t, u, pedals, {
    change, manual, playing: () => sequence, play: (i, down) => { if (loadId === id) play(i, down); },
  });
}

$('demo').onclick = () => {
  if (!ui) return;
  listen();
  if (!sequence && u.on) {
    u.on = false;
    ui.updateAction();
    change();
  }
  demo(!sequence);
};
$('fit').onclick = () => stage?.fit();
$('reset').onclick = () => {
  if (!ui) return;
  stage.release(true);
  demo(false);
  bindPanel();
  clearPlot();
  send({ reset: true });
  stage.fit();
};
$('labels').onclick = () => {
  $('marks').toggleAttribute('hidden');
  $('labels').setAttribute('aria-pressed', !$('marks').hasAttribute('hidden'));
};
$('prev').onclick = () => skip(-1);
$('next').onclick = () => skip(1);
function skip(delta) {
  location.hash = names[(names.indexOf($('picker').value) + delta + names.length) % names.length];
}

window.addEventListener('keydown', e => {
  if (!ui || e.ctrlKey || e.altKey || e.metaKey || $('guide').open || e.target.matches('select')) return;
  const key = e.key.toLowerCase();
  if (key === ' ' && e.target.matches('summary, a, button:not(#action)')) return;
  const i = key === ' ' ? u.index : ui.mapped.get(key);
  if (i === undefined) return;
  e.preventDefault();
  if (e.repeat || keys.has(key)) return;
  if (key === ' ') manual();
  const breath = key === ' ' && (t.intervals || t.family === 'woodwind');
  keys.set(key, { i, breath });
  if (breath) change();
  else play(i, true);
});
window.addEventListener('keyup', e => {
  const key = e.key.toLowerCase(), action = keys.get(key);
  if (!action) return;
  keys.delete(key);
  if (action.breath) change();
  else play(action.i, false);
});
window.addEventListener('blur', () => {
  stage?.release(true);
  if (!ui || (!held.size && !keys.size && !overrides.size)) return;
  held.clear();
  keys.clear();
  overrides.clear();
  change();
});

// Project touch sites into a row of clickable labels, keeping adjacent
// numbers separated even when the camera looks down the instrument.
function mark(points, width, height) {
  if (!points.length) return;
  if (points.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) return;
  const sorted = points.map(([x,y], i) => ({ x, y, i })).sort((a,b) => a.x - b.x);
  const spacing = Math.min(38, (width - 36) / points.length);
  const top = Math.max(42, Math.min(height - 18, Math.min(...points.map(p => p[1])) - Math.min(86, height * .23)));
  let previous = -Infinity;
  sorted.forEach((p, rank) => {
    const x = Math.max(18, p.x, previous + spacing);
    p.label = previous = Math.min(x, width - 18 - (points.length - 1 - rank) * spacing);
  });
  for (const { x, y, i, label } of sorted) {
    const row = $('marks').children[i];
    row.style.display = x < 0 || x > width || y < 0 || y > height ? 'none' : '';
    const [line, dot, symbol] = row.children;
    line.setAttribute('d', `M${x} ${y}L${label} ${top}`);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    symbol.setAttribute('transform', `translate(${label} ${top})`);
    symbol.classList.toggle('active', pose.active?.includes(i) || false);
  }
}

// A manual placement stays put. During a phrase the automated player
// regains the bow on release, with the score still running.
function keep(hand, targets) {
  if (sequence) return;
  if (hand.draw !== undefined) u.draw = hand.draw;
  if (hand.bridge !== undefined) u.bridge = hand.bridge;
  if (hand.angle !== undefined) {
    u.angle = hand.angle;
    const error = targets.map(angle => Math.abs(angle - hand.angle));
    u.index = error.indexOf(Math.min(...error));
  }
  ui.refreshBridge?.();
  change();
}

let idleHint;
function hint(target, state) {
  const { kind, index, pull } = target || {};
  const held = target?.id !== undefined;
  let text = idleHint;
  if (kind === 'pluck') {
    text = note(t.notes[index]) + (held ? ' · ' + (Math.abs(pull) * 1000).toFixed(1) + ' mm · Release to pluck'
      : ' · Click to pluck or drag across the string for more force');
  } else if (kind === 'move') {
    text = held ? 'Bridge distance ' + (state.bow.bridge * t.scaleM * 10).toFixed(1) + ' mm · Gap ' + state.meter.gap.toFixed(1) + ' mm'
      : 'Drag freely to bow · Scroll while holding to lift or press';
  } else if (kind === 'tilt') {
    text = held ? 'Bow tilt ' + (state.bow.angle * 180 / Math.PI).toFixed(1) + '° · ' + note(t.notes[state.last])
      : 'Drag the tip up or down to cross strings';
  } else if (kind === 'lift') {
    text = held ? 'Bow gap ' + state.meter.gap.toFixed(1) + ' mm · Force ' + state.meter.force.toFixed(2) + ' N'
      : 'Drag up to lift the hair or down to press harder';
  }
  if ($('gesture').textContent !== text) $('gesture').textContent = text;
}

function labels(buttons) {
  const bowed = t.family === 'bowed';
  idleHint = bowed ? 'Drag the bow to play · Select a note to pluck'
    : t.family === 'harp' ? 'Pick a string and pull across it · Release to pluck'
    : t.family === 'slide' ? 'Drag the handslide or hold a trigger'
    : t.family === 'rotary' ? 'Select a lever, then press Blow'
    : t.family === 'woodwind' ? 'Select keys, then press Blow'
    : buttons.length ? 'Select a valve, then press Blow'
    : t.family === 'keyboard' ? 'Press a key on the model to play' : 'Tap the playing surface to strike';
  $('gesture').textContent = idleHint;
  $('labels').hidden = !buttons.length && !bowed;
  if (!buttons.length) $('marks').removeAttribute('hidden');
  $('labels').setAttribute('aria-pressed', !$('marks').hasAttribute('hidden'));
  $('marks').innerHTML = buttons.map((_, i) =>
    `<g><path/><circle class="dot" r="3"/><g><circle r="13"/><text y="4">${i === 6 ? 'T' : i+1}</text></g></g>`).join('');
  Array.from($('marks').children).forEach((row, i) => {
    const pad = () => $('panel').querySelectorAll('.pads button')[i];
    row.onpointerdown = e => {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (!sequence) return;
      row.setPointerCapture(e.pointerId);
      play(i, true);
    };
    row.onlostpointercapture = () => { if (overrides.has(i)) play(i, false); };
    row.onclick = () => { if (!sequence) pad().click(); };
  });
}

// MuJoCo reports more often than many displays can repaint. Keep all samples
// in the rolling chart, but only draw the latest pose and waveform each frame.
let paintId = null;
function paint(id, data) {
  record(data.pose.meter.unit, data.history);
  pose = data.pose;
  latestWave = data.waveform;
  if (paintId !== null) return;
  paintId = requestAnimationFrame(() => {
    paintId = null;
    if (id !== loadId || !ui) return;
    stage.setPose(pose);
    ui.update(pose);
    plot(pose.meter);
    if (latestWave) scope(latestWave);
  });
}

const traces = [new Float32Array(900), new Float32Array(900)];
let latestWave;
let cursor = 0, traceUnit;
function clearPlot() {
  if (paintId !== null) cancelAnimationFrame(paintId);
  paintId = latestWave = null;
  traces.forEach(x => x.fill(0));
  cursor = 0;
  for (const canvas of [$('plot'), $('scope')]) canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
}
function chart(id) {
  const canvas = $(id), ctx = canvas.getContext('2d');
  const w = canvas.clientWidth * 2, h = canvas.clientHeight * 2;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.clearRect(0, 0, w, h);
  ctx.lineJoin = 'round';
  return { ctx, w, h };
}
function scope(samples) {
  const { ctx, w, h } = chart('scope');
  const n = RATE * .024;
  let start = 0, peak = 0, power = 0;
  // Trigger at a rising edge, using the first half as a search window.
  // Keep quiet tails quiet, including when the hair leaves the string.
  for (let i = 0; i < n; i++) peak = Math.max(peak, samples[i]);
  const threshold = .7 * peak;
  for (let i = 1; i <= n; i++) {
    if (samples[i-1] < threshold && samples[i] >= threshold) { start = i; break; }
  }
  let scale = .18;
  for (let i = start; i < start + n; i++) {
    scale = Math.max(scale, Math.abs(samples[i]));
    power += samples[i] ** 2;
  }
  const db = 10 * Math.log10(power / n);
  $('level').textContent = (db < -90 ? '−∞' : db.toFixed(1)) + ' dBFS';
  ctx.beginPath();
  for (let i = 0; i < n; i++) ctx.lineTo(i*w/(n-1), (.5 - .47 * samples[i+start] / scale) * h);
  ctx.strokeStyle = '#92bfff';
  ctx.lineWidth = 2.2;
  ctx.stroke();
}
function record(unit, history) {
  if (unit !== traceUnit) traces[0].fill(0);
  traceUnit = unit;
  const n = traces[0].length;
  for (let i = 0; i < history.length; i += 2) {
    traces[0][cursor] = history[i];
    traces[1][cursor] = history[i+1];
    cursor = (cursor + 1) % n;
  }
}
function plot({ name, unit, value, mount, force, gap }) {
  const joint = name.replace(/(valve|rotor|bar|key)(\d+)/, (_, type, n) =>
    type === 'key' && t.family === 'keyboard' ? 'Key ' + note(+n) : type + ' ' + (+n + 1))
    .replace(/pluck(\d+)/, (_, n) => 'String ' + note(+n)).replace(/string(\d+)_bowed_down/, (_, n) => note(t.notes[n]) + ' string');
  const bowed = force !== undefined;
  $('joint').textContent = bowed ? 'Contact force' : joint[0].toUpperCase() + joint.slice(1);
  $('travel').textContent = bowed ? force.toFixed(2) + ' N'
    : (Math.abs(value) < .0005 ? 0 : value).toFixed(Math.abs(value) < .1 ? 3 : 2) + ' ' + unit;
  $('distance').textContent = bowed ? 'Bow gap' : 'Body offset';
  $('offset').textContent = (gap ?? mount).toFixed(2) + ' mm';
  $('contact').textContent = bowed ? (force ? 'In contact' : 'Bow lifted') : '';
  $('contact').classList.toggle('touching', force > 0);
  const { ctx, w, h } = chart('plot'), n = traces[0].length;
  traces.forEach((samples, row) => {
    const floor = bowed ? (row ? 10 : .6) : .02;
    const max = Math.max(floor, Math.max(...samples), -Math.min(...samples));
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const x = k * w / (n - 1);
      const y = ((bowed ? .43 : .25) + row * .5 - (bowed ? .36 : .21) * samples[(k + cursor) % n] / max) * h;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = row ? '#79cfbc' : '#f1bd70';
    ctx.lineWidth = 2.6;
    ctx.stroke();
  });
}

let requested;
function fail(message) {
  requested = null;
  worker?.terminate();
  worker = ui = null;
  output?.port.postMessage(null);
  $('demo').disabled = true;
  $('notice').hidden = false;
  $('notice').textContent = 'Unable to load this scene. ' + message;
  console.error(message);
}
async function select() {
  const name = names.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'trumpet';
  // Several hashchange events can describe the same final location.
  if (name === requested) return;
  requested = name;
  const id = ++loadId;
  $('demo').disabled = true;
  const family = Object.keys(families).find(k => families[k].includes(name));
  const link = $('link-' + name);
  $('library').querySelector('[aria-current]')?.removeAttribute('aria-current');
  link.setAttribute('aria-current', 'true');
  link.parentElement.open = true;
  // Keep the sidebar selection visible without scrolling the page on phones.
  const rail = link.closest('aside');
  const box = link.getBoundingClientRect(), bounds = rail.getBoundingClientRect();
  if (box.bottom > bounds.bottom) rail.scrollTop += box.bottom - bounds.bottom;
  if (box.top < bounds.top) rail.scrollTop += box.top - bounds.top;
  try { sessionStorage.setItem('concert.instrument', name); } catch { /* storage is optional */ }
  $('picker').value = name;
  $('family').textContent = family + '   /   ' + String(names.indexOf(name) + 1).padStart(2, '0') + ' of ' + names.length;
  $('name').textContent = title(name);
  document.title = title(name) + ' · Instrument Studio';
  stage?.clear();
  worker?.terminate();
  output?.port.postMessage(null);
  connected = worker = ui = null;
  $('marks').replaceChildren();
  $('panel').replaceChildren();
  for (const el of ['tip', 'info', 'rate', 'joint', 'travel', 'distance', 'offset', 'contact', 'level', 'gesture']) $(el).textContent = '';
  $('notice').hidden = false;
  $('notice').textContent = 'Loading MuJoCo…';
  clearPlot();
  demo(false);
  try {
    stage ??= new Stage($('stage'), { mark, layer: $('marks'), hint, play, send, listen, keep });
    const load = async extension => {
      const response = await fetch('./' + name + '.' + extension);
      if (!response.ok) throw new Error('Missing ' + name + '.' + extension + ' (' + response.status + ')');
      return extension === 'json' ? response.json() : response.text();
    };
    const [settings, xml, visual] = await Promise.all([load('json'), load('xml'), loadVisual(name)]);
    if (id !== loadId) return;
    t = settings;
    worker = new Worker('./worker.js', { type: 'module' });
    worker.onerror = e => { if (id === loadId) fail(e.message); };
    worker.onmessage = ({ data }) => {
      if (id !== loadId) return;
      if (data.error) return fail(data.error);
      if (data.scene) {
        pose = data.pose;
        const scene = data.scene;
        scene.visual = visual;
        $('controls').scrollTop = 0;
        pedals = scene.pedals;
        labels(scene.buttons);
        try { stage.load(t, scene, pose); } catch (err) { fail(err); return; }
        $('notice').hidden = true;
        $('info').innerHTML = `${scene.coords} degrees of freedom · ${+scene.us.toFixed(2)} µs per step<br>
          <a href="./${name}.xml" download>Download MuJoCo scene (.xml) ↓</a>`;
        $('rate').textContent = t.speed === 1 ? '1× speed' : t.speed + '× motion';
        bindPanel();
        $('demo').disabled = false;
        connect();
        ui.update(pose);
        plot(pose.meter);
      } else if (ui) paint(id, data);
    };
    send({ settings, xml });
  } catch (err) { if (loadId === id) fail(err); }
}
window.addEventListener('hashchange', select);
select();
