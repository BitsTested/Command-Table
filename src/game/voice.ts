import { apply, playableCards, type PlayerAction } from './engine.ts';
import { isCreature, isInstantSpeed, isLand } from './card.ts';
import type { CardInstance, GameState } from './types.ts';

export type VoiceProposal = { label: string; action: PlayerAction } | { label: string; sheet: 'attack' | 'block' } | { label: string; card: CardInstance };
export interface VoiceResult { message: string; proposals: VoiceProposal[] }
export function normalizeSpeech(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
export function matchSpokenCards(text: string, cards: CardInstance[]): CardInstance[] {
  const query = normalizeSpeech(text);
  if (!query || query.length > 120) return [];
  const unique = [...new Map(cards.map(c => [c.printing.name, c])).values()];
  const scored = unique.map(card => {
    const name = normalizeSpeech(card.printing.name);
    const short = normalizeSpeech(card.printing.name.split(',')[0]);
    const score = Math.min(...[name, short].map(n => distance(query, n) / Math.max(query.length, n.length)));
    return { card, score };
  }).sort((a, b) => a.score - b.score);
  const exact = scored.filter(x => x.score === 0);
  if (exact.length) return exact.map(x => x.card);
  return scored.filter(x => x.score <= 0.3 && x.score <= (scored[0]?.score ?? 0) + 0.12).slice(0, 4).map(x => x.card);
}
const numbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, twenty: 20 };
export function interpretVoice(text: string, game: GameState): VoiceResult {
  const no = (message: string): VoiceResult => ({ message, proposals: [] });
  if (game.winner) return no('This game is over.');
  const index = game.seats.findIndex(s => s.kind === 'human');
  const you = game.seats[index];
  if (!you || you.eliminated) return no('No active human player.');
  const phrase = normalizeSpeech(text).replace(/^please /, '').replace(/^i /, '');
  if (!phrase || phrase.length > 200) return no('Say one short command at a time.');
  if (/\b(no|not|dont|never|cancel|then|targeting)\b/.test(phrase) || /\band (?:i |then |play |cast |end |gain |lose |attack |pass )/.test(phrase)) return no('Use one positive action at a time. Choose targets on the next screen.');
  const actionProposal = (label: string, action: PlayerAction): VoiceResult => {
    const result = apply(game, action);
    return result.lastError ? no(result.lastError) : { message: 'Review before applying.', proposals: [{ label, action }] };
  };
  const life = phrase.match(/^(gain|lose|lost|take) (\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty) (life|damage)$/);
  if (life) {
    const amount = numbers[life[2]] ?? Number(life[2]);
    if (amount < 1 || amount > 100 || (life[1] === 'gain' && life[3] === 'damage')) return no('Use gain or lose 1–100 life.');
    const delta = life[1] === 'gain' ? amount : -amount;
    return actionProposal(`${delta > 0 ? 'Gain' : 'Lose'} ${amount} life: ${you.life} → ${you.life + delta}`, { type: 'life', seatId: you.id, delta });
  }
  if (game.prompt?.seat !== index) return no('Wait for your action or response window. Life adjustments are still available.');
  if (/^(pass|pass priority|no response)$/.test(phrase)) return actionProposal('Pass priority', { type: 'pass' });
  if (/^(end turn|end my turn|pass turn|pass my turn)$/.test(phrase)) return actionProposal('End your turn', { type: 'endTurn' });
  if (/^(combat|go to combat|move to combat|begin combat)$/.test(phrase)) return actionProposal('Go to combat', { type: 'toCombat' });
  if (/^(attack|declare attackers|block|declare blockers)$/.test(phrase)) {
    const attack = phrase.includes('attack');
    if (game.prompt?.type !== (attack ? 'attackers' : 'blockers')) return no(`You are not choosing ${attack ? 'attackers' : 'blockers'} now.`);
    return { message: 'Choose creatures and targets on the next screen.', proposals: [{ label: attack ? 'Choose attackers' : 'Choose blockers', sheet: attack ? 'attack' : 'block' }] };
  }
  const play = phrase.match(/^(?:play|cast|played|casting) (.+)$/);
  if (!play) return no('Try “cast Sol Ring”, “go to combat”, “end turn”, “pass”, or “lose two life”. One action at a time.');
  if (!['action', 'respond'].includes(game.prompt.type)) return no('Use the current combat selection first.');
  const pool = playableCards(game, index).filter(c => game.prompt?.type !== 'respond' || isInstantSpeed(c.printing));
  const cards = matchSpokenCards(play[1], pool);
  if (!cards.length) return no('No close match in your available deck cards. Edit the transcript or use Play a card.');
  return { message: cards.length > 1 ? 'Several cards could match. Choose the one you meant.' : 'Check the card name before continuing.', proposals: cards.map(card => ({ label: `${isLand(card.printing) && !isCreature(card.printing) ? 'Play' : 'Cast'} ${card.printing.name}`, card })) };
}
