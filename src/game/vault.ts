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

async function inStore<T>(name: string, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    const transaction = db.transaction(name, mode);
    const request = operation(transaction.objectStore(name));
    // Request success is provisional: quota errors or another request can
    // still abort the transaction. Only report success after its commit.
    return await new Promise<T>((resolve, reject) => {
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? new Error("Vault transaction aborted. Your changes were not saved."));
    });
  } finally {
    // Also release the connection after synchronous errors such as DataCloneError.
    db.close();
  }
}

export async function listDecks(): Promise<SavedDeck[]> {
  const rows = await inStore("decks", "readonly", store => store.getAll() as IDBRequest<SavedDeck[]>);
  return rows.sort((a, b) => b.importedAt - a.importedAt);
}

export async function saveDeck(deck: SavedDeck): Promise<void> {
  await inStore("decks", "readwrite", store => store.put(deck));
}

export async function deleteDeck(id: string): Promise<void> {
  await inStore("decks", "readwrite", store => store.delete(id));
}

export async function cacheImage(id: string, blob: Blob): Promise<void> {
  await inStore("images", "readwrite", store => store.put(blob, id));
}

export async function cachedImage(id: string): Promise<Blob | null> {
  const blob = await inStore("images", "readonly", store => store.get(id) as IDBRequest<Blob | undefined>);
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
