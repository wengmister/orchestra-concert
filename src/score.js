// Canon in D by Johann Pachelbel, arranged for oboe, cello and piano.
// Notes are [start beat, length in beats, MIDI note, loudness from 0 to 1].

export const TITLE = 'Canon in D';
export const TEMPO = 58; // Quarter notes per minute.
const CYCLE = 8;

const run = (length, notes, loud) => {
  let beat = 0;
  return notes.map((entry) => {
    const [note, span] = Array.isArray(entry) ? entry : [entry, length];
    const event = [beat, span, note, loud];
    beat += span;
    return event;
  });
};

const GROUND = [50, 45, 47, 42, 43, 38, 43, 45];
const CHORDS = [[62, 66, 69], [61, 64, 69], [62, 66, 71], [61, 66, 69], [62, 67, 71], [62, 66, 69], [59, 62, 67], [61, 64, 69]];
const THEME = [78, 76, 74, 73, 71, 69, 71, 73];
const SECOND = [74, 73, 71, 69, 67, 66, 67, 64];
const EIGHTHS_A = [74, 78, 81, 79, 78, 74, 78, 76, 74, 71, 74, 69, 67, 71, 69, 67];
const EIGHTHS_B = [66, 62, 64, 73, 74, 78, 81, 69, 71, 67, 69, 66, 62, 74, [74, .75], [73, .25]];
const RUN_A = [[81, .5], 78, 79, [81, .5], 78, 79, 81, 69, 71, 73, 74, 76, 78, 79, [78, .5], 74, 76, [78, .5], 66, 67, 69, 71, 69, 67, 69, 66, 67, 69];
const RUN_B = [[67, .5], 71, 69, [67, .5], 66, 64, 66, 64, 62, 64, 66, 67, 69, 71, [67, .5], 71, 69, [71, .5], 73, 74, 69, 71, 73, 74, 76, 78, 79, 81];

const at = (cycle, events) => events.map(([beat, ...rest]) => [cycle * CYCLE + beat, ...rest]);
const lower = (notes, by) => notes.map((n) => n - by);
const chords = (loud) => CHORDS.flatMap((notes, i) => notes.map((n) => [i, .95, n, loud]));
const broken = (loud) => CHORDS.flatMap(([a, b, c], i) => [[i, .5, a, loud], [i + .25, .4, b, loud * .85], [i + .5, .45, c, loud * .9], [i + .75, .22, b, loud * .8]]);
const bass = (loud) => run(1, lower(GROUND, 0), loud).flatMap(([b, d, n, v]) => [[b, d, n, v], [b, d, n - 12, v * .9]]);

const END = 9 * CYCLE;
export const PARTS = {
  cello: [
    ...[0, 1, 2, 3, 4].flatMap((c) => at(c, run(1, GROUND, c === 0 ? .55 : .62))),
    ...at(5, run(1, lower(THEME, 12), .85)),
    ...[6, 7, 8].flatMap((c) => at(c, run(1, GROUND, .55 + .08 * (c - 5)))),
    [END, 4, 38, .75],
  ],
  oboe: [
    ...at(1, run(1, THEME, .6)),
    ...at(2, run(1, SECOND, .65)),
    ...at(3, run(.5, EIGHTHS_A, .7)),
    ...at(4, run(.5, EIGHTHS_B, .7)),
    ...at(6, run(.25, RUN_A, .75)),
    ...at(7, run(.25, RUN_B, .75)),
    ...at(8, run(1, THEME, .85)),
    [END, 4, 74, .8],
  ],
  piano: [
    ...at(0, chords(.22)),
    ...at(1, broken(.25)),
    ...at(2, [...run(1, THEME, .5), ...broken(.22)]),
    ...at(3, [...run(1, SECOND, .5), ...chords(.22)]),
    ...at(4, [...run(.5, EIGHTHS_A, .5), ...chords(.22)]),
    ...at(5, [...bass(.35), ...broken(.3)]),
    ...at(6, [...chords(.35), ...run(1, GROUND, .3)]),
    ...at(7, [...run(.25, RUN_A, .5), ...chords(.25)]),
    ...at(8, [...bass(.5), ...broken(.42), ...chords(.35)]),
    ...[38, 50, 57, 62, 66, 69, 74].map((n, i) => [END + .06 * i, 4, n, .5]),
  ],
};

// Merge notes that repeat a key while it is still down.
PARTS.piano.sort((a, b) => a[0] - b[0] || b[3] - a[3]);
PARTS.piano = PARTS.piano.filter((note, i, all) => !all.slice(0, i).some((other) => other[2] === note[2] && Math.abs(other[0] - note[0]) < .1));

export const LENGTH = END + 7;
export const seconds = (beats) => beats * 60 / TEMPO;
