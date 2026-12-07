import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { interpretVoice, type VoiceResult, type VoiceProposal } from '@/game/voice';
import { apply } from '@/game/engine';
import { useTable } from './store';
import type { CardInstance, GameState } from '@/game/types';

interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
export function VoicePanel({ game, onClose, onCard, onSheet }: { game: GameState; onClose: () => void; onCard: (card: CardInstance) => void; onSheet: (sheet: 'attack' | 'block') => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState<{ game: GameState; result: VoiceResult } | null>(null);
  const recognition = useRef<Recognition | null>(null);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('command-table-listening', { detail: listening }));
    return () => { window.dispatchEvent(new CustomEvent('command-table-listening', { detail: false })); };
  }, [listening]);
  const Speech = (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition;
  useEffect(() => () => {
    const rec = recognition.current;
    if (rec) { rec.onresult = null; rec.onerror = null; rec.onend = null; rec.abort(); }
  }, []);
  function listen() {
    if (!Speech) return;
    if (!navigator.onLine) { setError('Browser dictation may require internet. Type your command or use your keyboard’s offline dictation if available.'); return; }
    setError(''); setReview(null);
    const rec = new Speech(); recognition.current = rec;
    rec.lang = 'en-US'; rec.continuous = false; rec.interimResults = false;
    rec.onresult = event => { setText(Array.from(event.results).map(result => result[0].transcript).join(' ')); setReview(null); };
    rec.onerror = event => { setError(event.error === 'not-allowed' ? 'Microphone access was denied. Allow it in browser settings, or type below.' : `Dictation stopped (${event.error}). Retry or type below.`); setListening(false); };
    rec.onend = () => setListening(false);
    try { setListening(true); rec.start(); } catch { setListening(false); setError('Could not start dictation. Retry or type below.'); }
  }
  function confirm(proposal: VoiceProposal) {
    if (!review || useTable.getState().game !== review.game) { setReview(null); setError('The table changed. Interpret your command again.'); return; }
    if ('card' in proposal) { onCard(proposal.card); return; }
    if ('sheet' in proposal) { onSheet(proposal.sheet); return; }
    const checked = apply(review.game, proposal.action);
    if (checked.lastError) { setError(checked.lastError); return; }
    useTable.getState().act(proposal.action); onClose();
  }
  return <dialog ref={dialog} onCancel={e => { e.preventDefault(); onClose(); }} aria-labelledby="voice-title" className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto border-0 bg-felt p-4 text-parchment">
    <div className="mx-auto max-w-lg">
      <div className="flex items-center justify-between gap-3"><h2 id="voice-title" className="font-display text-3xl">Speak your play</h2><button autoFocus className="min-h-11 rounded-xl border border-line px-4" data-pad-back onClick={onClose}>Close</button></div>
      <p className="mt-4 text-sm text-mute">One action at a time. The table is paused while you review. Nothing happens until you confirm.</p>
      <button disabled={!Speech} className="mt-4 min-h-11 w-full rounded-xl bg-brass px-4 font-semibold text-ink disabled:opacity-40" onClick={() => listening ? recognition.current?.stop() : listen()}>{listening ? <Square className="mr-2 inline size-4" /> : <Mic className="mr-2 inline size-4" />}{listening ? 'Stop listening' : 'Start microphone'}</button>
      <p className="mt-2 text-xs text-mute">{Speech ? 'Browser dictation may send audio to its speech service and require internet.' : 'This browser does not support microphone dictation. Type below or use your keyboard microphone.'} Card-name matching runs on this device.</p>
      <label htmlFor="voice-transcript" className="mt-5 block text-sm text-brass">Transcript — edit any mistakes</label>
      <textarea id="voice-transcript" maxLength={200} rows={3} disabled={listening} value={text} onChange={e => { setText(e.target.value); setReview(null); setError(''); }} placeholder="Cast soul ring" className="mt-2 w-full rounded-xl border border-line bg-panel p-3" />
      <p className="text-xs text-mute">Try: “cast Sol Ring”, “go to combat”, “end turn”, “pass”, “lose two life”, “declare attackers”. Choose spell targets and combat details on the next screen.</p>
      <button disabled={listening || !text.trim()} className="mt-4 min-h-11 w-full rounded-xl border border-brass px-4 text-brass disabled:opacity-40" onClick={() => { setError(''); setReview({ game, result: interpretVoice(text, game) }); }}>Interpret command</button>
      {error && <p role="alert" className="mt-3 text-blood">{error}</p>}
      {review && <section aria-live="polite" className="mt-4 rounded-xl border border-line bg-panel p-4"><p className="text-sm text-mute">{review.result.message}</p>{review.result.proposals.map((p, i) => <button key={i} disabled={review.game !== game} className="mt-3 min-h-11 w-full rounded-xl bg-brass px-3 py-2 font-semibold text-ink disabled:opacity-40" onClick={() => confirm(p)}>{'card' in p ? 'Review: ' : 'sheet' in p ? '' : 'Confirm: '}{p.label}</button>)}{review.game !== game && <p className="mt-2 text-blood">The table changed. Interpret again.</p>}</section>}
      <p className="mt-5 text-xs text-mute">This first version uses deck-based name matching, not a conversational AI model. It does not infer multiple plays or missing targets.</p>
    </div>
  </dialog>;
}
