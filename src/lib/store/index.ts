import type { DataStore } from "./interface";
import { LocalStore } from "./local-store";
import { SupabaseStore } from "./supabase-store";

const globalForStore = globalThis as typeof globalThis & {
  __ninety7Store?: DataStore;
};

function assertServiceRoleKey(key: string): void {
  if (key.startsWith("sb_publishable_")) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is set to a Publishable key (sb_publishable_...). Replace it in Vercel with your Secret / service_role key from Supabase -> Project Settings -> API Keys."
    );
  }
  const parts = key.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
        role?: string;
      };
      if (payload.role && payload.role !== "service_role") {
        throw new Error(
          `SUPABASE_SERVICE_ROLE_KEY is set to a '${payload.role}' key instead of 'service_role'. Copy the secret service_role key from Supabase -> Project Settings -> API Keys -> Legacy anon, service_role API keys.`
        );
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes("SUPABASE_SERVICE_ROLE_KEY")) {
        throw err;
      }
    }
  }
}

export function getStore(): DataStore {
  if (globalForStore.__ninety7Store) {
    return globalForStore.__ninety7Store;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (supabaseUrl && serviceKey) {
    assertServiceRoleKey(serviceKey);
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
