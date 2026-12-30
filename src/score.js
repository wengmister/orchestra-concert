// Canon in D by Johann Pachelbel (1653-1706), for oboe, horn, cello and piano.
//
// Pachelbel wrote it for three violins over a bass line. Each violin plays the same
// variations, two bars after the one before. Here the oboe leads and the horn answers
// an octave lower, so that each instrument keeps a register of its own. The piano
// fills in the harmony and takes a few variations itself.
//
// The variations follow the edition by Michael Fischer v. Mollard for the Mutopia
// Project, Mutopia-2015/09/02-2047, licensed CC BY 4.0. Changed: a selection, moved
// between instruments and octaves. https://www.mutopiaproject.org
//
// Notes are [start beat, length in beats, MIDI note, voice]. The voices are lead,
// answer, bass, chords and broken. src/expression.js decides how to play them.

export const TITLE = 'Canon in D';
export const TEMPO = 58; // Quarter notes per minute.
export const CYCLE = 8; // Beats until the bass line repeats.

// Pachelbel's variations by number. A number sets the length of the notes after it, in beats. A dash is a rest.
const VARIATIONS = {
  1: '1 F#5 E5 D5 C#5 B4 A4 B4 C#5',
  2: '1 D5 C#5 B4 A4 G4 F#4 G4 E4',
  3: '.5 D4 F#4 A4 G4 F#4 D4 F#4 E4 D4 B3 D4 A4 G4 B4 A4 G4',
  4: '.5 F#4 D4 E4 C#5 D5 F#5 A5 A4 B4 G4 A4 F#4 D4 D5 .75 D5 .25 C#5',
  5: '.25 D5 C#5 D5 D4 C#4 A4 E4 F#4 D4 D5 C#5 B4 C#5 F#5 A5 B5 G5 F#5 E5 G5 F#5 E5 D5 C#5 B4 A4 G4 F#4 E4 G4 F#4 ' +
    'E4',
  6: '.25 D4 E4 F#4 G4 A4 E4 A4 G4 F#4 B4 A4 G4 A4 G4 F#4 E4 D4 B3 B4 C#5 D5 C#5 B4 A4 G4 F#4 E4 B4 A4 B4 A4 G4',
  7: '.5 F#4 F#5 1 E5 .5 - D5 1 F#5 B5 A5 B5 C#6',
  8: '.5 D6 D5 1 C#5 .5 - B4 1 D5 1.5 D5 .5 D5 D5 G5 E5 A5',
  9: '.25 A5 .125 F#5 G5 .25 A5 .125 F#5 G5 A5 A4 B4 C#5 D5 E5 F#5 G5 .25 F#5 .125 D5 E5 .25 F#5 .125 F#4 G4 A4 B4 ' +
    'A4 G4 A4 F#4 G4 A4 .25 G4 .125 B4 A4 .25 G4 .125 F#4 E4 F#4 E4 D4 E4 F#4 G4 A4 B4 .25 G4 .125 B4 A4 .25 B4 ' +
    '.125 C#5 D5 A4 B4 C#5 D5 E5 F#5 G5 A5',
  10: '.25 F#5 .125 D5 E5 .25 F#5 .125 E5 D5 E5 C#5 D5 E5 F#5 E5 D5 C#5 .25 D5 .125 B4 C#5 .25 D5 .125 D4 E4 F#4 G4 ' +
    'F#4 E4 F#4 D5 C#5 D5 .25 B4 .125 D5 C#5 .25 B4 .125 A4 G4 A4 G4 F#4 G4 A4 B4 C#5 D5 .25 B4 .125 D5 C#5 .25 ' +
    'D5 .125 C#5 B4 C#5 D5 E5 D5 C#5 D5 B4 C#5',
  19: '1.5 A4 .5 A4 1.5 D4 .5 A4 1 G4 A4 .5 G4 D4 .75 D4 .25 C#4',
  20: '.5 D4 D5 1 C#5 B4 A4 .75 D4 .25 E4 1 F#4 B4 .75 E4 .25 E4',
  24: '.5 F#4 1 F#5 .5 E5 D5 1 D6 .5 C6 1 B5 .5 D6 A5 1 B5 A5',
  25: '1 A5 .75 A4 .25 G4 1 F#4 .75 F#5 .25 E5 1.5 D5 .5 D5 1 D5 C#5',
};

const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const read = (text, voice, shift = 0) => {
  let beat = 0, length = 1;
  return text.split(' ').flatMap((word) => {
    if (Number(word)) { length = Number(word); return []; }
    const start = beat;
    beat += length;
    if (word === '-') return [];
    return [[start, length, 12 * (Number(word.at(-1)) + 1) + NAMES[word[0]] + (word[1] === '#') + shift, voice]];
  });
};
const variation = (number, voice, octaves = 0) => read(VARIATIONS[number], voice, 12 * octaves);

const GROUND = [50, 45, 47, 42, 43, 38, 43, 45];
const HARMONY = [[62, 66, 69], [61, 64, 69], [62, 66, 71], [61, 66, 69], [62, 67, 71], [62, 66, 69], [59, 62, 67], [61, 64, 69]];
const ground = (octaves = 0) => GROUND.map((note, i) => [i, 1, note + 12 * octaves, 'bass']);
const chords = () => HARMONY.flatMap((notes, i) => notes.map((note) => [i, .95, note, 'chords']));
// The low note on the beat, the other two after it.
const rocking = () => HARMONY.flatMap(([a, b, c], i) => [[i, .5, a, 'broken'], [i + .5, .45, b, 'broken'], [i + .5, .45, c, 'broken']]);
const flowing = () => HARMONY.flatMap(([a, b, c], i) => [a, b, c, b].map((note, k) => [i + k / 4, k % 2 ? .24 : .45, note, 'broken']));

// One row for each time the bass line comes round.
const FORM = [
  { cello: ground(), piano: chords() },
  { cello: ground(), piano: rocking(), oboe: variation(1, 'lead') },
  { cello: ground(), piano: rocking(), oboe: variation(2, 'lead'), horn: variation(1, 'answer', -1) },
  { cello: ground(), piano: chords(), oboe: variation(3, 'lead', 1), horn: variation(2, 'answer', -1) },
  { cello: ground(), piano: rocking(), oboe: variation(4, 'lead') },
  { cello: ground(), piano: [...variation(5, 'lead', 1), ...chords()], horn: variation(4, 'answer', -1) },
  { cello: ground(), piano: [...variation(6, 'answer'), ...ground(-1)], oboe: variation(7, 'lead') },
  { cello: variation(20, 'lead', -1), piano: [...ground(), ...ground(-1), ...flowing()] },
  { cello: ground(), piano: rocking(), horn: variation(19, 'lead') },
  { cello: ground(), piano: chords(), oboe: variation(9, 'lead'), horn: variation(7, 'answer', -1) },
  { cello: ground(), piano: [...ground(-1), ...chords()], oboe: variation(10, 'lead'), horn: variation(8, 'answer', -1) },
  { cello: ground(), piano: [...ground(-1), ...rocking()], oboe: variation(25, 'lead'), horn: variation(24, 'answer', -1) },
  { cello: ground(), piano: [...ground(), ...ground(-1), ...flowing()], oboe: variation(1, 'lead'), horn: variation(2, 'answer', -1) },
];

export const END = FORM.length * CYCLE;
export const LENGTH = END + 7;
const LAST = { cello: [38], horn: [57], oboe: [74], piano: [38, 50, 57, 62, 66, 69, 74] };
const gather = (part) => [
  ...FORM.flatMap((row, i) => (row[part] ?? []).map(([beat, ...rest]) => [i * CYCLE + beat, ...rest])),
  ...LAST[part].map((note) => [END, 4, note, part === 'piano' ? 'chords' : part === 'oboe' ? 'lead' : 'answer']),
];

export const PARTS = { cello: gather('cello'), horn: gather('horn'), oboe: gather('oboe'), piano: gather('piano') };

// D5 on the oboe cracks when it starts from silence, so it comes in early instead of after a rest.
PARTS.oboe.forEach((note, i, all) => {
  const gap = i ? note[0] - all[i - 1][0] - all[i - 1][1] : 0;
  if (note[2] === 74 && gap > 0 && gap < 1) { note[0] -= gap; note[1] += gap; }
});

// Two voices of the piano cannot press the same key. The melody keeps it.
const RANK = { lead: 0, answer: 1, bass: 2, broken: 3, chords: 4 };
PARTS.piano.sort((a, b) => a[0] - b[0] || RANK[a[3]] - RANK[b[3]]);
PARTS.piano = PARTS.piano.filter((note, i, all) => !all.some((other, k) => k !== i && other[2] === note[2]
  && (Math.abs(other[0] - note[0]) < .01 ? k < i : RANK[other[3]] < RANK[note[3]] && Math.abs(other[0] - note[0]) < .5)));
