import { MIN_BRIDGE, MAX_BRIDGE } from './player.js';

// All controls use the units displayed in the panel. The player converts to SI.
export const note = n => ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n % 12] + (Math.floor(n / 12) - 1);
const directions = {
  trumpet: 'Select valve 3 and press Blow. Extend the third-valve slide to lower the pitch. Release valve 3 to hear the difference.',
  tuba: 'Try the fourth piston alone, then combine it with the first. Reduce finger force to hear a partial press.',
  french_horn: 'The fourth lever switches to the shorter side of the horn. Tune the lips to find another harmonic.',
  slide: 'Grab the handslide on the model as the phrase plays. Hold a trigger to lengthen the tube further.',
  woodwind: 'Close the front keys in order from 1 to 6. Use T for the thumb key. Reduce key load to let air escape.',
  bowed: 'Drag Move for a stroke, Lift to change pressure or Tilt to cross strings. During a phrase, release the bow to let the player continue.',
  keyboard: 'Press a key on the model or hold a note below. Try a lighter touch. A hammer that falls short stays silent.',
  harp: 'Point at a string to see its note. Click for a light pluck, or drag farther across it and release for a stronger attack. Pedals move without retuning the strings.',
  percussion: 'Strike again while the surface is ringing. Increase damping to shorten the sound.',
};

export function panel(el, t, u, pedals, handlers) {
  el.replaceChildren();
  const { name, family, notes } = t;
  const percussive = family === 'percussion', pitched = notes?.length > 0;
  let refreshBridge;
  const mapped = new Map(), pads = [], updates = [];
  const action = document.createElement('button');
  action.id = 'action';
  el.append(action);
  const label = { harp: 'Pluck string', keyboard: 'Press key', bowed: 'Hold to bow', percussion: 'Strike' }[family] || 'Blow';
  const updateAction = () => {
    const text = pitched && family !== 'bowed' ? label + ' · ' + note(notes[u.index]) : label;
    action.innerHTML = `<span>${u.on ? 'Stop' : text}</span> <kbd>Space</kbd>`;
    action.setAttribute('aria-pressed', u.on);
  };
  updateAction();
  updates.push(updateAction);
  if (!pitched && percussive) action.onclick = () => handlers.play(0, true);
  else if (pitched) hold(action, () => {
    if (family === 'bowed') handlers.manual();
    return u.index;
  });
  else action.onclick = () => {
    handlers.manual();
    u.on = !u.on;
    updateAction();
    handlers.change();
  };

  function hold(button, getIndex) {
    let held = null;
    button.onpointerdown = e => {
      if (e.button !== 0 || held !== null) return;
      button.setPointerCapture(e.pointerId);
      held = getIndex();
      handlers.play(held, true);
    };
    button.onlostpointercapture = button.onpointercancel = button.onpointerup = () => {
      if (held !== null) handlers.play(held, false);
      held = null;
    };
    button.onclick = e => {
      if (e.detail) return;
      const i = getIndex();
      handlers.play(i, true);
      setTimeout(() => handlers.play(i, false), 180);
    };
  }

  function slider(key, text, min, max, step, units, display = x => String(x)) {
    const label = document.createElement('label');
    label.className = 'param';
    label.innerHTML = `<span class="row"><span>${text}</span><output></output></span>
      <input type="range" aria-label="${text}" min="${min}" max="${max}" step="${step}">`;
    const input = label.querySelector('input');
    const refresh = () => {
      input.value = u[key];
      input.style.setProperty('--fill', (u[key] - min) * 100 / (max - min) + '%');
      const value = display(u[key]) + units;
      label.querySelector('output').textContent = value;
      input.setAttribute('aria-valuetext', value);
    };
    if (key === 'bridge') refreshBridge = refresh;
    input.oninput = () => {
      u[key] = input.valueAsNumber;
      if (key === 'index') updates.forEach(fn => fn());
      refresh();
      handlers.change();
    };
    refresh();
    el.append(label);
  }

  function group(title, labels, type) {
    const div = document.createElement('div');
    div.className = 'unit';
    div.innerHTML = `<div class="caption">${title}</div><div class="pads${labels.length > 5 ? ' dense' : ''}"></div>`;
    const row = div.lastChild;
    labels.forEach((text, i) => {
      const button = document.createElement('button');
      button.textContent = text;
      row.append(button);
      if (type === 'notes') {
        hold(button, () => Number(button.dataset.index));
        updates.push(() => {
          const idx = Math.min(u.index, notes.length - labels.length) + i;
          button.dataset.index = idx;
          button.textContent = note(notes[idx]);
          button.title = 'Hold ' + text.toUpperCase();
          mapped.set(text, idx);
        });
      } else if (type === 'pedals') {
        button.setAttribute('aria-pressed', false);
        button.onclick = () => {
          const id = pedals[i];
          u.pedals = u.pedals.includes(id) ? u.pedals.filter(n => n !== id) : [...u.pedals, id];
          button.setAttribute('aria-pressed', u.pedals.includes(id));
          handlers.change();
        };
        return;
      } else {
        mapped.set(String(i + 1), i);
        button.dataset.index = i;
        if (type === 'toggle') {
          button.onpointerdown = e => {
            if (e.button !== 0 || !handlers.playing()) return;
            button.setPointerCapture(e.pointerId);
            handlers.play(i, true);
          };
          button.onlostpointercapture = () => { if (handlers.playing()) handlers.play(i, false); };
        }
        button.onclick = e => {
          if (type === 'strings') {
            delete u.angle;
            u.index = i;
          } else if (handlers.playing()) {
            if (!e.detail) {
              handlers.play(i, true);
              setTimeout(() => handlers.play(i, false), 240);
            }
            return;
          } else u.down = u.down.includes(i) ? u.down.filter(n => n !== i) : [...u.down, i];
          handlers.change();
        };
      }
      pads.push(button);
    });
    el.append(div);
  }

  if (t.intervals || family === 'woodwind') {
    const kind = { piston: 'Piston valves', rotary: 'Rotary levers', slide: 'Triggers', woodwind: 'Keys' }[family];
    const buttons = (t.intervals || t.limits).map((_, i) => i === 6 ? 'T' : String(i + 1));
    group(kind, buttons, 'toggle');
    if (!t.intervals) mapped.set('t', 6);
    slider('pressure', 'Breath pressure', 0, t.scale ? 2*t.scale : 10000, 5, ' Pa');
    if (t.lip) slider('lip', 'Lip resonance', Math.round(.5*t.lip), Math.round(2.5*t.lip), 1, ' Hz');
    if (t.kind === 0) slider('jet', 'Air jet delay', 0, 2, .01, '', x => x ? x + ' ms' : 'Auto');
    if (t.slide) slider('slide', family === 'slide' ? 'Handslide' : 'Third-valve slide', 0, t.slide * 1000, 1, ' mm');
    if (t.intervals) slider('force', 'Finger force', 0, 9, .1, ' N');
    else slider('force', 'Key load', 0, 120, 1, '%');
  } else if (family === 'bowed') {
    group('String', notes.map(note), 'strings');
    slider('speed', 'Bow speed', 0, .6, .01, ' m/s');
    slider('weight', 'Bow force', 0, 2, .01, ' N');
    slider('bridge', 'Distance from bridge', MIN_BRIDGE, MAX_BRIDGE, .1, '%', x => x.toFixed(1));
    slider('stop', 'Finger stop', 0, 12, 1, '', x => x ? '+' + x + ' semitones' : 'Open');
    slider('finger', 'Finger force', 0, 5, .1, ' N');
  } else {
    if (pitched) {
      slider('index', { harp: 'String', keyboard: 'Key', percussion: 'Bar' }[family], 0, notes.length - 1, 1, '', i => note(notes[i]));
      group('Notes · A S D F G H J K', [...'asdfghjk'], 'notes');
    }
    if (percussive) {
      slider('impulse', 'Strike impulse', 2, 65, 1, ' mN·s');
      slider('mute', 'Damping force', 0, 4, .1, ' N');
    } else if (family === 'harp') slider('pull', 'String pull', .1, 6, .1, ' mm');
    else slider('force', 'Finger force', .1, 9, .1, ' N');
    if (pedals.length) group('Pedals', pedals.map(n => n.slice(6)), 'pedals');
  }
  updates.forEach(fn => fn());
  const tip = directions[name] || directions[family];
  document.getElementById('tip').textContent = tip +
    (family === 'keyboard' ? (name === 'piano' ? ' Only sustain affects the sound.' : ' The soft pedal moves mechanically only.') : '');
  return {
    mapped, updateAction, refreshBridge,
    update(pose) {
      for (const b of pads) {
        const i = Number(b.dataset.index);
        const lit = family === 'bowed' ? pose.last === i : pose.active?.includes(i) || false;
        b.setAttribute('aria-pressed', lit);
      }
      action.classList.toggle('active', !!pose.on || !!((pitched || percussive) && pose.active?.includes(u.index)));
    },
  };
}
