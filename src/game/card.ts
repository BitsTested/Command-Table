import type { CardPrinting, Color, Permanent } from "./types.ts";

export function typeHas(card: CardPrinting, needle: string): boolean {
  return card.typeLine.toLowerCase().includes(needle.toLowerCase());
}

export function isLand(card: CardPrinting): boolean {
  return typeHas(card, "land");
}

export function isCreature(card: CardPrinting): boolean {
  return typeHas(card, "creature");
}

export function isInstantSpeed(card: CardPrinting): boolean {
  return (
    typeHas(card, "instant") ||
    card.keywords.some((keyword) => keyword.toLowerCase() === "flash") ||
    /\bflash\b/i.test(card.oracleText)
  );
}

export function hasKeyword(card: CardPrinting, keyword: string): boolean {
  const needle = keyword.toLowerCase();
  return card.keywords.some((entry) => entry.toLowerCase() === needle);
}

export function numStat(value: string | null): number {
  if (!value) return 0;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function powerOf(permanent: Permanent): number {
  return numStat(permanent.printing.power) + permanent.powerBuff + permanent.plus1 - permanent.minus1;
}

export function toughnessOf(permanent: Permanent): number {
  return (
    numStat(permanent.printing.toughness) + permanent.toughnessBuff + permanent.plus1 - permanent.minus1
  );
}

export function keywordList(permanent: Permanent): string[] {
  return permanent.printing.keywords.map((keyword) => keyword.toLowerCase());
}

export function toxicAmount(card: CardPrinting): number {
  const fromKeyword = card.keywords.find((keyword) => keyword.toLowerCase().startsWith("toxic"));
  if (fromKeyword) {
    const amount = Number.parseInt(fromKeyword.replace(/\D/g, ""), 10);
    if (Number.isFinite(amount) && amount > 0) return amount;
  }
  const match = card.oracleText.match(/toxic (\d+)/i);
  return match ? Number(match[1]) : 0;
}

export function identityLabel(colors: Color[]): string {
  const ordered = (["W", "U", "B", "R", "G"] as Color[]).filter((color) => colors.includes(color));
  return ordered.length ? ordered.join("") : "C";
}

const PIP_NAMES: Record<string, string> = {
  W: "W",
  U: "U",
  B: "B",
  R: "R",
  G: "G",
  C: "C",
};

export function prettyCost(cost: string): string {
  if (!cost) return "";
  return cost.replace(/\{([^}]+)\}/g, (_, raw: string) => {
    const upper = raw.toUpperCase();
    return PIP_NAMES[upper] ?? upper;
  });
}
