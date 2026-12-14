import type { RealtimeEvent } from "@/lib/types";

type Listener = (event: RealtimeEvent) => void;

const globalForBus = globalThis as typeof globalThis & {
  __ninety7RealtimeListeners?: Set<Listener>;
};

function getListeners(): Set<Listener> {
  if (!globalForBus.__ninety7RealtimeListeners) {
    globalForBus.__ninety7RealtimeListeners = new Set();
  }
  return globalForBus.__ninety7RealtimeListeners;
}

export function subscribeRealtime(listener: Listener): () => void {
  const listeners = getListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishRealtime(event: RealtimeEvent): void {
  const listeners = getListeners();
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Ignore individual broken stream listeners
    }
  }

  // Also broadcast via Supabase Realtime HTTP API when running on serverless Vercel
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url && serviceKey && event.type !== "connected") {
    fetch(`${url.replace(/\/+$/, "")}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [
          {
            topic: "n97-workspace-sync",
            event: "sync",
            payload: event,
          },
        ],
      }),
    }).catch(() => {});
  }
}
