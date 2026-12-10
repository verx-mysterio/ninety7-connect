import { requireSession } from "@/lib/auth/guards";
import { subscribeRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";
import type { RealtimeEvent } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { user, device } = auth.session;
  const store = getStore();
  const encoder = new TextEncoder();

  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (event: RealtimeEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // Stream closed
        }
      };

      send({ type: "connected", deviceId: device.id, userId: user.id });

      unsubscribe = subscribeRealtime(async (event) => {
        if (event.type === "device:revoked") {
          if (event.deviceId === device.id) {
            send(event);
            try {
              controller.close();
            } catch {}
          } else if (event.userId === user.id) {
            send({ type: "workspace:updated" });
          }
          return;
        }

        if (event.type === "user:revoked") {
          if (event.userId === user.id) {
            send(event);
            try {
              controller.close();
            } catch {}
          } else {
            send({ type: "workspace:updated" });
          }
          return;
        }

        if (event.type === "item:created") {
          const allowed = await store.canAccessScope(
            user.id,
            user.role,
            event.item.scopeType,
            event.item.scopeId
          );
          if (allowed) send(event);
          return;
        }

        if (
          event.type === "item:deleted" ||
          event.type === "item:reacted" ||
          event.type === "item:pinned"
        ) {
          const allowed = await store.canAccessScope(
            user.id,
            user.role,
            event.scopeType,
            event.scopeId
          );
          if (allowed) send(event);
          return;
        }

        send(event);
      });

      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {}
      }, 20_000);
    },
    cancel() {
      if (unsubscribe) unsubscribe();
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  req.signal.addEventListener("abort", () => {
    if (unsubscribe) unsubscribe();
    if (heartbeat) clearInterval(heartbeat);
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
