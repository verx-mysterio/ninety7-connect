import * as webpush from "web-push";
import type { DataStore } from "@/lib/store";
import type { ItemWithSender } from "@/lib/types";

let configured = false;

function ensureVapid(): boolean {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:admin@ninety7.local";
  if (!pub || !priv) return false;
  if (!configured) {
    webpush.setVapidDetails(subject, pub, priv);
    configured = true;
  }
  return true;
}

export async function sendPushForItem(store: DataStore, item: ItemWithSender): Promise<void> {
  if (!ensureVapid()) return;
  try {
    const subs = await store.listPushSubscriptionsForScope(
      item.scopeType,
      item.scopeId,
      item.scopeType === "personal" ? undefined : item.senderUserId
    );
    if (subs.length === 0) return;

    const payload = JSON.stringify({
      title: `${item.senderName} · Ninety7 Connect`,
      body: item.fileName
        ? `Shared ${item.fileName}`
        : item.textContent?.slice(0, 120) || "New shared item",
      url: "/",
    });

    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload
          );
        } catch (err: unknown) {
          const status = (err as { statusCode?: number })?.statusCode;
          if (status === 404 || status === 410) {
            await store.deletePushSubscription(sub.endpoint);
          }
        }
      })
    );
  } catch {
    // Web push failures should never fail item creation
  }
}
