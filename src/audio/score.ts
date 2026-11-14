/** Original 8-bar D-Dorian tavern sketch, 74 BPM. No samples or network assets. */
export const TEMPO = 74;
export const BARS = 8;
export const DURATION = BARS * 4 * 60 / TEMPO;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
export function renderTavern(sampleRate = 22050): [Float32Array, Float32Array] {
  const length = Math.round(DURATION * sampleRate);
  const left = new Float32Array(length), right = new Float32Array(length);
  let seed = 271828;
  const noise = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2147483648 - 1; };
  function note(beat: number, midi: number, seconds: number, amp: number, pan: number, kind: 'lute' | 'flute' | 'bass') {
    const start = Math.round(beat * 60 / TEMPO * sampleRate), freq = hz(midi);
    for (let i = 0; i < seconds * sampleRate; i++) {
      const t = i / sampleRate, phase = 2 * Math.PI * freq * t;
      const attack = Math.min(t / (kind === 'flute' ? .1 : .007), 1);
      const release = Math.min((seconds - t) / .12, 1);
      const envelope = attack * Math.max(0, release) * Math.exp(-t * (kind === 'lute' ? 3.8 : kind === 'bass' ? 1.6 : .65));
      const tone = kind === 'lute' ? (Math.sin(phase) + .42 * Math.sin(phase * 2.002) + .19 * Math.sin(phase * 3)) / 1.61
        : kind === 'flute' ? .87 * Math.sin(phase + .018 * Math.sin(t * 31)) + .08 * Math.sin(phase * 2) + .025 * noise()
        : Math.sin(phase) * .9 + Math.sin(phase * 2) * .1;
      const value = tone * envelope * amp, at = (start + i) % length;
      left[at] += value * Math.sqrt((1 - pan) / 2); right[at] += value * Math.sqrt((1 + pan) / 2);
    }
  }
  const chords = [[50,57,60,64], [48,55,60,64], [43,55,59,62], [50,57,60,64], [53,57,60,65], [48,55,60,64], [43,55,59,62], [50,57,60,64]];
  const melody = [[74,76,77,81], [79,76,72,0], [74,71,67,69], [74,0,72,69], [77,81,79,77], [76,72,74,0], [71,74,76,79], [77,76,74,0]];
  for (let bar = 0; bar < BARS; bar++) {
    const chord = chords[bar];
    note(bar * 4, chord[0] - 12, 2.8, .14, 0, 'bass');
    for (let step = 0; step < 8; step++) {
      const swing = step % 2 ? .07 : 0;
      note(bar * 4 + step / 2 + swing, chord[[1,2,3,2,1,3,2,3][step]], 1.5, step % 2 ? .095 : .12, -.35, 'lute');
    }
    for (let step = 0; step < 4; step++) if (melody[bar][step]) note(bar * 4 + step + .08, melody[bar][step], .92, .075, .28, 'flute');
    for (let beat = 0; beat < 4; beat++) {
      const start = Math.round((bar * 4 + beat + (beat % 2 ? .04 : 0)) * 60 / TEMPO * sampleRate);
      for (let i = 0; i < sampleRate * .18; i++) {
        const t = i / sampleRate;
        const value = beat % 2 ? noise() * Math.exp(-t * 45) * .035 : Math.sin(2 * Math.PI * (52 * t + 28 * .025 * (1 - Math.exp(-t / .025)))) * Math.exp(-t * 22) * .11;
        const at = (start + i) % length; left[at] += value; right[at] += value;
      }
    }
  }
  // Circular short room echoes preserve note tails across the loop seam.
  const dryL = left.slice(), dryR = right.slice();
  for (let i = 0; i < length; i++) {
    for (const [seconds, level] of [[.17,.15],[.29,.09],[.43,.05]]) {
      const at = (i - Math.round(seconds * sampleRate) + length) % length;
      left[i] += dryR[at] * level; right[i] += dryL[at] * level;
    }
  }
  return [left, right];
}
export type SoundCue = 'card' | 'turn' | 'damage' | 'heal' | 'win' | 'error';
export function cueNotes(cue: SoundCue): number[] {
  return ({ card: [62,69], turn: [62,65,69], damage: [43,38], heal: [69,74], win: [62,65,69,74], error: [50,49] })[cue];
}
