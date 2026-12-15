"use client";

export interface NotifPrefs {
  quietHoursEnabled: boolean;
  quietStartHour: number; // 21 (9 PM)
  quietEndHour: number; // 7 (7 AM)
  mutedChannelKeys: string[]; // `${scopeType}:${scopeId}`
  urgentChannelKeys: string[];
}

const DEFAULT_PREFS: NotifPrefs = {
  quietHoursEnabled: false,
  quietStartHour: 21,
  quietEndHour: 7,
  mutedChannelKeys: [],
  urgentChannelKeys: [],
};

export function loadNotifPrefs(userId: string): NotifPrefs {
  if (typeof localStorage === "undefined") return DEFAULT_PREFS;
  try {
    const raw = localStorage.getItem(`n97_notif_prefs_${userId}`);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotifPrefs>;
    return {
      quietHoursEnabled: Boolean(parsed.quietHoursEnabled),
      quietStartHour: Number(parsed.quietStartHour ?? 21),
      quietEndHour: Number(parsed.quietEndHour ?? 7),
      mutedChannelKeys: Array.isArray(parsed.mutedChannelKeys)
        ? parsed.mutedChannelKeys.map(String)
        : [],
      urgentChannelKeys: Array.isArray(parsed.urgentChannelKeys)
        ? parsed.urgentChannelKeys.map(String)
        : [],
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveNotifPrefs(userId: string, prefs: NotifPrefs): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(`n97_notif_prefs_${userId}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function isWithinQuietHours(prefs: NotifPrefs, now = new Date()): boolean {
  if (!prefs.quietHoursEnabled) return false;
  const h = now.getHours();
  if (prefs.quietStartHour > prefs.quietEndHour) {
    return h >= prefs.quietStartHour || h < prefs.quietEndHour;
  }
  return h >= prefs.quietStartHour && h < prefs.quietEndHour;
}

export function shouldNotifyChannel(params: {
  prefs: NotifPrefs;
  channelKey: string;
  isUrgentOrAdminMention?: boolean;
}): boolean {
  if (params.prefs.mutedChannelKeys.includes(params.channelKey)) {
    return false;
  }
  if (params.prefs.urgentChannelKeys.includes(params.channelKey) || params.isUrgentOrAdminMention) {
    return true;
  }
  if (isWithinQuietHours(params.prefs)) {
    return false;
  }
  return true;
}
