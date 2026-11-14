export interface PlayerProfile { id: string; name: string }
const PROFILES = 'command-table-profiles';
const ACTIVE = 'command-table-player';
export const DEFAULT_PLAYER = { id: 'default', name: 'Player 1' };
export function profiles(storage: Pick<Storage, 'getItem'> = localStorage): PlayerProfile[] {
  const raw = storage.getItem(PROFILES);
  if (!raw) return [DEFAULT_PLAYER];
  const data: unknown = JSON.parse(raw);
  if (!Array.isArray(data) || !data.length || !data.every(p => typeof p.id === 'string' && typeof p.name === 'string')) {
    throw new Error('Player profiles could not be read. Your saved data has not been changed.');
  }
  return data;
}
export function activePlayer(storage: Pick<Storage, 'getItem'> = localStorage): string {
  const id = storage.getItem(ACTIVE);
  return profiles(storage).some(p => p.id === id) ? id! : 'default';
}
export function playerKey(base: string, id: string): string {
  // Existing saves belong to Player 1, without copying or deleting anything.
  return id === 'default' ? base : `${base}:player:${id}`;
}
export function addPlayer(name: string, storage: Storage = localStorage): PlayerProfile {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 40) throw new Error('Use a player name between 1 and 40 characters.');
  const list = profiles(storage);
  if (list.some(p => p.name.toLowerCase() === trimmed.toLowerCase())) throw new Error('That player name already exists.');
  const player = { id: crypto.randomUUID(), name: trimmed };
  storage.setItem(PROFILES, JSON.stringify([...list, player]));
  return player;
}

let sessionPlayer: string | undefined;
export function currentPlayer(): string {
  return sessionPlayer ??= activePlayer();
}
