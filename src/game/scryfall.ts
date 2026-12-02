import { isColor } from "./mana.ts";
import type { CardPrinting, Color } from "./types.ts";

interface Face {
  mana_cost?: string;
  type_line?: string;
  oracle_text?: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  colors?: string[];
  image_uris?: { normal?: string; small?: string; large?: string; png?: string };
}

interface ScryfallCard {
  id: string;
  name: string;
  mana_cost?: string;
  cmc?: number;
  type_line?: string;
  oracle_text?: string;
  power?: string | null;
  toughness?: string | null;
  loyalty?: string | null;
  colors?: string[];
  color_identity?: string[];
  keywords?: string[];
  produced_mana?: string[];
  image_uris?: { normal?: string; large?: string; png?: string };
  card_faces?: Face[];
  legalities?: { commander?: string };
}

function colorsOf(values: string[] | undefined): Color[] {
  return (values ?? []).filter(isColor);
}

function bestImage(uris?: { normal?: string; large?: string; png?: string }): string | null {
  return uris?.large ?? uris?.png ?? uris?.normal ?? null;
}

export function toPrinting(card: ScryfallCard): CardPrinting {
  const face = card.card_faces?.[0];
  const oracle =
    card.oracle_text ||
    card.card_faces
      ?.map((entry) => entry.oracle_text)
      .filter(Boolean)
      .join("\n") ||
    "";
  return {
    scryfallId: card.id,
    name: card.name,
    manaCost: card.mana_cost || face?.mana_cost || "",
    cmc: card.cmc ?? 0,
    typeLine: card.type_line || face?.type_line || "Card",
    oracleText: oracle,
    power: card.power ?? face?.power ?? null,
    toughness: card.toughness ?? face?.toughness ?? null,
    loyalty: card.loyalty ?? face?.loyalty ?? null,
    colors: colorsOf(card.colors ?? face?.colors),
    colorIdentity: colorsOf(card.color_identity),
    keywords: card.keywords ?? [],
    producedMana: colorsOf(card.produced_mana),
    image: bestImage(card.image_uris) ?? bestImage(face?.image_uris) ?? null,
    legalCommander: card.legalities?.commander ?? "unknown",
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function collection(names: string[]): Promise<{ cards: ScryfallCard[]; missing: string[] }> {
  const response = await fetch("https://api.scryfall.com/cards/collection", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ identifiers: names.map((name) => ({ name })) }),
  });
  if (!response.ok) throw new Error(`Card lookup failed (${response.status}). Check your connection and try again.`);
  const body = (await response.json()) as { data?: ScryfallCard[]; not_found?: { name?: string }[] };
  return {
    cards: body.data ?? [],
    missing: (body.not_found ?? []).map((entry) => entry.name ?? "").filter(Boolean),
  };
}

async function fuzzy(name: string): Promise<ScryfallCard | null> {
  const response = await fetch(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(name)}`);
  if (!response.ok) return null;
  return (await response.json()) as ScryfallCard;
}

/** Exact names first, then a slower fuzzy pass for typos. Keys are lower-case request names. */
export async function lookupCards(
  names: string[],
  onProgress?: (message: string) => void,
): Promise<{ byName: Map<string, CardPrinting>; missing: string[] }> {
  const unique = [...new Set(names.map((name) => name.trim()).filter(Boolean))];
  const byName = new Map<string, CardPrinting>();
  const missing: string[] = [];

  for (let index = 0; index < unique.length; index += 75) {
    const chunk = unique.slice(index, index + 75);
    onProgress?.(`Looking up ${Math.min(index + chunk.length, unique.length)} of ${unique.length} cards…`);
    const result = await collection(chunk);
    const foundNames = new Set<string>();
    for (const card of result.cards) {
      const printing = toPrinting(card);
      byName.set(card.name.toLowerCase(), printing);
      foundNames.add(card.name.toLowerCase());
      const front = card.name.split("//")[0]?.trim().toLowerCase();
      if (front) byName.set(front, printing);
    }
    for (const name of chunk) {
      if (!byName.has(name.toLowerCase())) missing.push(name);
    }
    if (index + 75 < unique.length) await sleep(80);
  }

  const still = [...missing];
  missing.length = 0;
  for (let index = 0; index < still.length; index++) {
    const name = still[index];
    onProgress?.(`Trying “${name}”…`);
    const card = await fuzzy(name);
    if (card) byName.set(name.toLowerCase(), toPrinting(card));
    else missing.push(name);
    if (index < still.length - 1) await sleep(80);
  }

  return { byName, missing };
}