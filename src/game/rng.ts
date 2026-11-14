/** Mulberry32. `rng` on the game state is the whole PRNG — keep it serializable. */
export function nextRng(seed: number): { roll: number; next: number } {
  let state = seed + 0x6d2b79f5;
  state = Math.imul(state ^ (state >>> 15), state | 1);
  state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
  const next = state ^ (state >>> 14);
  return { roll: (next >>> 0) / 4294967296, next: next >>> 0 };
}

export function shuffle<T>(items: T[], seed: number): { items: T[]; next: number } {
  const copy = items.slice();
  let rng = seed;
  for (let index = copy.length - 1; index > 0; index--) {
    const rolled = nextRng(rng);
    rng = rolled.next;
    const swap = Math.floor(rolled.roll * (index + 1));
    const current = copy[index];
    copy[index] = copy[swap];
    copy[swap] = current;
  }
  return { items: copy, next: rng };
}
