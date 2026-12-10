import type { DataStore } from "./interface";
import { LocalStore } from "./local-store";
import { SupabaseStore } from "./supabase-store";

const globalForStore = globalThis as typeof globalThis & {
  __ninety7Store?: DataStore;
};

export function getStore(): DataStore {
  if (globalForStore.__ninety7Store) {
    return globalForStore.__ninety7Store;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (supabaseUrl && serviceKey) {
    globalForStore.__ninety7Store = new SupabaseStore(
      supabaseUrl,
      serviceKey,
      process.env.SUPABASE_STORAGE_BUCKET?.trim() || "ninety7-files"
    );
  } else {
    globalForStore.__ninety7Store = new LocalStore();
  }

  return globalForStore.__ninety7Store;
}

export type { DataStore };
