// Turns the bare score into a performance: when each note falls, how loud it is,
// how it grows, and how it joins the next one.
//
// perform(false) plays the text exactly as written. perform(true) adds what a
// score leaves to the musicians. The choices below are an interpretation by rule,
// not a recording of a player.

import { CYCLE, END, LENGTH, PARTS, TEMPO } from './score.js';

const clamp = (x, low, high) => Math.min(Math.max(x, low), high);
const smooth = (x) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };

// Tempo and loudness of each eight-beat cycle: a quiet opening that gathers
// voices, two solos to catch breath, and a long rise to a broad last statement.
const PLAN = [
  { tempo: 54, loud: .38 }, // Bass line alone.
  { tempo: 56, loud: .42 }, // The oboe enters.
  { tempo: 57, loud: .48 }, // The horn answers.
  { tempo: 59, loud: .56 },
  { tempo: 60, loud: .58 },
  { tempo: 60, loud: .62 }, // Piano and horn.
  { tempo: 58, loud: .6 },
  { tempo: 54, loud: .55 }, // Cello solo.
  { tempo: 56, loud: .56 }, // Horn solo.
  { tempo: 57, loud: .68 },
  { tempo: 58, loud: .78 },
  { tempo: 57, loud: .85 },
  { tempo: 55, loud: .95 }, // Everyone, back to the opening tune.
  { tempo: 45, loud: .5 }, // Final chord.
];
// How far each voice stands out.
const PRESENCE = {
  cello: { lead: 1.35, bass: .7, answer: .7 }, horn: { lead: 1.1, answer: .85 }, oboe: { lead: 1 },
  piano: { lead: 1.2, answer: .85, bass: .56, broken: .5, chords: .45 },
};

// Blend the plan over the last two beats of a cycle instead of stepping.
function plan(key, beat) {
  const cycle = Math.min(Math.floor(beat / CYCLE), PLAN.length - 1), next = Math.min(cycle + 1, PLAN.length - 1);
  return PLAN[cycle][key] + (PLAN[next][key] - PLAN[cycle][key]) * smooth((beat - cycle * CYCLE - 6) / 2) * .6;
}

function tempo(beat) {
  const phase = beat % CYCLE;
  // Move forward through a phrase and settle at its end, most before a new section.
  let rate = plan('tempo', beat) * (.965 + .055 * Math.sin(Math.PI * Math.min(1, 1.15 * phase / CYCLE)));
  const section = [56, 72, 96].some((bar) => bar > beat && bar - beat <= 1);
  rate *= 1 - (section ? .2 : .07) * smooth(phase - 7);
  if (beat < END) rate *= 1 - .3 * smooth((beat - END + 4) / 4);
  return rate;
}

function clock(expressive) {
  const STEPS = 48, table = [0]; // Seconds at each 48th of a beat.
  for (let k = 0; k <= LENGTH * STEPS; k++) table.push(table[k] + 60 / (expressive ? tempo((k + .5) / STEPS) : TEMPO) / STEPS);
  const seconds = (beat) => {
    const x = clamp(beat * STEPS, 0, table.length - 1.001), k = Math.floor(x);
    return table[k] + (x - k) * (table[k + 1] - table[k]);
  };
  const beat = (time) => {
    let low = 0, high = table.length - 1;
    while (high - low > 1) { const middle = (low + high) >> 1; if (table[middle] <= time) low = middle; else high = middle; }
    return (low + clamp((time - table[low]) / (table[high] - table[low]), 0, 1)) / STEPS;
  };
  return { seconds, beat };
}

// Small, repeatable differences between notes, from -1 to 1.
const wobble = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return 2 * (x - Math.floor(x)) - 1; };

// Loudness of one note. The line is the average height of the melody around it.
function weigh(part, [beat, , note, voice], line) {
  const phase = beat % CYCLE;
  let loud = plan('loud', beat);
  loud += .09 * Math.sin(Math.PI * smooth(phase / 7.5)) - .04; // The phrase rises and falls.
  loud += .011 * clamp(note - line, -9, 9); // Lean into high notes.
  loud += phase === 0 ? .05 : phase === 4 ? .03 : Number.isInteger(beat) ? 0 : beat % .5 ? -.06 : -.035;
  if (note % 12 === 1) loud += .05; // The leading note wants to go on.
  loud *= part === 'cello' && beat < CYCLE ? 1 : PRESENCE[part][voice]; // The cello opens alone.
  return clamp(loud + .02 * wobble(beat, note), .06, 1);
}

// Without dynamics each player keeps to one comfortable level.
const FLAT = { cello: .7, horn: .5, oboe: .47, piano: .5 };

// Notes keep the order of the score. Times are in seconds.
export function perform(expressive) {
  const { seconds, beat } = clock(expressive), parts = {};
  for (const [part, score] of Object.entries(PARTS)) {
    const weight = (entry) => {
      const near = score.filter(([at, , , voice]) => voice === entry[3] && Math.abs(at - entry[0]) < 4);
      return weigh(part, entry, near.reduce((sum, n) => sum + n[2], 0) / near.length);
    };
    parts[part] = score.map((entry, i) => {
      const [at, span, note, voice] = entry;
      const result = { start: seconds(at), end: seconds(at + span), note, voice };
      const loud = expressive ? weight(entry) : FLAT[part];
      // next: loudness to arrive at. swell: extra in the middle of the note.
      Object.assign(result, { loud, next: loud, swell: 0, vibrato: .5, slur: false });
      if (!expressive) return result;
      if (part === 'piano') {
        // Bring the tune out a hair early and spread the chords upward.
        const chord = score.filter((n) => n[0] === at && n[3] === voice).map((n) => n[2]).sort((a, b) => a - b);
        const spread = at === END ? .085 : at % CYCLE ? .011 : .02;
        result.start += (voice === 'lead' ? -.014 : chord.indexOf(note) * spread) + .005 * wobble(at, note + 7);
        return result;
      }
      const before = score[i - 1], after = score[i + 1], length = result.end - result.start;
      const joined = after && Math.abs(after[0] - at - span) < .01;
      if (joined) result.next = weight(after);
      if (at === END) result.next = .05; // Let the last note die away.
      result.swell = length > .7 ? .1 : 0;
      result.vibrato = clamp((length - .35) / .8, 0, 1) * (.45 + .75 * loud);
      // The winds slur short groups. The cello takes a new bow for each of its long notes.
      const group = span >= 1 ? 2 : 1;
      result.slur = part !== 'cello' && Boolean(before) && Math.abs(at - before[0] - before[1]) < .01 && at % group !== 0;
      // Breathe before a new phrase, but not before D5, which cracks when it starts from silence.
      if (part !== 'cello' && joined && (at + span) % CYCLE === 0 && (part === 'horn' || after[2] !== 74)) { result.end -= .13; result.next = loud - .15; }
      return result;
    });
  }
  // Fresh pedal with every harmony, down just after the new chord sounds.
  const pedal = [];
  if (expressive) for (let b = CYCLE; b <= END; b++) pedal.push([seconds(b) + .09, seconds(b === END ? END + 5.5 : b + 1) - .015]);
  return { expressive, parts, pedal, seconds, beat, length: seconds(LENGTH) };
}
