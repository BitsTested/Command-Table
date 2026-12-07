import { VoicePanel } from "./VoicePanel";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Shield, Swords, Undo2 } from "lucide-react";
import { CardTile } from "@/components/table/CardTile";
import { useTable } from "@/components/table/store";
import { isCreature, isInstantSpeed, isLand, powerOf, prettyCost, toughnessOf } from "@/game/card";
import { phaseLabel, playableCards, targetChoices, waitingOnHuman } from "@/game/engine";
import { requiredTarget, parseOracle } from "@/game/effects";
import { manaOptions, poolCount } from "@/game/mana";
import type { CardInstance, CardPrinting, GameState, Permanent, Seat } from "@/game/types";

export function TableScreen() {
  const game = useTable((state) => state.game);
  const pace = useTable((state) => state.pace);
  const setPace = useTable((state) => state.setPace);
  const beat = useTable((state) => state.beat);
  const past = useTable((state) => state.past);
  const undo = useTable((state) => state.undo);
  const abandon = useTable((state) => state.abandon);
  const act = useTable((state) => state.act);
  const [sheet, setSheet] = useState<"play" | "attack" | "block" | "life" | "card" | "voice" | null>(null);
  const [voiceCard, setVoiceCard] = useState<CardInstance | null>(null);
  const [lifeSeat, setLifeSeat] = useState<string | null>(null);
  const [cardUid, setCardUid] = useState<string | null>(null);

  useEffect(() => {
    if (sheet || !game || game.winner || waitingOnHuman(game) || pace <= 0) return;
    const timer = window.setTimeout(() => beat(), pace);
    return () => window.clearTimeout(timer);
  }, [game, pace, beat, sheet]);

  if (!game) return null;
  const you = game.seats.find((seat) => seat.kind === "human") ?? game.seats[0];
  const active = game.seats[game.active];
  const prompt = game.prompt;
  const yours = prompt?.seat === game.seats.indexOf(you);
  const winner = game.seats.find((seat) => seat.id === game.winner);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col lg:max-w-5xl">
      <header className="flex items-center justify-between gap-2 px-3 py-3">
        <div>
          <p className="text-xs tracking-widest text-brass uppercase">Turn {game.turn}</p>
          <h1 className="font-display text-2xl leading-none">
            {active?.name} · {phaseLabel(game.phase)}
          </h1>
        </div>
        <div className="flex gap-2">
          <button type="button" className="min-h-11 rounded-xl border border-line px-3 text-sm disabled:opacity-40" disabled={!past.length} onClick={undo}>
            <Undo2 className="inline size-4" aria-hidden /> Undo
          </button>
          <button type="button" className="min-h-11 rounded-xl border border-line px-3 text-sm" onClick={abandon}>
            Leave
          </button>
        </div>
      </header>

      <div className="flex gap-2 overflow-x-auto px-3 pb-3">
        {game.seats.map((seat) => (
          <button
            key={seat.id}
            type="button"
            onClick={() => {
              setLifeSeat(seat.id);
              setSheet("life");
            }}
            className={`min-h-11 min-w-24 rounded-2xl border px-3 py-2 text-left ${seat.id === active?.id ? "border-brass bg-panel-2" : "border-line bg-panel"} ${seat.eliminated ? "opacity-50" : ""}`}
          >
            <span className="block text-xs text-mute">{seat.name}</span>
            <span className={`font-display text-3xl leading-none ${seat.life <= 10 ? "text-blood" : "text-parchment"}`}>
              {seat.life}
            </span>
            {seat.poison > 0 && <span className="block text-xs text-moss">{seat.poison} poison</span>}
          </button>
        ))}
      </div>

      <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-3 pb-56">
        {game.seats
          .filter((seat) => seat.id !== you.id)
          .map((seat) => (
            <SeatBoard key={seat.id} seat={seat} onCard={(uid) => openCard(uid)} />
          ))}

        {game.stack.length > 0 && (
          <section className="rounded-2xl border border-brass-dim bg-panel p-3">
            <h2 className="text-xs tracking-widest text-brass uppercase">Stack</h2>
            <ul className="mt-2 flex flex-col gap-1">
              {[...game.stack].reverse().map((entry) => (
                <li key={entry.id} className="text-sm">
                  {entry.name}
                  <span className="text-mute"> — {game.seats[entry.controller]?.name}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <SeatBoard seat={you} mine onCard={(uid) => openCard(uid)} />

        <section className="rounded-2xl border border-line bg-panel/80 p-3">
          <h2 className="text-xs tracking-widest text-mute uppercase">Table talk</h2>
          <ul className="mt-2 flex flex-col gap-1">
            {game.log.slice(-6).map((line) => (
              <li key={line.id} className={line.tone === "danger" ? "text-sm text-blood" : line.tone === "good" ? "text-sm text-moss" : "text-sm text-mute"}>
                {line.text}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {game.lastError && <p className="fixed inset-x-3 bottom-36 z-20 rounded-xl bg-ink px-3 py-2 text-sm text-blood">{game.lastError}</p>}

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-felt/95 px-3 pt-3 pb-4 backdrop-blur">
        <div className="mx-auto flex max-w-lg flex-col gap-2 lg:max-w-5xl">
          <div className="flex items-center justify-between text-xs text-mute">
            <span>
              {you.physical ? `Paper hand ${you.handSize}` : `Hand ${you.hand.length}`}
              {poolCount(game.mana[you.id]) > 0 ? ` · Mana ${poolCount(game.mana[you.id])}` : ""}
            </span>
            <span className="flex gap-2">
              <button type="button" className={pace === 0 ? "text-brass" : ""} onClick={() => setPace(0)}>
                Step
              </button>
              <button type="button" className={pace === 700 ? "text-brass" : ""} onClick={() => setPace(700)}>
                Watch
              </button>
            </span>
          </div>
          <button type="button" disabled={!!game.winner} className="min-h-11 rounded-xl border border-brass text-brass disabled:opacity-40" onClick={() => setSheet("voice")}>Speak / type a play</button>
          <div className="grid grid-cols-2 gap-2">
            {prompt?.type === "respond" && yours && (
              <>
                <BarButton label="Pass" onClick={() => act({ type: "pass" })} />
                <BarButton label="Counter it" onClick={() => act({ type: "paperCounter" })} />
                <BarButton label="Play instant" onClick={() => setSheet("play")} />
                <BarButton label="Next" hidden={pace !== 0} onClick={beat} />
              </>
            )}
            {prompt?.type === "action" && yours && (
              <>
                <BarButton label="Play a card" onClick={() => setSheet("play")} />
                {game.phase === "main1" && <BarButton label="Combat" icon="swords" onClick={() => act({ type: "toCombat" })} />}
                <BarButton label="End turn" onClick={() => act({ type: "endTurn" })} />
              </>
            )}
            {prompt?.type === "attackers" && yours && (
              <BarButton label="Declare attackers" icon="swords" onClick={() => setSheet("attack")} />
            )}
            {prompt?.type === "blockers" && yours && (
              <BarButton label="Declare blocks" icon="shield" onClick={() => setSheet("block")} />
            )}
            {!yours && pace === 0 && !game.winner && <BarButton label="Next beat" onClick={beat} />}
          </div>
        </div>
      </div>

      {winner && (
        <div role="dialog" aria-modal="true" aria-label="Game over" className="fixed inset-0 z-40 flex items-end bg-ink/70 px-4 pb-8">
          <div className="w-full rounded-2xl border border-brass bg-panel p-5">
            <p className="text-xs tracking-widest text-brass uppercase">Game over</p>
            <h2 className="font-display text-4xl">{winner.name} wins</h2>
            <button type="button" className="mt-4 min-h-11 w-full rounded-xl bg-brass font-semibold text-ink" onClick={abandon}>
              Back to decks
            </button>
          </div>
        </div>
      )}

      {sheet === "voice" && <VoicePanel game={game} onClose={() => setSheet(null)} onCard={card => { setVoiceCard(card); setSheet("play"); }} onSheet={setSheet} />}
      {sheet === "play" && <PlaySheet game={game} initialCard={voiceCard} onClose={() => { setVoiceCard(null); setSheet(null); }} />}
      {sheet === "attack" && <AttackSheet game={game} onClose={() => setSheet(null)} />}
      {sheet === "block" && <BlockSheet game={game} onClose={() => setSheet(null)} />}
      {sheet === "life" && lifeSeat && <LifeSheet game={game} seatId={lifeSeat} onClose={() => setSheet(null)} />}
      {sheet === "card" && cardUid && (
        <CardSheet
          game={game}
          uid={cardUid}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );

  function openCard(uid: string) {
    setCardUid(uid);
    setSheet("card");
  }
}

function BarButton({
  label,
  onClick,
  icon,
  hidden,
}: {
  label: string;
  onClick: () => void;
  icon?: "swords" | "shield";
  hidden?: boolean;
}) {
  if (hidden) return null;
  return (
    <button type="button" onClick={onClick} className="min-h-11 rounded-xl bg-brass font-semibold text-ink">
      {icon === "swords" && <Swords className="mr-1 inline size-4" aria-hidden />}
      {icon === "shield" && <Shield className="mr-1 inline size-4" aria-hidden />}
      {label}
    </button>
  );
}

function SeatBoard({ seat, mine, onCard }: { seat: Seat; mine?: boolean; onCard: (uid: string) => void }) {
  return (
    <section className="rounded-2xl border border-line bg-panel p-3">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="font-display text-xl">{mine ? "Your paper side" : seat.name}</h2>
        <p className="text-xs text-mute">
          {seat.commandZone.length > 0 ? seat.commandZone.map((card) => card.printing.name).join(" / ") : "Commander out"}
          {" · "}
          {seat.physical ? `${seat.library.length} not on table` : `${seat.library.length} library`}
          {" · GY "}
          {seat.graveyard.length}
        </p>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {seat.commandZone.map((card) => (
          <CardTile key={card.uid} printing={card.printing} compact onClick={() => onCard(card.uid)} />
        ))}
        {seat.battlefield.map((perm) => (
          <CardTile
            key={perm.uid}
            printing={perm.printing}
            tapped={perm.tapped}
            compact
            onClick={() => onCard(perm.uid)}
          />
        ))}
        {seat.battlefield.length === 0 && seat.commandZone.length === 0 && (
          <p className="py-6 text-sm text-mute">Nothing on the battlefield.</p>
        )}
      </div>
    </section>
  );
}

function SheetFrame({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-40 flex flex-col bg-felt">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="font-display text-2xl">{title}</h2>
        <button type="button" className="min-h-11 rounded-xl border border-line px-3" data-pad-back onClick={onClose}>
          Close
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 pb-8">{children}</div>
    </div>
  );
}

function PlaySheet({ game, onClose, initialCard }: { game: GameState; onClose: () => void; initialCard?: CardInstance | null }) {
  const act = useTable((state) => state.act);
  const youIndex = game.seats.findIndex((seat) => seat.kind === "human");
  const cards = playableCards(game, youIndex);
  const [query, setQuery] = useState(initialCard?.printing.name ?? "");
  const [filter, setFilter] = useState<"all" | "land" | "creature" | "spell">("all");
  const [pending, setPending] = useState<CardInstance | null>(null);
  const responding = game.prompt?.type === "respond";
  const choices = pending ? targetChoices(game, requiredTarget(parseOracle(pending.printing)) ?? "creature") : [];

  const shown = cards.filter((card) => {
    if (responding && !isInstantSpeed(card.printing)) return false;
    if (query && !card.printing.name.toLowerCase().includes(query.toLowerCase())) return false;
    if (filter === "land") return isLand(card.printing);
    if (filter === "creature") return isCreature(card.printing);
    if (filter === "spell") return !isLand(card.printing) && !isCreature(card.printing);
    return true;
  });

  return (
    <SheetFrame title={pending ? `Target for ${pending.printing.name}` : "Play from your deck"} onClose={onClose}>
      {!pending && (
        <>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search the list"
            className="min-h-11 w-full rounded-xl border border-line bg-ink px-3"
          />
          <div className="mt-3 flex gap-2">
            {(["all", "land", "creature", "spell"] as const).map((kind) => (
              <button key={kind} type="button" className={`min-h-11 rounded-xl px-3 capitalize ${filter === kind ? "bg-brass text-ink" : "border border-line"}`} onClick={() => setFilter(kind)}>
                {kind}
              </button>
            ))}
          </div>
          <p className="mt-3 text-sm text-mute">Mana isn’t checked for you — tap your paper lands. The computer pays for real.</p>
        </>
      )}
      <ul className="mt-4 flex flex-col gap-2">
        {pending &&
          choices.map((choice) => (
            <li key={choice.id}>
              <button
                type="button"
                className="min-h-11 w-full rounded-xl border border-line px-3 text-left"
                onClick={() => {
                  act({ type: "cast", uid: pending.uid, targets: [choice.target] });
                  onClose();
                }}
              >
                {choice.label}
              </button>
            </li>
          ))}
        {!pending &&
          shown.map((card) => (
            <li key={card.uid}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-line bg-panel px-3 text-left"
                onClick={() => play(card)}
              >
                <span>
                  <span className="block">{card.printing.name}</span>
                  <span className="text-xs text-mute">{card.printing.typeLine}</span>
                </span>
                <span className="text-brass">{prettyCost(card.printing.manaCost)}</span>
              </button>
            </li>
          ))}
      </ul>
    </SheetFrame>
  );

  function play(card: CardInstance) {
    if (isLand(card.printing) && !isCreature(card.printing)) {
      act({ type: "playLand", uid: card.uid });
      onClose();
      return;
    }
    const need = requiredTarget(parseOracle(card.printing));
    if (need && need !== "spell") {
      setPending(card);
      return;
    }
    act({ type: "cast", uid: card.uid, targets: [] });
    onClose();
  }
}

function AttackSheet({ game, onClose }: { game: GameState; onClose: () => void }) {
  const act = useTable((state) => state.act);
  const you = game.seats.find((seat) => seat.kind === "human")!;
  const foes = game.seats.filter((seat) => seat.id !== you.id && !seat.eliminated);
  const [chosen, setChosen] = useState<string[]>([]);
  const [target, setTarget] = useState(foes[0]?.id ?? "");
  const creatures = you.battlefield.filter((perm) => isCreature(perm.printing) && !perm.tapped);

  return (
    <SheetFrame title="Attackers" onClose={onClose}>
      <div className="flex gap-2 overflow-x-auto">
        {foes.map((seat) => (
          <button key={seat.id} type="button" className={`min-h-11 rounded-xl px-3 ${target === seat.id ? "bg-brass text-ink" : "border border-line"}`} onClick={() => setTarget(seat.id)}>
            {seat.name}
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {creatures.map((perm) => (
          <CardTile
            key={perm.uid}
            printing={perm.printing}
            selected={chosen.includes(perm.uid)}
            onClick={() =>
              setChosen((current) => (current.includes(perm.uid) ? current.filter((id) => id !== perm.uid) : [...current, perm.uid]))
            }
          />
        ))}
      </div>
      <button
        type="button"
        className="mt-4 min-h-11 w-full rounded-xl bg-brass font-semibold text-ink"
        onClick={() => {
          act({
            type: "attack",
            attackers: chosen.map((uid) => ({ uid, targetSeat: target })),
          });
          onClose();
        }}
      >
        {chosen.length ? `Attack with ${chosen.length}` : "Attack with nothing"}
      </button>
    </SheetFrame>
  );
}

function BlockSheet({ game, onClose }: { game: GameState; onClose: () => void }) {
  const act = useTable((state) => state.act);
  const you = game.seats.find((seat) => seat.kind === "human")!;
  const incoming = game.attackers.filter((attack) => attack.targetSeat === you.id);
  const [focus, setFocus] = useState(incoming[0]?.uid ?? "");
  const [blocks, setBlocks] = useState<{ blockerUid: string; attackerUid: string }[]>([]);
  const blockers = you.battlefield.filter((perm) => isCreature(perm.printing) && !perm.tapped);

  return (
    <SheetFrame title="Blocks" onClose={onClose}>
      <div className="flex gap-2 overflow-x-auto">
        {incoming.map((attack) => {
          const perm = findPermanent(game, attack.uid);
          if (!perm) return null;
          return (
            <CardTile key={attack.uid} printing={perm.printing} selected={focus === attack.uid} onClick={() => setFocus(attack.uid)} />
          );
        })}
      </div>
      <p className="mt-3 text-sm text-mute">Tap your creatures to block the selected attacker.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {blockers.map((perm) => (
          <CardTile
            key={perm.uid}
            printing={perm.printing}
            selected={blocks.some((block) => block.blockerUid === perm.uid)}
            onClick={() =>
              setBlocks((current) => {
                const existing = current.find((block) => block.blockerUid === perm.uid);
                if (existing) return current.filter((block) => block.blockerUid !== perm.uid);
                return [...current, { blockerUid: perm.uid, attackerUid: focus }];
              })
            }
          />
        ))}
      </div>
      <button
        type="button"
        className="mt-4 min-h-11 w-full rounded-xl bg-brass font-semibold text-ink"
        onClick={() => {
          act({ type: "block", blocks });
          onClose();
        }}
      >
        Confirm blocks
      </button>
    </SheetFrame>
  );
}

function LifeSheet({ game, seatId, onClose }: { game: GameState; seatId: string; onClose: () => void }) {
  const act = useTable((state) => state.act);
  const seat = game.seats.find((other) => other.id === seatId);
  const commanders = useMemo(() => allCommanders(game), [game]);
  if (!seat) return null;
  return (
    <SheetFrame title={seat.name} onClose={onClose}>
      <Row label="Life">
        <Step onMinus={() => act({ type: "life", seatId, delta: -1 })} onPlus={() => act({ type: "life", seatId, delta: 1 })} value={seat.life} />
      </Row>
      <Row label="Poison">
        <Step onMinus={() => act({ type: "poison", seatId, delta: -1 })} onPlus={() => act({ type: "poison", seatId, delta: 1 })} value={seat.poison} />
      </Row>
      {seat.physical && (
        <Row label="Paper hand">
          <Step
            onMinus={() => act({ type: "hand", seatId, value: seat.handSize - 1 })}
            onPlus={() => act({ type: "hand", seatId, value: seat.handSize + 1 })}
            value={seat.handSize}
          />
        </Row>
      )}
      {commanders.map((commander) => (
        <Row key={commander.uid} label={`${commander.name} damage`}>
          <Step
            onMinus={() => act({ type: "commanderDamage", seatId, commanderUid: commander.uid, delta: -1 })}
            onPlus={() => act({ type: "commanderDamage", seatId, commanderUid: commander.uid, delta: 1 })}
            value={seat.commanderDamage[commander.uid] ?? 0}
          />
        </Row>
      ))}
      <button type="button" className="mt-4 min-h-11 w-full rounded-xl border border-line" onClick={() => act({ type: "monarch", seatId })}>
        {seat.monarch ? "Is the monarch" : "Make the monarch"}
      </button>
      <button type="button" className="mt-2 min-h-11 w-full rounded-xl border border-blood text-blood" onClick={() => act({ type: "concede", seatId })}>
        Concede this seat
      </button>
    </SheetFrame>
  );
}

function CardSheet({ game, uid, onClose }: { game: GameState; uid: string; onClose: () => void }) {
  const act = useTable((state) => state.act);
  const located = locate(game, uid);
  if (!located) return null;
  const options = located.permanent ? manaOptions(located.printing, ownerIdentity(game, located.permanent.controller)) : null;
  return (
    <SheetFrame title={located.printing.name} onClose={onClose}>
      <CardTile printing={located.printing} />
      <p className="mt-3 text-sm text-brass">
        {prettyCost(located.printing.manaCost)} · {located.printing.typeLine}
      </p>
      {located.permanent && isCreature(located.printing) && (
        <p className="text-sm text-mute">
          {powerOf(located.permanent)}/{toughnessOf(located.permanent)}
          {located.permanent.damage > 0 ? ` · ${located.permanent.damage} damage` : ""}
        </p>
      )}
      <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-parchment">{located.printing.oracleText || "No rules text stored."}</p>
      {located.permanent && (
        <div className="mt-4 flex flex-col gap-2">
          {options && options.length > 1
            ? options.map((option, index) => (
                <button key={option.join("")} type="button" className="min-h-11 rounded-xl border border-line" onClick={() => act({ type: "tap", uid, option: index })}>
                  Tap for {option.join("")}
                </button>
              ))
            : (
              <button type="button" className="min-h-11 rounded-xl border border-line" onClick={() => act({ type: "tap", uid })}>
                {located.permanent?.tapped ? "Untap" : "Tap"}
              </button>
            )}
          <button type="button" className="min-h-11 rounded-xl border border-line" onClick={() => { act({ type: "move", uid, to: "graveyard" }); onClose(); }}>
            To graveyard
          </button>
          <button type="button" className="min-h-11 rounded-xl border border-line" onClick={() => { act({ type: "move", uid, to: "exile" }); onClose(); }}>
            Exile
          </button>
          <button type="button" className="min-h-11 rounded-xl border border-line" onClick={() => { act({ type: "move", uid, to: "library" }); onClose(); }}>
            Back to deck
          </button>
          {game.prompt?.type === "respond" && (
            <>
              <button type="button" className="min-h-11 rounded-xl bg-brass font-semibold text-ink" onClick={() => { act({ type: "paperRemove", uid }); onClose(); }}>
                Remove it in response
              </button>
              <button type="button" className="min-h-11 rounded-xl border border-line" onClick={() => { act({ type: "paperBounce", uid }); onClose(); }}>
                Bounce it in response
              </button>
            </>
          )}
        </div>
      )}
    </SheetFrame>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-3">
      <span className="text-sm text-mute">{label}</span>
      {children}
    </div>
  );
}

function Step({ value, onMinus, onPlus }: { value: number; onMinus: () => void; onPlus: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" className="min-h-11 min-w-11 rounded-xl border border-line" onClick={onMinus} aria-label="Decrease">
        −
      </button>
      <span className="w-10 text-center font-display text-2xl">{value}</span>
      <button type="button" className="min-h-11 min-w-11 rounded-xl border border-line" onClick={onPlus} aria-label="Increase">
        +
      </button>
    </div>
  );
}

function allCommanders(game: GameState): { uid: string; name: string }[] {
  const found: { uid: string; name: string }[] = [];
  for (const seat of game.seats) {
    const zones = [...seat.commandZone, ...seat.battlefield, ...seat.graveyard, ...seat.exile, ...seat.hand, ...seat.library];
    for (const card of zones) {
      if (card.commander) found.push({ uid: card.uid, name: card.printing.name });
    }
  }
  return found;
}

function ownerIdentity(game: GameState, seatId: string) {
  return game.seats.find((seat) => seat.id === seatId)?.identity ?? [];
}

function findPermanent(game: GameState, uid: string): Permanent | null {
  for (const seat of game.seats) {
    const found = seat.battlefield.find((perm) => perm.uid === uid);
    if (found) return found;
  }
  return null;
}

function locate(game: GameState, uid: string): { printing: CardPrinting; permanent?: Permanent } | null {
  const permanent = findPermanent(game, uid);
  if (permanent) return { printing: permanent.printing, permanent };
  for (const seat of game.seats) {
    const zones = [seat.library, seat.hand, seat.commandZone, seat.graveyard, seat.exile];
    for (const zone of zones) {
      const card = zone.find((other) => other.uid === uid);
      if (card) return { printing: card.printing };
    }
  }
  return null;
}
