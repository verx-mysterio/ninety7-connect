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
  } else if (process.env.VERCEL === "1") {
    throw new Error(
      "Missing Supabase environment variables in Vercel. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel Project Settings -> Environment Variables, then redeploy."
    );
  } else {
    globalForStore.__ninety7Store = new LocalStore();
  }

  return globalForStore.__ninety7Store;
}

export type { DataStore };
