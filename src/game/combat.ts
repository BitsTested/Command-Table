import type { AttackOrder, BlockOrder } from "./types.ts";

export interface Combatant {
  uid: string;
  power: number;
  toughness: number;
  damage: number;
  keywords: string[];
  oracle: string;
  controllerSeat: string;
  commander: boolean;
  toxic: number;
  tapped: boolean;
}

export type CombatEvent =
  | {
      type: "creature";
      sourceUid: string;
      targetUid: string;
      amount: number;
      infect: boolean;
      lifelink: boolean;
      controllerSeat: string;
      deathtouch: boolean;
    }
  | {
      type: "player";
      sourceUid: string;
      seatId: string;
      amount: number;
      infect: boolean;
      lifelink: boolean;
      controllerSeat: string;
      commander: boolean;
      toxic: number;
    };

export function canBeBlocked(attacker: Combatant, blocker: Combatant): boolean {
  if (blocker.tapped) return false;
  if (blocker.keywords.includes("defender") && /can't block/.test(blocker.oracle)) return false;
  if (/can't be blocked/.test(attacker.oracle)) return false;
  const flying = attacker.keywords.includes("flying");
  const blockerFlies = blocker.keywords.includes("flying") || blocker.keywords.includes("reach");
  if (flying && !blockerFlies) return false;
  return true;
}

export function menaceNeedsTwo(attacker: Combatant): boolean {
  return attacker.keywords.includes("menace");
}

function strikes(combatant: Combatant, step: "first" | "regular"): boolean {
  const first = combatant.keywords.includes("first strike");
  const double = combatant.keywords.includes("double strike");
  if (step === "first") return first || double;
  return double || !first;
}

function lethal(blocker: Combatant, deathtouch: boolean): number {
  if (deathtouch) return 1;
  return Math.max(0, blocker.toughness - blocker.damage);
}

/**
 * One combat-damage step. The engine removes dead creatures before the regular step
 * so a first-striker that dies does not hit back.
 */
export function combatDamage(args: {
  attackers: AttackOrder[];
  blocks: BlockOrder[];
  byId: Map<string, Combatant>;
  step: "first" | "regular";
}): CombatEvent[] {
  const events: CombatEvent[] = [];
  for (const attack of args.attackers) {
    const attacker = args.byId.get(attack.uid);
    if (!attacker) continue;
    const blockers = args.blocks
      .filter((block) => block.attackerUid === attack.uid)
      .map((block) => args.byId.get(block.blockerUid))
      .filter((blocker): blocker is Combatant => Boolean(blocker));

    const deathtouch = attacker.keywords.includes("deathtouch");
    const trample = attacker.keywords.includes("trample");
    const infect = attacker.keywords.includes("infect");
    const lifelink = attacker.keywords.includes("lifelink");
    let budget = Math.max(0, attacker.power);
    const attackerStrikes = strikes(attacker, args.step);

    if (attackerStrikes && blockers.length === 0 && budget > 0) {
      events.push({
        type: "player",
        sourceUid: attacker.uid,
        seatId: attack.targetSeat,
        amount: budget,
        infect,
        lifelink,
        controllerSeat: attacker.controllerSeat,
        commander: attacker.commander,
        toxic: infect ? 0 : attacker.toxic,
      });
    } else if (attackerStrikes) {
      blockers.forEach((blocker, index) => {
        const last = index === blockers.length - 1;
        const need = lethal(blocker, deathtouch);
        const assigned = Math.min(budget, last && !trample ? budget : need);
        if (assigned > 0) {
          events.push({
            type: "creature",
            sourceUid: attacker.uid,
            targetUid: blocker.uid,
            amount: assigned,
            infect,
            lifelink,
            controllerSeat: attacker.controllerSeat,
            deathtouch,
          });
        }
        budget -= assigned;
      });
      if (trample && budget > 0) {
        events.push({
          type: "player",
          sourceUid: attacker.uid,
          seatId: attack.targetSeat,
          amount: budget,
          infect,
          lifelink,
          controllerSeat: attacker.controllerSeat,
          commander: attacker.commander,
          toxic: infect ? 0 : attacker.toxic,
        });
      }
    }

    for (const blocker of blockers) {
      if (!strikes(blocker, args.step)) continue;
      if (blocker.power <= 0) continue;
      events.push({
        type: "creature",
        sourceUid: blocker.uid,
        targetUid: attacker.uid,
        amount: blocker.power,
        infect: blocker.keywords.includes("infect"),
        lifelink: blocker.keywords.includes("lifelink"),
        controllerSeat: blocker.controllerSeat,
        deathtouch: blocker.keywords.includes("deathtouch"),
      });
    }
  }
  return events;
}
