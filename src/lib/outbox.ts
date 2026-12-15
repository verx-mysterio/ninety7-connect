"use client";

import type { ScopeType } from "@/lib/types";

export interface OutboxEntry {
  localId: string;
  scopeType: ScopeType;
  scopeId: string;
  textContent: string;
  replyToItemId?: string | null;
  allowAck?: boolean;
  scheduledFor?: string | null;
  taskAssigneeId?: string | null;
  taskDueAt?: string | null;
  createdAt: string;
}

const DB_NAME = "n97-outbox-v1";
const STORE_NAME = "outbox";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "localId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open outbox DB"));
  });
}

export async function enqueueOutboxItem(entry: OutboxEntry): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful no-op in restricted browser modes
  }
}

export async function listOutboxItems(scopeType?: ScopeType, scopeId?: string): Promise<OutboxEntry[]> {
  try {
    const db = await openDb();
    const items = await new Promise<OutboxEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result || []) as OutboxEntry[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    const sorted = items.sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    if (scopeType && scopeId) {
      return sorted.filter((i) => i.scopeType === scopeType && i.scopeId === scopeId);
    }
    return sorted;
  } catch {
    return [];
  }
}

export async function removeOutboxItem(localId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(localId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful no-op
  }
}
