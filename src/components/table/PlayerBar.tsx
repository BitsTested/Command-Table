import { useState } from 'react';
import { currentPlayer, addPlayer, profiles } from '@/game/profiles';
import { useTable } from './store';

export function PlayerBar() {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const game = useTable(s => s.game);
  const setView = useTable(s => s.setView);
  const list = profiles();
  function select(id: string) {
    try {
      localStorage.setItem('command-table-player', id);
      window.location.reload();
    } catch { setError('Could not switch players. Check available device storage.'); }
  }
  return <section className="mx-auto w-full max-w-lg border-b border-line px-4 py-3 lg:max-w-5xl" aria-label="Player profile">
    <div className="flex flex-wrap items-center gap-2">
      <label className="text-sm text-mute">Player
        <select className="ml-2 min-h-11 rounded-xl border border-line bg-ink px-3 text-parchment" value={currentPlayer()} onChange={e => select(e.target.value)}>
          {list.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {game && <button className="min-h-11 rounded-xl border border-line px-3 text-sm" onClick={() => setView('table')}>Resume saved game</button>}
    </div>
    <details className="mt-2 text-sm text-mute"><summary className="cursor-pointer py-2">Add player</summary>
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); try { select(addPlayer(name).id); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not add player.'); } }}>
        <input aria-label="New player name" maxLength={40} value={name} onChange={e => setName(e.target.value)} className="min-h-11 rounded-xl border border-line bg-ink px-3" placeholder="Player name" />
        <button className="min-h-11 rounded-xl bg-brass px-3 text-ink" disabled={!name.trim()}>Create player</button>
      </form>
      <p className="mt-2">Each player has separate decks and one automatically saved game on this device. Profiles are not password protected.</p>
    </details>
    {error && <p role="alert" className="mt-2 text-blood">{error}</p>}
  </section>;
}
