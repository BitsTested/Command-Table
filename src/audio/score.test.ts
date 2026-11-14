import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderTavern, DURATION, cueNotes } from './score.ts';
test('original loop is finite stereo audio with headroom and continuous seam', () => {
  const sampleRate = 22050;
  const channels = renderTavern(sampleRate);
  assert.equal(channels[0].length, Math.round(DURATION * sampleRate));
  let difference = 0;
  for (const channel of channels) {
    let energy = 0, peak = 0;
    for (const value of channel) { assert.ok(Number.isFinite(value)); peak = Math.max(peak, Math.abs(value)); energy += value * value; }
    assert.ok(peak < .9 && peak > .05, `peak ${peak}`);
    assert.ok(energy / channel.length > .00001);
    assert.ok(Math.abs(channel[0] - channel.at(-1)!) < .02, 'loop seam discontinuity');
  }
  for (let i = 0; i < channels[0].length; i++) difference += Math.abs(channels[0][i] - channels[1][i]);
  assert.ok(difference > 1, 'stereo channels should differ');
});
test('all event cues have short bounded scores', () => {
  for (const kind of ['card','turn','damage','heal','win','error'] as const) {
    const notes = cueNotes(kind); assert.ok(notes.length > 0 && notes.length <= 4);
    assert.ok(notes.every(n => n >= 30 && n <= 90));
  }
});
