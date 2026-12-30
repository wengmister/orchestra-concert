// Run both performances without the native build or access to Menagerie.
import assert from 'node:assert/strict';
import { perform } from '../src/expression.js';
import { PARTS, TEMPO } from '../src/score.js';
import { DT } from '../src/players.js';
import { FRAME, RATE } from '../src/sound.js';

assert.equal(DT * RATE, FRAME, 'controls and audio frames must stay in sync');
const counts = { cello: 108, horn: 82, oboe: 188, piano: 431 };
for (const expressive of [false, true]) {
  const performance = perform(expressive);
  assert.deepEqual(Object.keys(performance.parts).sort(), Object.keys(counts));
  assert.equal(performance.pedal.length > 0, expressive);
  for (const [part, notes] of Object.entries(performance.parts)) {
    assert.equal(notes.length, counts[part], part);
    notes.forEach(({ start, end, note, voice, loud, next, swell, vibrato }, i) => {
      const [beat, span, pitch, role] = PARTS[part][i];
      const label = `${part} at beat ${beat}`;
      assert.deepEqual([note, voice], [pitch, role], label);
      assert.ok(0 <= start && start < end && end <= performance.length, label);
      assert.ok([loud, next, swell, vibrato].every(Number.isFinite), label);
      assert.ok(loud > 0 && loud <= 1, label);
      if (!expressive) {
        assert.ok(Math.abs(start - beat * 60 / TEMPO) < 1e-8, label);
        assert.ok(Math.abs(end - (beat + span) * 60 / TEMPO) < 1e-8, label);
      }
    });
  }
  console.log(`Checked all four parts with expression ${expressive ? 'on' : 'off'}`);
}
