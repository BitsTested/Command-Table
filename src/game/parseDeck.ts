export interface DeckEntry {
  name: string;
  count: number;
  commander: boolean;
}

export interface ParsedDecklist {
  entries: DeckEntry[];
  warnings: string[];
}

const BASIC = new Set([
  "plains",
  "island",
  "swamp",
  "mountain",
  "forest",
  "wastes",
  "snow-covered plains",
  "snow-covered island",
  "snow-covered swamp",
  "snow-covered mountain",
  "snow-covered forest",
]);

function cleanName(raw: string): { name: string; commander: boolean } {
  let commander = /\*(?:cmdr|commander)\*/i.test(raw) || /\[commander\]/i.test(raw);
  let name = raw;
  name = name.replace(/\(.*?\)/g, " ");
  name = name.replace(/\*[^*]+\*/g, " ");
  name = name.replace(/\[commander\]/gi, " ");
  name = name.replace(/#.*$/, " ");
  name = name.replace(/\s+\d+\s*$/, " ");
  name = name.replace(/\s+/g, " ").trim();
  if (/^\*/.test(name)) {
    commander = true;
    name = name.replace(/^\*+\s*/, "").trim();
  }
  return { name, commander };
}

/**
 * Accepts MTGO, Arena, Moxfield, and plain "1 Card Name" lists.
 * Commander markers: a `Commander:` line, `*CMDR*` / `*Commander*` tags,
 * or a sideboard of one or two cards (MTGO).
 */
export function parseDecklist(text: string): ParsedDecklist {
  const warnings: string[] = [];
  const entries: DeckEntry[] = [];
  let sideboard = false;
  const sideboardEntries: DeckEntry[] = [];
  const explicit: DeckEntry[] = [];

  for (const original of text.split(/\r?\n/)) {
    const line = original.trim();
    if (!line || line.startsWith("#") || line.startsWith("//") || line.startsWith("!")) continue;
    if (/^about\b/i.test(line) || /^name\b/i.test(line) || /^deck\b/i.test(line)) continue;

    const commanderLine = line.match(/^(?:commander|cmdr)\s*:\s*(.+)$/i);
    if (commanderLine) {
      const cleaned = cleanName(commanderLine[1]);
      if (cleaned.name) explicit.push({ name: cleaned.name, count: 1, commander: true });
      continue;
    }

    if (/^sideboard\b/i.test(line) || line === "SB:" || /^maybeboard\b/i.test(line)) {
      sideboard = true;
      continue;
    }

    const sb = line.match(/^(?:SB|MB):\s*(\d+)\s*x?\s+(.+)$/i);
    const main = line.match(/^(\d+)\s*x?\s+(.+)$/i);
    const match = sb ?? main;
    if (!match) {
      if (line.length > 2 && !line.endsWith(":")) warnings.push(`Skipped “${line.slice(0, 80)}”.`);
      continue;
    }

    const count = Number(match[1]);
    const cleaned = cleanName(match[2]);
    if (!cleaned.name || count < 1) continue;
    const entry = { name: cleaned.name, count, commander: cleaned.commander };
    if (sideboard || sb) sideboardEntries.push(entry);
    else entries.push(entry);
  }

  const bucket = new Map<string, DeckEntry>();
  const put = (entry: DeckEntry, asCommander = false) => {
    const key = entry.name.toLowerCase();
    const existing = bucket.get(key);
    if (existing) {
      if (!asCommander) existing.count += entry.count;
      existing.commander = existing.commander || entry.commander || asCommander;
      return;
    }
    bucket.set(key, { ...entry, commander: entry.commander || asCommander });
  };

  for (const entry of entries) put(entry);
  for (const entry of explicit) put(entry, true);

  const commandersMarked = [...bucket.values()].filter((entry) => entry.commander).length;
  if (!commandersMarked && sideboardEntries.length > 0 && sideboardEntries.length <= 2) {
    for (const entry of sideboardEntries) put({ ...entry, count: 1 }, true);
  } else {
    for (const entry of sideboardEntries) {
      warnings.push(`Sideboard card “${entry.name}” was not imported.`);
    }
  }

  const merged = [...bucket.values()];
  if (!merged.some((entry) => entry.commander)) {
    warnings.push("No commander marked. Tag one line with *CMDR* or add a Commander: line.");
  }

  const counts = new Map<string, number>();
  for (const entry of merged) {
    if (entry.commander) continue;
    const key = entry.name.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + entry.count);
  }
  for (const [name, count] of counts) {
    if (count > 1 && !BASIC.has(name)) {
      warnings.push(`${count} copies of ${name}. Commander is singleton aside from basics.`);
    }
  }

  const total = merged.reduce((sum, entry) => sum + entry.count, 0);
  if (total > 0 && total !== 100) {
    warnings.push(`${total} cards including the commander. A normal Commander deck is 100.`);
  }

  return { entries: merged, warnings };
}
