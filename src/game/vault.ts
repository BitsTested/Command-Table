import { currentPlayer, playerKey } from "./profiles.ts";
import type { SavedDeck } from "./types.ts";

const DB_NAME = "command-table";
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(playerKey(DB_NAME, currentPlayer()), DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("decks")) db.createObjectStore("decks", { keyPath: "id" });
      if (!db.objectStoreNames.contains("images")) db.createObjectStore("images");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open the deck vault."));
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Vault request failed."));
  });
}

export async function listDecks(): Promise<SavedDeck[]> {
  const db = await openDb();
  const rows = await requestToPromise(db.transaction("decks").objectStore("decks").getAll() as IDBRequest<SavedDeck[]>);
  db.close();
  return rows.sort((a, b) => b.importedAt - a.importedAt);
}

export async function saveDeck(deck: SavedDeck): Promise<void> {
  const db = await openDb();
  await requestToPromise(db.transaction("decks", "readwrite").objectStore("decks").put(deck));
  db.close();
}

export async function deleteDeck(id: string): Promise<void> {
  const db = await openDb();
  await requestToPromise(db.transaction("decks", "readwrite").objectStore("decks").delete(id));
  db.close();
}

export async function cacheImage(id: string, blob: Blob): Promise<void> {
  const db = await openDb();
  await requestToPromise(db.transaction("images", "readwrite").objectStore("images").put(blob, id));
  db.close();
}

export async function cachedImage(id: string): Promise<Blob | null> {
  const db = await openDb();
  const blob = await requestToPromise(db.transaction("images").objectStore("images").get(id) as IDBRequest<Blob | undefined>);
  db.close();
  return blob ?? null;
}

export function rememberImages(cards: { scryfallId: string; image: string | null }[]): void {
  void (async () => {
    for (const card of cards) {
      if (!card.image) continue;
      try {
        if (await cachedImage(card.scryfallId)) continue;
        const response = await fetch(card.image);
        if (!response.ok) continue;
        await cacheImage(card.scryfallId, await response.blob());
      } catch {
        // Remote art still works while online. A failed cache is not a failed import.
      }
    }
  })();
}
