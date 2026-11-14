import { useEffect, useRef, useState } from 'react';
import { TableAudio, type AudioSettings } from '@/audio/player';
import { currentPlayer, playerKey } from '@/game/profiles';
import { useTable } from './store';
const defaults: AudioSettings = { music: .45, effects: .65, muted: false };
function readSettings(): AudioSettings {
  try {
    const data = JSON.parse(localStorage.getItem(playerKey('command-table-audio', currentPlayer())) ?? '{}');
    const level = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
    return { music: level(data.music, defaults.music), effects: level(data.effects, defaults.effects), muted: data.muted === true };
  } catch { return defaults; }
}
export function AudioBar() {
  const [settings, setSettings] = useState(readSettings);
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const audio = useRef<TableAudio | null>(null);
  const latest = useRef(settings); latest.current = settings;
  const ducked = useRef(false);
  useEffect(() => {
    audio.current?.set(settings, ducked.current);
    try { localStorage.setItem(playerKey('command-table-audio', currentPlayer()), JSON.stringify(settings)); }
    catch { setError('Audio preferences could not be saved on this device.'); }
  }, [settings]);
  useEffect(() => {
    const unsubscribe = useTable.subscribe((state, previous) => {
      const next = state.game, old = previous.game;
      if (!audio.current || ducked.current || !next || !old || next === old || next.seed !== old.seed || next.seq <= old.seq) return;
      if (next.lastError) audio.current.cue('error');
      else if (next.winner && !old.winner) audio.current.cue('win');
      else if (next.seats.some((s, i) => s.life < old.seats[i].life)) audio.current.cue('damage');
      else if (next.seats.some((s, i) => s.life > old.seats[i].life)) audio.current.cue('heal');
      else if (next.active !== old.active || next.turn !== old.turn) audio.current.cue('turn');
      else if (next.stack.length > old.stack.length || next.seats.some((s, i) => s.battlefield.length > old.seats[i].battlefield.length)) audio.current.cue('card');
    });
    const duck = (event: Event) => { ducked.current = (event as CustomEvent<boolean>).detail; audio.current?.set(latest.current, ducked.current); };
    const visibility = () => { const a = audio.current; if (a) void (document.hidden ? a.suspend() : a.resume()).catch(() => setError('Playback paused. Tap Enable audio to resume.')); };
    window.addEventListener('command-table-listening', duck); document.addEventListener('visibilitychange', visibility);
    return () => { unsubscribe(); window.removeEventListener('command-table-listening', duck); document.removeEventListener('visibilitychange', visibility); void audio.current?.close(); audio.current = null; };
  }, []);
  async function enable() {
    setBusy(true); setError('');
    try { audio.current ??= new TableAudio(); await audio.current.start(settings); setEnabled(true); }
    catch { setError('Audio could not start. Check browser sound permissions and try Enable audio again.'); setEnabled(false); }
    finally { setBusy(false); }
  }
  return <section aria-label="Table audio" className="mx-auto w-full max-w-lg px-4 py-2 text-sm lg:max-w-5xl">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy} className="min-h-11 rounded-xl border border-brass px-3 text-brass disabled:opacity-40" onClick={() => enabled && !error ? setSettings(s => ({ ...s, muted: !s.muted })) : void enable()}>{busy ? 'Preparing music…' : !enabled || error ? 'Enable audio' : settings.muted ? 'Unmute audio' : 'Mute audio'}</button>
      <details className="rounded-xl border border-line px-3"><summary className="min-h-11 cursor-pointer py-3 text-mute">Tavern lo-fi · audio settings</summary><div className="flex flex-col gap-3 pb-3">
        <label className="flex flex-wrap items-center gap-3">Music <input aria-label="Music volume" className="min-h-11 accent-brass" type="range" min="0" max="100" value={Math.round(settings.music * 100)} onChange={e => setSettings(s => ({ ...s, music: Number(e.target.value) / 100 }))} />{Math.round(settings.music * 100)}%</label>
        <label className="flex flex-wrap items-center gap-3">Game sounds <input aria-label="Game sounds volume" className="min-h-11 accent-brass" type="range" min="0" max="100" value={Math.round(settings.effects * 100)} onChange={e => setSettings(s => ({ ...s, effects: Number(e.target.value) / 100 }))} />{Math.round(settings.effects * 100)}%</label>
        <button type="button" disabled={!enabled} className="min-h-11 rounded-xl border border-line px-3 disabled:opacity-40" onClick={() => audio.current?.cue('turn')}>Test chime</button>
        <p className="max-w-sm text-xs text-mute">Original lute-like plucks, soft flute and a slow beat. Works offline. Music quiets while the microphone listens. Set either slider to zero to silence it.</p>
      </div></details>
    </div>{error && <p role="alert" className="mt-2 text-blood">{error}</p>}
  </section>;
}
