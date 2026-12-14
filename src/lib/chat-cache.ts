"use client";

import type { ItemWithSender, ScopeType } from "./types";

const DB_NAME = "n97-chat-cache";
const STORE_NAME = "channels";
const DB_VERSION = 1;
const MAX_CACHED_PER_CHANNEL = 150;

export interface CachedChannelData {
  items: ItemWithSender[];
  hasMore: boolean;
  updatedAt: number;
}

const memCache = new Map<string, CachedChannelData>();

export function channelCacheKey(scopeType: ScopeType, scopeId: string): string {
  return `${scopeType}:${scopeId}`;
}

export function getMemoryCachedChannel(
  scopeType: ScopeType,
  scopeId: string
): CachedChannelData | null {
  return memCache.get(channelCacheKey(scopeType, scopeId)) || null;
}

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function readCachedChannel(
  scopeType: ScopeType,
  scopeId: string
): Promise<CachedChannelData | null> {
  const key = channelCacheKey(scopeType, scopeId);
  const inMem = memCache.get(key);
  if (inMem) return inMem;

  try {
    const db = await openCacheDb();
    const record = await new Promise<CachedChannelData | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as CachedChannelData) || null);
      req.onerror = () => resolve(null);
    });
    if (record && Array.isArray(record.items)) {
      memCache.set(key, record);
      return record;
    }
  } catch {
    // Fallback gracefully
  }
  return null;
}

export async function writeCachedChannel(
  scopeType: ScopeType,
  scopeId: string,
  items: ItemWithSender[],
  hasMore: boolean
): Promise<void> {
  const key = channelCacheKey(scopeType, scopeId);
  const trimmed = items.slice(0, MAX_CACHED_PER_CHANNEL);
  const payload: CachedChannelData = {
    items: trimmed,
    hasMore,
    updatedAt: Date.now(),
  };
  memCache.set(key, payload);

  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(payload, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage quota errors
  }
}
