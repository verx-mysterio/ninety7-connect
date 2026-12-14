"use client";

import { createClient } from "@supabase/supabase-js";
import {
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Crown,
  FileArchive,
  FolderOpen,
  HardDrive,
  Hash,
  History,
  Laptop,
  Loader2,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  Moon,
  Pin,
  QrCode,
  RefreshCw,
  Search,
  Shield,
  Smartphone,
  Star,
  Sun,
  UploadCloud,
  User as UserIcon,
  UserPlus,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getMemoryCachedChannel,
  readCachedChannel,
  writeCachedChannel,
} from "@/lib/chat-cache";
import { uploadAndCreateItem } from "@/lib/client-upload";
import { hasAnyAdminPermission, type PermissionKey } from "@/lib/permissions";
import {
  type ChatWallpaperId,
  playNotificationChime,
  SOUND_PREF_KEY,
  WALLPAPER_PREF_KEY,
} from "@/lib/sound";
import type {
  BootstrapPayload,
  ItemType,
  ItemWithSender,
  RealtimeEvent,
  ScopeType,
} from "@/lib/types";
import { canonicalDmScopeId, formatBytes } from "@/lib/utils";
import { AdminPanel } from "./AdminPanel";
import { AppsDownloadModal } from "./AppsDownloadModal";
import { ChannelMediaDrawer } from "./ChannelMediaDrawer";
import { ChatMessageRow } from "./ChatMessageRow";
import { ComposerBar } from "./ComposerBar";
import { ForwardModal } from "./ForwardModal";
import { GlobalSearchModal } from "./GlobalSearchModal";
import { InviteView } from "./InviteView";
import { LinkDeviceModal } from "./LinkDeviceModal";
import { PinSettingsModal } from "./PinModal";
import { PollModal } from "./PollModal";
import { PreviewModal } from "./PreviewModal";
import { ProfileView } from "./ProfileView";
import { ScanToPdfModal } from "./ScanToPdfModal";
import { ShareLinkModal } from "./ShareLinkModal";
import { StarredDrawer } from "./StarredDrawer";

interface WorkspaceAppProps {
  bootstrap: BootstrapPayload;
  onRefreshBootstrap: () => Promise<void>;
  onRevoked: () => void;
  onLockNow: () => void;
}

type NavTab = "my_devices" | "rooms" | "invite" | "profile";

type ActiveChannel = {
  scopeType: ScopeType;
  scopeId: string;
  title: string;
  subtitle: string;
};

type FilterChip = "all" | ItemType;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const AVATAR_COLORS = [
  "bg-emerald-500",
  "bg-sky-500",
  "bg-indigo-500",
  "bg-amber-500",
  "bg-rose-500",
  "bg-violet-500",
  "bg-teal-500",
];

function avatarColorFor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function formatDateSeparator(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const todayKey = now.toDateString();
  const yesterday = new Date(now.getTime() - 86_400_000).toDateString();
  const key = date.toDateString();
  if (key === todayKey) return "Today";
  if (key === yesterday) return "Yesterday";
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function isUserOnline(lastSeenAt?: string | null): boolean {
  if (!lastSeenAt) return false;
  return Date.now() - new Date(lastSeenAt).getTime() < 3 * 60_000;
}

export function WorkspaceApp({
  bootstrap,
  onRefreshBootstrap,
  onRevoked,
  onLockNow,
}: WorkspaceAppProps) {
  const user = bootstrap.user!;
  const device = bootstrap.device!;
  const workspace = bootstrap.workspace!;

  const hasPerm = useCallback(
    (perm: PermissionKey) =>
      user.role === "admin" || (user.permissions || []).includes(perm),
    [user.role, user.permissions]
  );

  const canSendText = hasPerm("send_text");
  const canUploadFiles = hasPerm("upload_files");
  const canDirectMsg = hasPerm("direct_messages");
  const canManageInvites = hasPerm("manage_invites");
  const showAdminConsole =
    user.role === "admin" || hasAnyAdminPermission(user.permissions || []);

  const [navTab, setNavTab] = useState<NavTab>("my_devices");
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [chatListQuery, setChatListQuery] = useState("");
  const [showInChatSearch, setShowInChatSearch] = useState(false);

  const [channel, setChannel] = useState<ActiveChannel>({
    scopeType: "personal",
    scopeId: user.id,
    title: "My Devices",
    subtitle: `Synced across your ${bootstrap.myDevices.length} linked device(s)`,
  });

  // Remember last selected room/DM so switching back to Rooms keeps it open
  const lastRoomChannelRef = useRef<ActiveChannel | null>(null);

  const [items, setItems] = useState<ItemWithSender[]>([]);
  const [hasMoreItems, setHasMoreItems] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadingItems, setLoadingItems] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<FilterChip>("all");

  // Pull-to-refresh gesture state
  const [pullDistance, setPullDistance] = useState(0);
  const pullStartYRef = useRef<number | null>(null);
  const mousePullingRef = useRef(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const skipNextAutoScrollRef = useRef(false);

  const [sending, setSending] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const [previewItem, setPreviewItem] = useState<ItemWithSender | null>(null);
  const [devicesModalOpen, setDevicesModalOpen] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [mediaDrawerOpen, setMediaDrawerOpen] = useState(false);
  const [appsModalOpen, setAppsModalOpen] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [starredDrawerOpen, setStarredDrawerOpen] = useState(false);
  const [pollModalOpen, setPollModalOpen] = useState(false);
  const [shareItem, setShareItem] = useState<ItemWithSender | null>(null);
  const [forwardingItem, setForwardingItem] = useState<ItemWithSender | null>(null);
  const [replyingTo, setReplyingTo] = useState<ItemWithSender | null>(null);
  const [pinnedBannerOpen, setPinnedBannerOpen] = useState(true);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [zipping, setZipping] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [wallpaper, setWallpaper] = useState<ChatWallpaperId>("default");
  const [typingLabel, setTypingLabel] = useState<string | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingScrollItemIdRef = useRef<string | null>(null);
  const [unreadMap, setUnreadMap] = useState<Record<string, number>>(
    bootstrap.unreadCounts || {}
  );
  const [sseConnected, setSseConnected] = useState(false);

  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const channelRef = useRef(channel);
  channelRef.current = channel;
  const alertsRef = useRef(alertsEnabled);
  alertsRef.current = alertsEnabled;
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    setSoundEnabled(localStorage.getItem(SOUND_PREF_KEY) !== "0");
    const wp = localStorage.getItem(WALLPAPER_PREF_KEY) as ChatWallpaperId | null;
    if (wp && ["default", "mint", "sky", "cream", "midnight"].includes(wp)) {
      setWallpaper(wp);
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setGlobalSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (bootstrap.unreadCounts) {
      setUnreadMap(bootstrap.unreadCounts);
    }
  }, [bootstrap.unreadCounts]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const tabParam = new URLSearchParams(window.location.search).get("tab");
    if (tabParam === "rooms" && bootstrap.rooms.length > 0) {
      const first = bootstrap.rooms[0];
      const next: ActiveChannel = {
        scopeType: "room",
        scopeId: first.id,
        title: first.name,
        subtitle: first.description || "Office room",
      };
      lastRoomChannelRef.current = next;
      setChannel(next);
      setNavTab("rooms");
    }
  }, [bootstrap.rooms]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 2400);
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem("n97_theme");
    const isDark = saved === "dark";
    setDarkMode(isDark);
    document.documentElement.classList.toggle("dark", isDark);
  }, []);

  const toggleDarkMode = () => {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("n97_theme", next ? "dark" : "light");
  };

  useEffect(() => {
    if (
      channel.scopeType === "room" &&
      !bootstrap.rooms.some((r) => r.id === channel.scopeId)
    ) {
      const fallback: ActiveChannel = {
        scopeType: "personal",
        scopeId: user.id,
        title: "My Devices",
        subtitle: `Synced across your ${bootstrap.myDevices.length} linked device(s)`,
      };
      setChannel(fallback);
      lastRoomChannelRef.current = null;
      setNavTab("my_devices");
      showToast("Room was removed — switched to My Devices");
    }
  }, [bootstrap.rooms, bootstrap.myDevices.length, channel.scopeId, channel.scopeType, showToast, user.id]);

  useEffect(() => {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      setAlertsEnabled(true);
    }
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const fetchItems = useCallback(
    async (target: ActiveChannel, filter: FilterChip, query: string, silent = false) => {
      const canUseCache = filter === "all" && !query.trim();
      let showedCached = false;

      if (!silent && canUseCache) {
        const memCached = getMemoryCachedChannel(target.scopeType, target.scopeId);
        if (memCached) {
          setItems(memCached.items);
          setHasMoreItems(memCached.hasMore);
          setLoadingItems(false);
          showedCached = true;
        } else {
          const idbCached = await readCachedChannel(target.scopeType, target.scopeId);
          if (
            idbCached &&
            channelRef.current.scopeType === target.scopeType &&
            channelRef.current.scopeId === target.scopeId
          ) {
            setItems(idbCached.items);
            setHasMoreItems(idbCached.hasMore);
            setLoadingItems(false);
            showedCached = true;
          }
        }
      }

      if (!silent && !showedCached) {
        setLoadingItems(true);
      }

      try {
        const params = new URLSearchParams({
          scopeType: target.scopeType,
          scopeId: target.scopeId,
          itemType: filter,
          q: query,
          limit: "50",
        });
        const res = await fetch(`/api/items?${params.toString()}`, { cache: "no-store" });
        if (res.status === 401) {
          const err = await res.json().catch(() => ({}));
          if (err.revoked) {
            onRevoked();
            return;
          }
        }
        if (res.ok) {
          const data = (await res.json()) as { items: ItemWithSender[]; hasMore?: boolean };
          if (
            channelRef.current.scopeType !== target.scopeType ||
            channelRef.current.scopeId !== target.scopeId
          ) {
            return;
          }
          const nextHasMore = Boolean(data.hasMore);
          setItems(data.items);
          setHasMoreItems(nextHasMore);
          if (canUseCache) {
            writeCachedChannel(target.scopeType, target.scopeId, data.items, nextHasMore).catch(
              () => {}
            );
          }
          setUnreadMap((prev) => {
            const key = `${target.scopeType}:${target.scopeId}`;
            if (!prev[key]) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
          });
        }
      } finally {
        if (!silent) setLoadingItems(false);
      }
    },
    [onRevoked]
  );

  const loadOlderItems = useCallback(async () => {
    if (loadingOlder || !hasMoreItems || items.length === 0) return;
    const target = channelRef.current;
    const oldest = items[items.length - 1];
    if (!oldest) return;

    const container = scrollContainerRef.current;
    const prevHeight = container?.scrollHeight || 0;

    setLoadingOlder(true);
    try {
      const params = new URLSearchParams({
        scopeType: target.scopeType,
        scopeId: target.scopeId,
        itemType: typeFilter,
        q: searchQuery,
        before: oldest.createdAt,
        limit: "50",
      });
      const res = await fetch(`/api/items?${params.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { items: ItemWithSender[]; hasMore?: boolean };
        if (
          channelRef.current.scopeType !== target.scopeType ||
          channelRef.current.scopeId !== target.scopeId
        ) {
          return;
        }
        skipNextAutoScrollRef.current = true;
        setHasMoreItems(Boolean(data.hasMore));
        setItems((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          const merged = [...prev, ...data.items.filter((d) => !seen.has(d.id))];
          if (typeFilter === "all" && !searchQuery.trim()) {
            writeCachedChannel(
              target.scopeType,
              target.scopeId,
              merged,
              Boolean(data.hasMore)
            ).catch(() => {});
          }
          return merged;
        });
        requestAnimationFrame(() => {
          if (container) {
            const delta = container.scrollHeight - prevHeight;
            container.scrollTop += delta;
          }
        });
      }
    } finally {
      setLoadingOlder(false);
    }
  }, [hasMoreItems, items, loadingOlder, searchQuery, typeFilter]);

  useEffect(() => {
    if (navTab === "my_devices" || navTab === "rooms") {
      fetchItems(channel, typeFilter, searchQuery);
    }
  }, [channel, typeFilter, searchQuery, navTab, fetchItems]);

  const triggerRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([
        fetchItems(channelRef.current, typeFilter, searchQuery, true),
        onRefreshBootstrap(),
        new Promise((r) => setTimeout(r, 450)),
      ]);
      showToast("Refreshed");
    } finally {
      setRefreshing(false);
      setPullDistance(0);
    }
  }, [fetchItems, onRefreshBootstrap, refreshing, searchQuery, showToast, typeFilter]);

  const handleRealtimeEvent = useCallback(
    (event: RealtimeEvent) => {
      if (event.type === "connected") {
        setSseConnected(true);
        return;
      }
      if (event.type === "device:revoked" && event.deviceId === device.id) {
        onRevoked();
        return;
      }
      if (event.type === "user:revoked" && event.userId === user.id) {
        onRevoked();
        return;
      }
      if (event.type === "typing") {
        const cur = channelRef.current;
        if (
          event.userId !== user.id &&
          event.scopeType === cur.scopeType &&
          event.scopeId === cur.scopeId
        ) {
          setTypingLabel(`${event.userName} is typing...`);
          if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
          typingTimerRef.current = setTimeout(() => setTypingLabel(null), 3200);
        }
        return;
      }
      if (event.type === "item:created") {
        const cur = channelRef.current;
        if (
          event.item.scopeType === cur.scopeType &&
          event.item.scopeId === cur.scopeId
        ) {
          setItems((prev) =>
            prev.some((i) => i.id === event.item.id) ? prev : [event.item, ...prev]
          );
          if (event.item.senderUserId === user.id) {
            setTypingLabel(null);
          }
        } else if (event.item.senderUserId !== user.id) {
          const k = `${event.item.scopeType}:${event.item.scopeId}`;
          setUnreadMap((prev) => ({ ...prev, [k]: (prev[k] || 0) + 1 }));
        }
        if (event.item.senderDeviceId !== device.id) {
          playNotificationChime();
        }
        if (
          alertsRef.current &&
          event.item.senderDeviceId !== device.id &&
          typeof Notification !== "undefined" &&
          Notification.permission === "granted"
        ) {
          const body = event.item.fileName
            ? `Shared ${event.item.fileName}`
            : event.item.textContent?.slice(0, 100) || "New shared item";
          new Notification(`${event.item.senderName} · Ninety7 Connect`, {
            body,
            icon: "/icon-192.png",
          });
        }
        return;
      }
      if (event.type === "item:pinned") {
        const cur = channelRef.current;
        if (event.scopeType === cur.scopeType && event.scopeId === cur.scopeId) {
          setItems((prev) =>
            prev.map((i) =>
              i.id === event.itemId
                ? { ...i, pinnedAt: event.pinnedAt, pinnedBy: event.pinnedBy }
                : i
            )
          );
        }
        return;
      }
      if (event.type === "item:reacted") {
        const cur = channelRef.current;
        if (event.scopeType === cur.scopeType && event.scopeId === cur.scopeId) {
          setItems((prev) =>
            prev.map((i) =>
              i.id === event.itemId ? { ...i, reactions: event.reactions } : i
            )
          );
        }
        return;
      }
      if (event.type === "item:acked") {
        const cur = channelRef.current;
        if (event.scopeType === cur.scopeType && event.scopeId === cur.scopeId) {
          setItems((prev) =>
            prev.map((i) => (i.id === event.itemId ? { ...i, acks: event.acks } : i))
          );
        }
        return;
      }
      if (event.type === "item:voted") {
        const cur = channelRef.current;
        if (event.scopeType === cur.scopeType && event.scopeId === cur.scopeId) {
          setItems((prev) =>
            prev.map((i) => (i.id === event.itemId ? { ...i, poll: event.poll } : i))
          );
        }
        return;
      }
      if (event.type === "item:deleted") {
        const cur = channelRef.current;
        if (event.scopeType === cur.scopeType && event.scopeId === cur.scopeId) {
          setItems((prev) => prev.filter((i) => i.id !== event.itemId));
        }
        return;
      }
      if (event.type === "workspace:updated") {
        onRefreshBootstrap().catch(() => {});
      }
    },
    [device.id, onRefreshBootstrap, onRevoked, user.id]
  );

  useEffect(() => {
    const source = new EventSource("/api/stream");
    source.onopen = () => setSseConnected(true);
    source.onerror = () => setSseConnected(false);

    source.onmessage = (ev) => {
      try {
        const event = JSON.parse(ev.data) as RealtimeEvent;
        if (
          (event.type === "device:revoked" && event.deviceId === device.id) ||
          (event.type === "user:revoked" && event.userId === user.id)
        ) {
          source.close();
        }
        handleRealtimeEvent(event);
      } catch {
        // Ignore malformed event
      }
    };

    return () => {
      source.close();
      setSseConnected(false);
    };
  }, [device.id, user.id, handleRealtimeEvent]);

  // Cross-instance Supabase Realtime Broadcast subscription (zero-refresh live sync on Vercel)
  useEffect(() => {
    if (!bootstrap.supabaseUrl || !bootstrap.supabaseAnonKey) return;
    try {
      const sb = createClient(bootstrap.supabaseUrl, bootstrap.supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const ch = sb
        .channel("n97-workspace-sync")
        .on("broadcast", { event: "sync" }, ({ payload }) => {
          if (payload) {
            handleRealtimeEvent(payload as RealtimeEvent);
          }
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") setSseConnected(true);
        });
      return () => {
        sb.removeChannel(ch).catch(() => {});
      };
    } catch {
      return;
    }
  }, [bootstrap.supabaseUrl, bootstrap.supabaseAnonKey, handleRealtimeEvent]);

  // Silent zero-flicker delta sync when returning to tab or while viewing chat
  useEffect(() => {
    const syncDelta = async () => {
      if (
        typeof document === "undefined" ||
        document.visibilityState !== "visible" ||
        (navTab !== "my_devices" && navTab !== "rooms") ||
        refreshing ||
        loadingItems ||
        typeFilter !== "all" ||
        searchQuery.trim() !== ""
      ) {
        return;
      }
      const cur = channelRef.current;
      const latest = itemsRef.current[0]?.createdAt;
      if (!latest) return;
      try {
        const params = new URLSearchParams({
          scopeType: cur.scopeType,
          scopeId: cur.scopeId,
          since: latest,
          limit: "30",
        });
        const res = await fetch(`/api/items?${params.toString()}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { items?: ItemWithSender[] };
        const incoming = data.items || [];
        if (incoming.length === 0) return;
        if (
          channelRef.current.scopeType !== cur.scopeType ||
          channelRef.current.scopeId !== cur.scopeId
        ) {
          return;
        }
        setItems((prev) => {
          const existing = new Set(prev.map((p) => p.id));
          const brandNew = incoming.filter((i) => !existing.has(i.id));
          if (brandNew.length === 0) return prev;
          if (brandNew.some((i) => i.senderDeviceId !== device.id)) {
            playNotificationChime();
          }
          const merged = [...brandNew, ...prev];
          writeCachedChannel(cur.scopeType, cur.scopeId, merged, hasMoreItems).catch(() => {});
          return merged;
        });
      } catch {
        // Silent background check
      }
    };

    const onFocusOrVis = () => {
      if (document.visibilityState === "visible") {
        syncDelta();
      }
    };

    window.addEventListener("focus", onFocusOrVis);
    document.addEventListener("visibilitychange", onFocusOrVis);
    const timer = setInterval(syncDelta, 5500);

    return () => {
      window.removeEventListener("focus", onFocusOrVis);
      document.removeEventListener("visibilitychange", onFocusOrVis);
      clearInterval(timer);
    };
  }, [device.id, hasMoreItems, loadingItems, navTab, refreshing, searchQuery, typeFilter]);

  useEffect(() => {
    const targetId = pendingScrollItemIdRef.current;
    if (!targetId || loadingItems) return;
    const el = document.getElementById(`item-${targetId}`);
    if (el) {
      pendingScrollItemIdRef.current = null;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [items, loadingItems]);

  const orderedItems = useMemo(() => [...items].reverse(), [items]);

  const scrollToBottom = useCallback((smooth = false) => {
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto" });
    });
  }, []);

  useEffect(() => {
    if (!loadingItems && (navTab === "my_devices" || navTab === "rooms")) {
      scrollToBottom(false);
    }
  }, [channel.scopeType, channel.scopeId, loadingItems, navTab, scrollToBottom]);

  // Pull-to-refresh touch & mouse drag handlers
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const el = scrollContainerRef.current;
    if (!el || el.scrollTop > 0 || refreshing) return;
    pullStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pullStartYRef.current === null || refreshing) return;
    const el = scrollContainerRef.current;
    if (!el || el.scrollTop > 0) {
      pullStartYRef.current = null;
      setPullDistance(0);
      return;
    }
    const delta = e.touches[0].clientY - pullStartYRef.current;
    if (delta > 0) {
      setPullDistance(Math.min(88, delta * 0.5));
    } else {
      setPullDistance(0);
    }
  };

  const handleTouchEnd = () => {
    if (pullStartYRef.current === null) return;
    pullStartYRef.current = null;
    if (pullDistance >= 58) {
      triggerRefresh();
    } else {
      setPullDistance(0);
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (["INPUT", "TEXTAREA", "BUTTON", "A", "VIDEO", "IMG"].includes(tag)) return;
    const el = scrollContainerRef.current;
    if (!el || el.scrollTop > 0 || refreshing) return;
    mousePullingRef.current = true;
    pullStartYRef.current = e.clientY;
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!mousePullingRef.current || pullStartYRef.current === null || refreshing) return;
    const el = scrollContainerRef.current;
    if (!el || el.scrollTop > 0) {
      mousePullingRef.current = false;
      pullStartYRef.current = null;
      setPullDistance(0);
      return;
    }
    const delta = e.clientY - pullStartYRef.current;
    if (delta > 8) {
      setPullDistance(Math.min(88, delta * 0.5));
    }
  };

  const handleMouseUp = () => {
    if (!mousePullingRef.current) return;
    mousePullingRef.current = false;
    pullStartYRef.current = null;
    if (pullDistance >= 58) {
      triggerRefresh();
    } else {
      setPullDistance(0);
    }
  };

  const otherStaff = useMemo(
    () => bootstrap.staff.filter((s) => s.id !== user.id && s.status === "active"),
    [bootstrap.staff, user.id]
  );

  const filteredRooms = useMemo(() => {
    const q = chatListQuery.trim().toLowerCase();
    if (!q) return bootstrap.rooms;
    return bootstrap.rooms.filter(
      (r) => r.name.toLowerCase().includes(q) || r.description.toLowerCase().includes(q)
    );
  }, [bootstrap.rooms, chatListQuery]);

  const filteredStaff = useMemo(() => {
    const q = chatListQuery.trim().toLowerCase();
    if (!q) return otherStaff;
    return otherStaff.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.title.toLowerCase().includes(q) ||
        s.roleName.toLowerCase().includes(q)
    );
  }, [otherStaff, chatListQuery]);

  const handleSwitchNavTab = (tab: NavTab) => {
    setNavTab(tab);
    setErrorBanner(null);

    if (tab === "my_devices") {
      setChannel({
        scopeType: "personal",
        scopeId: user.id,
        title: "My Devices",
        subtitle: `Synced across your ${bootstrap.myDevices.length} linked device(s)`,
      });
      setMobileChatOpen(false);
      return;
    }

    if (tab === "rooms") {
      if (lastRoomChannelRef.current) {
        setChannel(lastRoomChannelRef.current);
      } else if (bootstrap.rooms.length > 0) {
        const first = bootstrap.rooms[0];
        const next: ActiveChannel = {
          scopeType: "room",
          scopeId: first.id,
          title: first.name,
          subtitle: first.description || "Office room",
        };
        lastRoomChannelRef.current = next;
        setChannel(next);
      }
      setMobileChatOpen(false);
    }
  };

  const selectRoomOrDm = (next: ActiveChannel) => {
    lastRoomChannelRef.current = next;
    setChannel(next);
    setNavTab("rooms");
    setMobileChatOpen(true);
    setErrorBanner(null);
    setReplyingTo(null);
    setSelectMode(false);
    setSelectedIds([]);
  };

  const handleSendText = useCallback(
    async (trimmed: string, replyToItemId?: string, allowAck?: boolean): Promise<boolean> => {
      if (!trimmed || sending || !canSendText) return false;
      setSending(true);
      setErrorBanner(null);
      try {
        const res = await fetch("/api/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scopeType: channel.scopeType,
            scopeId: channel.scopeId,
            textContent: trimmed,
            replyToItemId,
            allowAck: Boolean(allowAck),
          }),
        });
        if (res.status === 401) {
          const err = await res.json().catch(() => ({}));
          if (err.revoked) {
            onRevoked();
            return false;
          }
        }
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || "Failed to send");
        }
        const data = (await res.json()) as { item: ItemWithSender };
        setReplyingTo(null);
        setItems((prev) => {
          const next = prev.some((i) => i.id === data.item.id) ? prev : [data.item, ...prev];
          writeCachedChannel(channel.scopeType, channel.scopeId, next, hasMoreItems).catch(
            () => {}
          );
          return next;
        });
        scrollToBottom(true);
        return true;
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : "Failed to send message");
        return false;
      } finally {
        setSending(false);
      }
    },
    [canSendText, channel.scopeId, channel.scopeType, hasMoreItems, onRevoked, scrollToBottom, sending]
  );

  const handleUploadFiles = async (files: File[]) => {
    if (files.length === 0 || !canUploadFiles) return;
    setSending(true);
    setErrorBanner(null);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setUploadStatus(`Uploading ${i + 1}/${files.length}: ${file.name}`);
        const created = await uploadAndCreateItem({
          scopeType: channel.scopeType,
          scopeId: channel.scopeId,
          file,
        });
        setItems((prev) => (prev.some((item) => item.id === created.id) ? prev : [created, ...prev]));
      }
      await onRefreshBootstrap();
      showToast(files.length > 1 ? `Shared ${files.length} files` : "File sent");
      scrollToBottom(true);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadStatus(null);
      setSending(false);
    }
  };

  const handleToggleSelect = useCallback((itemId: string, selected: boolean) => {
    setSelectedIds((prev) =>
      selected ? (prev.includes(itemId) ? prev : [...prev, itemId]) : prev.filter((id) => id !== itemId)
    );
  }, []);

  const handleCopiedToast = useCallback(() => {
    showToast("Copied to clipboard");
  }, [showToast]);

  const handleToggleReaction = useCallback(async (itemId: string, reaction = "super_fire") => {
    const res = await fetch(`/api/items/${itemId}/react`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reaction }),
    });
    if (res.ok) {
      const data = (await res.json()) as { reactions: ItemWithSender["reactions"] };
      setItems((prev) =>
        prev.map((i) => (i.id === itemId ? { ...i, reactions: data.reactions } : i))
      );
    }
  }, []);

  const handleDeleteItem = useCallback(
    async (itemId: string) => {
      const res = await fetch(`/api/items/${itemId}`, { method: "DELETE" });
      if (res.ok) {
        setItems((prev) => prev.filter((i) => i.id !== itemId));
        setSelectedIds((prev) => prev.filter((id) => id !== itemId));
        onRefreshBootstrap().catch(() => {});
        showToast("Deleted");
      } else {
        const err = await res.json().catch(() => ({}));
        setErrorBanner(err.error || "Could not delete item");
      }
    },
    [onRefreshBootstrap, showToast]
  );

  const handleTogglePin = useCallback(
    async (itemId: string) => {
      const res = await fetch(`/api/items/${itemId}/pin`, { method: "POST" });
      if (res.ok) {
        const data = (await res.json()) as { pinnedAt: string | null; pinnedBy: string | null };
        setItems((prev) =>
          prev.map((i) =>
            i.id === itemId ? { ...i, pinnedAt: data.pinnedAt, pinnedBy: data.pinnedBy } : i
          )
        );
        showToast(data.pinnedAt ? "Pinned to channel" : "Unpinned");
      } else {
        const err = await res.json().catch(() => ({}));
        setErrorBanner(err.error || "Could not update pin");
      }
    },
    [showToast]
  );

  const handleToggleAck = useCallback(async (itemId: string) => {
    const res = await fetch(`/api/items/${itemId}/ack`, { method: "POST" });
    if (res.ok) {
      const data = (await res.json()) as { acks: ItemWithSender["acks"] };
      setItems((prev) => prev.map((i) => (i.id === itemId ? { ...i, acks: data.acks } : i)));
    }
  }, []);

  const handleVotePoll = useCallback(async (itemId: string, optionId: string) => {
    const res = await fetch(`/api/items/${itemId}/vote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ optionId }),
    });
    if (res.ok) {
      const data = (await res.json()) as { poll: ItemWithSender["poll"] };
      setItems((prev) => prev.map((i) => (i.id === itemId ? { ...i, poll: data.poll } : i)));
    }
  }, []);

  const handleToggleStar = useCallback(
    async (itemId: string) => {
      const res = await fetch(`/api/items/${itemId}/star`, { method: "POST" });
      if (res.ok) {
        const data = (await res.json()) as { starred: boolean };
        setItems((prev) =>
          prev.map((i) => (i.id === itemId ? { ...i, starredByMe: data.starred } : i))
        );
        showToast(data.starred ? "Saved to Starred Vault" : "Removed from Starred Vault");
      }
    },
    [showToast]
  );

  const handleCreatePoll = async (question: string, options: string[]) => {
    const res = await fetch("/api/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scopeType: channel.scopeType,
        scopeId: channel.scopeId,
        pollQuestion: question,
        pollOptions: options,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { item: ItemWithSender };
      setItems((prev) => (prev.some((i) => i.id === data.item.id) ? prev : [data.item, ...prev]));
      scrollToBottom(true);
      showToast("Poll posted");
    } else {
      const err = await res.json().catch(() => ({}));
      setErrorBanner(err.error || "Failed to post poll");
    }
  };

  const handleTyping = useCallback(() => {
    fetch("/api/typing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scopeType: channelRef.current.scopeType,
        scopeId: channelRef.current.scopeId,
      }),
    }).catch(() => {});
  }, []);

  const handleJumpToItem = useCallback(
    (scopeType: ScopeType, scopeId: string, title: string, subtitle: string, itemId: string) => {
      pendingScrollItemIdRef.current = itemId;
      if (scopeType === "personal") {
        setChannel({
          scopeType: "personal",
          scopeId: user.id,
          title: "My Devices",
          subtitle: `Synced across your ${bootstrap.myDevices.length} linked device(s)`,
        });
        setNavTab("my_devices");
      } else {
        const next: ActiveChannel = { scopeType, scopeId, title, subtitle };
        lastRoomChannelRef.current = next;
        setChannel(next);
        setNavTab("rooms");
        setMobileChatOpen(true);
      }
    },
    [bootstrap.myDevices.length, user.id]
  );

  const handleDownloadZip = async () => {
    if (selectedIds.length === 0 || zipping) return;
    setZipping(true);
    try {
      const res = await fetch("/api/files/zip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemIds: selectedIds }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "ZIP download failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ninety7-files-${Date.now()}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`Downloaded ZIP (${selectedIds.length} files)`);
      setSelectMode(false);
      setSelectedIds([]);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "ZIP failed");
    } finally {
      setZipping(false);
    }
  };

  const subscribePushIfConfigured = async () => {
    if (
      !bootstrap.vapidPublicKey ||
      typeof navigator === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      return;
    }
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(bootstrap.vapidPublicKey),
        }));
      const json = sub.toJSON();
      if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
        await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            endpoint: json.endpoint,
            keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
          }),
        });
      }
    } catch {
      // Fallback gracefully to in-app Notification API
    }
  };

  const toggleAlerts = async () => {
    if (typeof Notification === "undefined") {
      setErrorBanner("Desktop notifications are not supported in this browser.");
      return;
    }
    if (Notification.permission === "granted") {
      const next = !alertsEnabled;
      setAlertsEnabled(next);
      if (next) {
        await subscribePushIfConfigured();
        showToast("Notifications enabled");
      } else if ("serviceWorker" in navigator) {
        try {
          const reg = await navigator.serviceWorker.ready;
          const sub = await reg.pushManager?.getSubscription();
          if (sub) {
            await fetch("/api/push/subscribe", {
              method: "DELETE",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ endpoint: sub.endpoint }),
            });
            await sub.unsubscribe();
          }
        } catch {
          // Ignore unsubscribe failure
        }
        showToast("Notifications muted");
      }
      return;
    }
    const perm = await Notification.requestPermission();
    const granted = perm === "granted";
    setAlertsEnabled(granted);
    if (granted) {
      await subscribePushIfConfigured();
      showToast("Notifications enabled");
    }
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const filterOptions: Array<{ key: FilterChip; label: string }> = [
    { key: "all", label: "All" },
    { key: "text", label: "Text" },
    { key: "image", label: "Photos" },
    { key: "video", label: "Videos" },
    { key: "audio", label: "Audio" },
    { key: "pdf", label: "PDFs" },
    { key: "file", label: "Files" },
  ];

  const isDmBlocked = channel.scopeType === "dm" && !canDirectMsg;
  const activeRoom =
    channel.scopeType === "room"
      ? bootstrap.rooms.find((r) => r.id === channel.scopeId) || null
      : null;
  const isAnnouncementBlocked = Boolean(activeRoom?.announcementOnly && user.role !== "admin");
  const storage = bootstrap.storageUsage;
  const remPct = storage?.remainingPercent ?? 100;
  const storageBarColor =
    remPct > 30 ? "bg-[#00a884]" : remPct > 10 ? "bg-amber-500" : "bg-rose-500";

  const pinnedItems = useMemo(
    () => orderedItems.filter((i) => Boolean(i.pinnedAt)),
    [orderedItems]
  );

  const totalRoomsUnread = useMemo(
    () =>
      Object.entries(unreadMap)
        .filter(([k]) => k.startsWith("room:") || k.startsWith("dm:"))
        .reduce((acc, [, count]) => acc + (count || 0), 0),
    [unreadMap]
  );

  const navItems: Array<{
    key: NavTab;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
  }> = [
    {
      key: "my_devices",
      label: "My Device",
      icon: <Laptop className="h-5 w-5" />,
      visible: true,
    },
    {
      key: "rooms",
      label: "Rooms",
      icon: <MessageSquare className="h-5 w-5" />,
      visible: true,
    },
    {
      key: "invite",
      label: "Invite",
      icon: <UserPlus className="h-5 w-5" />,
      visible: canManageInvites,
    },
    {
      key: "profile",
      label: "Profile",
      icon: <UserIcon className="h-5 w-5" />,
      visible: true,
    },
  ];

  const renderChatPane = (showBackOnMobile: boolean) => (
    <section className="flex min-w-0 flex-1 flex-col">
      {/* Chat Header */}
      <header className="border-b border-slate-200 bg-[#f0f2f5] px-3 py-2.5 dark:border-slate-800 dark:bg-[#202c33] sm:px-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {showBackOnMobile && (
              <button
                type="button"
                onClick={() => setMobileChatOpen(false)}
                className="rounded-full p-2 text-slate-600 hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10 md:hidden"
                aria-label="Back to rooms"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}

            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${
                channel.scopeType === "personal"
                  ? "bg-indigo-600"
                  : channel.scopeType === "room"
                  ? "bg-sky-600"
                  : avatarColorFor(channel.scopeId)
              }`}
            >
              {channel.scopeType === "personal" ? (
                <Laptop className="h-5 w-5" />
              ) : channel.scopeType === "room" ? (
                <Hash className="h-5 w-5" />
              ) : (
                channel.title.slice(0, 2).toUpperCase()
              )}
            </div>

            <button
              type="button"
              onClick={() => setMediaDrawerOpen(true)}
              className="min-w-0 text-left hover:opacity-80"
              title="View older Media, PDFs, Files & Links"
            >
              <h1 className="truncate text-sm font-bold text-slate-900 dark:text-white sm:text-base">
                {channel.title}
              </h1>
              <p className="truncate text-xs text-slate-500 dark:text-[#8696a0]">
                {typingLabel ? (
                  <span className="font-semibold text-[#00a884]">{typingLabel}</span>
                ) : (
                  <>
                    {channel.subtitle} · Tap for Media &amp; Docs
                  </>
                )}
              </p>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {channel.scopeType === "personal" && (
              <button
                type="button"
                onClick={() => setDevicesModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                title="Pair another phone, laptop, or PC"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Pair Device</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setMediaDrawerOpen(true)}
              className="rounded-full p-2 text-slate-600 transition hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
              title="Media, Docs & Links (Older files)"
              aria-label="Open Media and Docs"
            >
              <FolderOpen className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectMode((v) => !v);
                setSelectedIds([]);
              }}
              className={`rounded-full p-2 transition hover:bg-black/5 dark:hover:bg-white/10 ${
                selectMode ? "bg-[#00a884]/15 text-[#00a884]" : "text-slate-600 dark:text-[#aebac1]"
              }`}
              title={selectMode ? "Exit multi-select" : "Select multiple files to ZIP"}
              aria-label="Select multiple files"
            >
              <CheckSquare className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={triggerRefresh}
              disabled={refreshing}
              className="rounded-full p-2 text-slate-600 transition hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
              title="Refresh chat"
              aria-label="Refresh chat"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin text-[#00a884]" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => setShowInChatSearch((v) => !v)}
              className={`rounded-full p-2 transition hover:bg-black/5 dark:hover:bg-white/10 ${
                showInChatSearch ? "text-[#00a884]" : "text-slate-600 dark:text-[#aebac1]"
              }`}
              title="Search & filter messages"
              aria-label="Search messages"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={toggleAlerts}
              className="rounded-full p-2 text-slate-600 transition hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
              title={alertsEnabled ? "Mute notifications" : "Enable notifications"}
              aria-label="Toggle alerts"
            >
              {alertsEnabled ? (
                <Bell className="h-4 w-4 text-[#00a884]" />
              ) : (
                <BellOff className="h-4 w-4" />
              )}
            </button>
            {user.hasPin && (
              <button
                type="button"
                onClick={onLockNow}
                className="rounded-full p-2 text-[#00a884] transition hover:bg-black/5 dark:hover:bg-white/10"
                title="Lock screen now"
                aria-label="Lock screen"
              >
                <Lock className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Storage Remaining mini bar on My Device tab on mobile */}
        {storage && (
          <div className="mt-2 flex items-center justify-between gap-3 rounded-xl bg-white/70 px-3 py-1.5 text-[11px] dark:bg-[#111b21]/70 md:hidden">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
              <HardDrive className="h-3 w-3 text-[#00a884]" />
              Storage Left: {storage.remainingPercent}%
            </span>
            <span className="text-slate-500 dark:text-[#8696a0]">
              {formatBytes(storage.usedBytes)} / {formatBytes(storage.quotaBytes)}
            </span>
          </div>
        )}

        {showInChatSearch && (
          <div className="mt-2.5 space-y-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-700/70">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search in ${channel.title}...`}
              className="w-full rounded-xl bg-white px-3 py-1.5 text-xs text-slate-800 outline-none focus:ring-1 focus:ring-[#00a884] dark:bg-[#111b21] dark:text-slate-100"
            />
            <div className="flex flex-wrap gap-1.5">
              {filterOptions.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setTypeFilter(opt.key)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    typeFilter === opt.key
                      ? "bg-[#00a884] text-white"
                      : "bg-white text-slate-600 hover:bg-slate-100 dark:bg-[#111b21] dark:text-[#aebac1]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Sticky Collapsible Pinned Circulars Banner */}
        {pinnedItems.length > 0 && (
          <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-2 text-xs dark:border-amber-800/60 dark:bg-amber-950/40">
            <button
              type="button"
              onClick={() => setPinnedBannerOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left font-semibold text-amber-900 dark:text-amber-200"
            >
              <span className="inline-flex items-center gap-1.5">
                <Pin className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                Pinned Circulars ({pinnedItems.length})
              </span>
              {pinnedBannerOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0" />
              )}
            </button>
            {pinnedBannerOpen && (
              <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto">
                {pinnedItems.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1 dark:bg-[#111b21]/80"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        document
                          .getElementById(`item-${p.id}`)
                          ?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }}
                      className="min-w-0 flex-1 truncate text-left text-[11px] font-medium text-slate-800 hover:text-amber-700 dark:text-slate-200 dark:hover:text-amber-300"
                    >
                      <span className="font-bold">{p.senderName}:</span>{" "}
                      {p.fileName || p.textContent?.slice(0, 70) || "Pinned item"}
                    </button>
                    {(channel.scopeType === "personal" ||
                      p.senderUserId === user.id ||
                      hasPerm("delete_any_item") ||
                      hasPerm("create_rooms")) && (
                      <button
                        type="button"
                        onClick={() => handleTogglePin(p.id)}
                        className="shrink-0 text-[10px] font-semibold text-amber-700 hover:underline dark:text-amber-300"
                      >
                        Unpin
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Multi-Select ZIP Download Bar */}
        {selectMode && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/50">
            <span className="font-semibold text-emerald-900 dark:text-emerald-200">
              {selectedIds.length} file(s) selected for ZIP
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedIds.length === 0 || zipping}
                onClick={handleDownloadZip}
                className="inline-flex items-center gap-1 rounded-lg bg-[#00a884] px-3 py-1 font-semibold text-white hover:bg-[#008f6f] disabled:opacity-50"
              >
                <FileArchive className="h-3.5 w-3.5" />
                {zipping ? "Building ZIP..." : "Download ZIP"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectMode(false);
                  setSelectedIds([]);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 dark:border-slate-700 dark:bg-[#202c33] dark:text-slate-200"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Scrollable Chat Canvas with Pull-to-Refresh + Scroll-Up History Pagination */}
      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          if (
            e.currentTarget.scrollTop < 72 &&
            hasMoreItems &&
            !loadingOlder &&
            !loadingItems
          ) {
            loadOlderItems();
          }
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className={`chat-wallpaper ${
          wallpaper !== "default" ? `wallpaper-${wallpaper}` : ""
        } relative flex-1 overflow-y-auto px-3 py-4 sm:px-6`}
      >
        {(pullDistance > 0 || refreshing) && (
          <div
            className="mx-auto mb-3 flex items-center justify-center transition-all"
            style={{
              height: refreshing ? 48 : Math.max(28, pullDistance),
            }}
          >
            <div className="inline-flex items-center gap-2 rounded-full bg-white/95 px-4 py-1.5 text-xs font-semibold text-slate-700 shadow-md dark:bg-[#202c33] dark:text-slate-100">
              <Loader2
                className={`h-4 w-4 text-[#00a884] ${refreshing ? "animate-spin" : ""}`}
                style={
                  !refreshing
                    ? { transform: `rotate(${Math.min(360, pullDistance * 5)}deg)` }
                    : undefined
                }
              />
              <span>
                {refreshing
                  ? "Refreshing chats..."
                  : pullDistance >= 58
                  ? "Release to refresh"
                  : "Pull down to refresh"}
              </span>
            </div>
          </div>
        )}

        {errorBanner && (
          <div className="mx-auto mb-3 flex max-w-3xl items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700 shadow-sm dark:border-rose-900/50 dark:bg-rose-950/80 dark:text-rose-200">
            <span>{errorBanner}</span>
            <button type="button" onClick={() => setErrorBanner(null)}>
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {loadingItems ? (
          <div className="flex flex-col items-center justify-center py-16 text-xs text-slate-500 dark:text-[#8696a0]">
            <Loader2 className="mb-2 h-6 w-6 animate-spin text-[#00a884]" />
            Loading messages...
          </div>
        ) : orderedItems.length === 0 ? (
          <div className="mx-auto mt-10 max-w-sm rounded-2xl bg-white/90 px-5 py-4 text-center text-xs text-slate-600 shadow-xs dark:bg-[#202c33]/90 dark:text-[#aebac1]">
            No messages or files here yet. Send a text, paste a screenshot, or attach photos,
            videos, or PDFs below.
          </div>
        ) : (
          <div className="mx-auto flex max-w-4xl flex-col gap-2.5">
            {hasMoreItems && (
              <div className="mb-1 flex justify-center">
                <button
                  type="button"
                  disabled={loadingOlder}
                  onClick={loadOlderItems}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-4 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-white disabled:opacity-50 dark:bg-[#202c33] dark:text-slate-200"
                >
                  {loadingOlder ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#00a884]" />
                  ) : (
                    <History className="h-3.5 w-3.5 text-[#00a884]" />
                  )}
                  {loadingOlder ? "Loading older messages..." : "Load older messages & files"}
                </button>
              </div>
            )}
            {orderedItems.map((item, idx) => {
              const isMine = item.senderUserId === user.id;
              const canDelete =
                hasPerm("delete_any_item") || (isMine && hasPerm("delete_own_items"));
              const canPinItem =
                channel.scopeType === "personal" ||
                isMine ||
                hasPerm("delete_any_item") ||
                hasPerm("create_rooms");
              const dateLabel = formatDateSeparator(item.createdAt);
              const prevDateLabel =
                idx > 0 ? formatDateSeparator(orderedItems[idx - 1].createdAt) : null;
              const showDateDivider = dateLabel !== prevDateLabel;

              return (
                <div key={item.id} className="space-y-2.5">
                  {showDateDivider && (
                    <div className="my-1 flex justify-center">
                      <span className="rounded-full bg-white/90 px-3 py-0.5 text-[11px] font-semibold text-slate-600 shadow-2xs dark:bg-[#202c33] dark:text-[#8696a0]">
                        {dateLabel}
                      </span>
                    </div>
                  )}
                  <ChatMessageRow
                    item={item}
                    currentUserId={user.id}
                    currentUserName={user.name}
                    canSendText={canSendText}
                    canDelete={canDelete}
                    canPin={canPinItem}
                    selectMode={selectMode}
                    isSelected={selectedIds.includes(item.id)}
                    onToggleSelect={handleToggleSelect}
                    onReply={setReplyingTo}
                    onForward={setForwardingItem}
                    onTogglePin={handleTogglePin}
                    onToggleReaction={handleToggleReaction}
                    onToggleAck={handleToggleAck}
                    onVotePoll={handleVotePoll}
                    onToggleStar={handleToggleStar}
                    onOpenShareLink={setShareItem}
                    onDelete={handleDeleteItem}
                    onPreview={setPreviewItem}
                    onCopied={handleCopiedToast}
                  />
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Bottom Composer (state-isolated for lag-free typing) */}
      <ComposerBar
        channelTitle={channel.title}
        userId={user.id}
        roleName={user.roleName}
        staff={bootstrap.staff}
        isDmBlocked={isDmBlocked}
        isAnnouncementBlocked={isAnnouncementBlocked}
        canSendText={canSendText}
        canUploadFiles={canUploadFiles}
        sending={sending}
        uploadStatus={uploadStatus}
        replyingTo={replyingTo}
        showMobileBottomNavPadding={!showBackOnMobile}
        onCancelReply={() => setReplyingTo(null)}
        onSendText={handleSendText}
        onUploadFiles={handleUploadFiles}
        onOpenScanModal={() => setScanModalOpen(true)}
        onOpenPollModal={() => setPollModalOpen(true)}
        onTyping={handleTyping}
        onError={setErrorBanner}
      />
    </section>
  );

  const showMobileBottomNav = !(navTab === "rooms" && mobileChatOpen);

  return (
    <div
      className="relative flex h-screen overflow-hidden bg-[#eae6df] text-slate-900 dark:bg-[#0b141a] dark:text-slate-100"
      onDragOver={(e) => {
        if (!canUploadFiles || isDmBlocked || (navTab !== "my_devices" && navTab !== "rooms")) {
          return;
        }
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        setDragging(false);
        if (!canUploadFiles || isDmBlocked || (navTab !== "my_devices" && navTab !== "rooms")) {
          return;
        }
        const files = Array.from(e.dataTransfer?.files || []);
        if (files.length > 0) {
          await handleUploadFiles(files);
        }
      }}
    >
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center bg-emerald-950/80 text-white backdrop-blur-xs">
          <UploadCloud className="mb-3 h-14 w-14 text-[#00a884]" />
          <div className="text-xl font-bold">Drop files into {channel.title}</div>
          <div className="mt-1 text-sm text-emerald-200">
            Photos, videos, PDFs, or any document
          </div>
        </div>
      )}

      {/* DESKTOP LEFT NAVIGATION RAIL: My Device | Rooms | Invite (Admin) | Profile */}
      <nav
        aria-label="Primary Navigation"
        className="hidden w-[84px] shrink-0 flex-col items-center justify-between border-r border-slate-200 bg-[#111b21] py-4 text-slate-300 dark:border-slate-800 md:flex"
      >
        <div className="flex w-full flex-col items-center gap-2 px-2">
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#00a884] text-sm font-extrabold text-white shadow-md">
            97
          </div>

          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const active = navTab === item.key;
              const badgeCount = item.key === "rooms" ? totalRoomsUnread : 0;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSwitchNavTab(item.key)}
                  className={`relative flex w-full flex-col items-center gap-1 rounded-2xl px-1.5 py-2.5 text-[11px] font-semibold transition ${
                    active
                      ? "bg-[#00a884]/20 text-[#00a884]"
                      : "text-slate-400 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                  {badgeCount > 0 && (
                    <span className="absolute top-1.5 right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#00a884] px-1 text-[9px] font-bold text-white">
                      {badgeCount > 99 ? "99+" : badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
        </div>

        <div className="flex w-full flex-col items-center gap-2 px-2">
          <button
            type="button"
            onClick={() => setGlobalSearchOpen(true)}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-white/5 hover:text-[#00a884]"
            title="Search all rooms & chats (Ctrl+K)"
            aria-label="Global Search"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setStarredDrawerOpen(true)}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-white/5 hover:text-amber-400"
            title="Starred Vault"
            aria-label="Open Starred Vault"
          >
            <Star className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setAppsModalOpen(true)}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-white/5 hover:text-[#00a884]"
            title="Get Windows & Mobile Apps"
            aria-label="Get Windows and Mobile Apps"
          >
            <Smartphone className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={toggleDarkMode}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-white/5 hover:text-white"
            title={darkMode ? "Light Mode" : "Dark Mode"}
            aria-label="Toggle theme"
          >
            {darkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>
          <div
            className={`h-2.5 w-2.5 rounded-full ${
              sseConnected || bootstrap.storageMode === "supabase"
                ? "bg-emerald-400"
                : "bg-amber-400"
            }`}
            title={sseConnected || bootstrap.storageMode === "supabase" ? "Connected" : "Reconnecting"}
          />
        </div>
      </nav>

      {/* MAIN BODY BASED ON ACTIVE TAB */}
      {navTab === "my_devices" && renderChatPane(false)}

      {navTab === "rooms" && (
        <div className="flex min-w-0 flex-1">
          {/* Rooms & Personal Chats List */}
          <aside
            className={`${
              mobileChatOpen ? "hidden" : "flex"
            } w-full flex-col border-r border-slate-200 bg-white pb-16 dark:border-slate-800 dark:bg-[#111b21] md:flex md:w-[320px] md:shrink-0 md:pb-0`}
          >
            <div className="flex items-center justify-between bg-[#f0f2f5] px-4 py-3 dark:bg-[#202c33]">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Rooms & Chats
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-[#8696a0]">
                  {workspace.schoolName}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setGlobalSearchOpen(true)}
                  className="rounded-full p-2 text-slate-600 hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                  title="Search across all rooms & files (Ctrl+K)"
                  aria-label="Search everywhere"
                >
                  <Search className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setStarredDrawerOpen(true)}
                  className="rounded-full p-2 text-amber-500 hover:bg-black/5 dark:hover:bg-white/10"
                  title="Starred Vault"
                  aria-label="Starred Vault"
                >
                  <Star className="h-4 w-4" />
                </button>
                {showAdminConsole && (
                  <button
                    type="button"
                    onClick={() => setAdminModalOpen(true)}
                    className="rounded-full p-2 text-indigo-600 hover:bg-indigo-50 dark:text-sky-400 dark:hover:bg-white/10"
                    title="Manage Rooms, Staff & Roles"
                    aria-label="Manage Rooms and Roles"
                  >
                    <Shield className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {storage && (
              <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-2.5 dark:border-slate-800/80 dark:bg-[#111b21]">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                    <HardDrive className="h-3.5 w-3.5 text-[#00a884]" />
                    Storage Left: {storage.remainingPercent}%
                  </span>
                  <span className="text-slate-500 dark:text-[#8696a0]">
                    {formatBytes(storage.usedBytes)} / {formatBytes(storage.quotaBytes)}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-[#202c33]">
                  <div
                    className={`h-full rounded-full transition-all ${storageBarColor}`}
                    style={{ width: `${Math.max(2, Math.min(100, storage.remainingPercent))}%` }}
                  />
                </div>
              </div>
            )}

            <div className="border-b border-slate-100 px-3 py-2 dark:border-slate-800/80">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={chatListQuery}
                  onChange={(e) => setChatListQuery(e.target.value)}
                  placeholder="Search office rooms or staff..."
                  className="w-full rounded-xl bg-[#f0f2f5] py-2 pr-3 pl-9 text-xs text-slate-800 outline-none focus:ring-1 focus:ring-[#00a884] dark:bg-[#202c33] dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
              <div className="py-1">
                <div className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-[#008069] dark:text-[#00a884]">
                  Office Rooms ({filteredRooms.length})
                </div>
                {filteredRooms.map((room) => {
                  const active = channel.scopeType === "room" && channel.scopeId === room.id;
                  const unread = unreadMap[`room:${room.id}`] || 0;
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() =>
                        selectRoomOrDm({
                          scopeType: "room",
                          scopeId: room.id,
                          title: room.name,
                          subtitle: room.description || "Office room",
                        })
                      }
                      className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition ${
                        active
                          ? "bg-[#f0f2f5] dark:bg-[#2a3942]"
                          : "hover:bg-slate-50 dark:hover:bg-[#202c33]/60"
                      }`}
                    >
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sky-500/15 text-sky-600 dark:bg-sky-500/20 dark:text-sky-400">
                        <Hash className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {room.name}
                          </span>
                          {unread > 0 && (
                            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#00a884] px-1.5 text-[10px] font-bold text-white">
                              {unread > 99 ? "99+" : unread}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-xs text-slate-500 dark:text-[#8696a0]">
                          {room.description || "Office sharing room"}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="py-1">
                <div className="flex items-center justify-between px-4 py-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#008069] dark:text-[#00a884]">
                    Personal Chats ({filteredStaff.length})
                  </span>
                  <MessageSquarePlus className="h-3.5 w-3.5 text-slate-400" />
                </div>
                {filteredStaff.length === 0 ? (
                  <div className="px-4 py-3 text-xs text-slate-500 dark:text-[#8696a0]">
                    {otherStaff.length === 0
                      ? "No other staff joined yet. Use the Invite tab to add staff."
                      : "No matching staff found."}
                  </div>
                ) : (
                  filteredStaff.map((member) => {
                    const dmId = canonicalDmScopeId(user.id, member.id);
                    const active = channel.scopeType === "dm" && channel.scopeId === dmId;
                    const unread = unreadMap[`dm:${dmId}`] || 0;
                    const isMemberAdmin = member.role === "admin";
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() =>
                          selectRoomOrDm({
                            scopeType: "dm",
                            scopeId: dmId,
                            title: member.name,
                            subtitle: `Personal Chat · ${member.title}`,
                          })
                        }
                        className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition ${
                          active
                            ? "bg-[#f0f2f5] dark:bg-[#2a3942]"
                            : "hover:bg-slate-50 dark:hover:bg-[#202c33]/60"
                        }`}
                      >
                        <div
                          className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${avatarColorFor(
                            member.id
                          )}`}
                        >
                          {member.name.slice(0, 2).toUpperCase()}
                          {isUserOnline(member.lastSeenAt) && (
                            <span
                              className="absolute right-0 bottom-0 h-3 w-3 rounded-full border-2 border-white bg-emerald-500 dark:border-[#111b21]"
                              title="Online recently"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`truncate text-sm ${
                                isMemberAdmin
                                  ? "aurora-name font-extrabold"
                                  : "font-semibold text-slate-900 dark:text-white"
                              }`}
                            >
                              {member.name}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              {unread > 0 && (
                                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#00a884] px-1.5 text-[10px] font-bold text-white">
                                  {unread > 99 ? "99+" : unread}
                                </span>
                              )}
                              {isMemberAdmin ? (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-600 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-amber-950">
                                  <Crown className="h-2.5 w-2.5" />
                                  Admin
                                </span>
                              ) : (
                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-[#202c33] dark:text-[#8696a0]">
                                  {member.roleName}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="truncate text-xs text-slate-500 dark:text-[#8696a0]">
                            {member.title} · Tap to text or send files
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </aside>

          {/* Active Room / Personal Chat */}
          <div className={`${mobileChatOpen ? "flex" : "hidden"} min-w-0 flex-1 md:flex`}>
            {renderChatPane(true)}
          </div>
        </div>
      )}

      {navTab === "invite" && canManageInvites && (
        <InviteView
          onOpenAdminConsole={showAdminConsole ? () => setAdminModalOpen(true) : undefined}
          onNotify={showToast}
        />
      )}

      {navTab === "profile" && (
        <ProfileView
          bootstrap={bootstrap}
          darkMode={darkMode}
          alertsEnabled={alertsEnabled}
          soundEnabled={soundEnabled}
          wallpaper={wallpaper}
          canInstallPwa={Boolean(installPrompt)}
          showAdminConsole={showAdminConsole}
          onToggleDarkMode={toggleDarkMode}
          onToggleAlerts={toggleAlerts}
          onToggleSound={() => {
            const next = !soundEnabled;
            setSoundEnabled(next);
            localStorage.setItem(SOUND_PREF_KEY, next ? "1" : "0");
            if (next) playNotificationChime();
          }}
          onChangeWallpaper={(wp) => {
            setWallpaper(wp);
            localStorage.setItem(WALLPAPER_PREF_KEY, wp);
            showToast("Wallpaper updated");
          }}
          onInstallPwa={handleInstallPwa}
          onOpenAppsModal={() => setAppsModalOpen(true)}
          onOpenPinModal={() => setPinModalOpen(true)}
          onLockNow={onLockNow}
          onOpenAdminConsole={() => setAdminModalOpen(true)}
          onRefreshBootstrap={onRefreshBootstrap}
          onNotify={showToast}
        />
      )}

      {/* MOBILE BOTTOM NAVIGATION BAR: My Device | Rooms | Invite (Admin) | Profile */}
      {showMobileBottomNav && (
        <nav
          aria-label="Mobile Navigation"
          className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white/95 py-1.5 backdrop-blur-sm dark:border-slate-800 dark:bg-[#111b21]/95 md:hidden"
        >
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const active = navTab === item.key;
              const badgeCount = item.key === "rooms" ? totalRoomsUnread : 0;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSwitchNavTab(item.key)}
                  className={`relative flex flex-1 flex-col items-center gap-0.5 py-1 text-[11px] font-semibold ${
                    active ? "text-[#00a884]" : "text-slate-500 dark:text-[#8696a0]"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {badgeCount > 0 && (
                    <span className="absolute top-0.5 right-4 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#00a884] px-1 text-[9px] font-bold text-white">
                      {badgeCount > 99 ? "99+" : badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>
      )}

      {toastMsg && (
        <div className="fixed right-5 bottom-20 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-lg dark:bg-[#00a884]">
          <Check className="h-4 w-4 text-emerald-400 dark:text-white" />
          {toastMsg}
        </div>
      )}

      <PreviewModal item={previewItem} onClose={() => setPreviewItem(null)} />
      <GlobalSearchModal
        open={globalSearchOpen}
        bootstrap={bootstrap}
        onClose={() => setGlobalSearchOpen(false)}
        onJumpToItem={handleJumpToItem}
      />
      <StarredDrawer
        open={starredDrawerOpen}
        bootstrap={bootstrap}
        onClose={() => setStarredDrawerOpen(false)}
        onJumpToItem={handleJumpToItem}
        onUnstarredItem={(id) =>
          setItems((prev) => prev.map((i) => (i.id === id ? { ...i, starredByMe: false } : i)))
        }
      />
      <ShareLinkModal
        item={shareItem}
        onClose={() => setShareItem(null)}
        onNotify={showToast}
      />
      <PollModal
        open={pollModalOpen}
        onClose={() => setPollModalOpen(false)}
        onCreatePoll={handleCreatePoll}
      />
      <ChannelMediaDrawer
        open={mediaDrawerOpen}
        scopeType={channel.scopeType}
        scopeId={channel.scopeId}
        title={channel.title}
        initialItems={items}
        onClose={() => setMediaDrawerOpen(false)}
        onPreviewItem={(it) => {
          setMediaDrawerOpen(false);
          setPreviewItem(it);
        }}
      />
      <AppsDownloadModal
        open={appsModalOpen}
        canInstallPwa={Boolean(installPrompt)}
        onInstallPwa={handleInstallPwa}
        onClose={() => setAppsModalOpen(false)}
      />
      <ForwardModal
        item={forwardingItem}
        bootstrap={bootstrap}
        onClose={() => setForwardingItem(null)}
        onForwarded={(targetLabel) => {
          showToast(`Forwarded to ${targetLabel}`);
        }}
      />
      <ScanToPdfModal
        open={scanModalOpen}
        onClose={() => setScanModalOpen(false)}
        onCreatedPdf={async (pdfFile) => {
          await handleUploadFiles([pdfFile]);
        }}
      />
      <LinkDeviceModal
        open={devicesModalOpen}
        onClose={() => setDevicesModalOpen(false)}
        devices={bootstrap.myDevices}
        currentDeviceId={device.id}
        onDevicesChanged={onRefreshBootstrap}
      />
      <PinSettingsModal
        open={pinModalOpen}
        userId={user.id}
        hasPin={Boolean(user.hasPin)}
        onClose={() => setPinModalOpen(false)}
        onUpdated={async () => {
          sessionStorage.setItem(`n97_pin_unlocked_${user.id}`, "1");
          await onRefreshBootstrap();
        }}
        onLockNow={onLockNow}
        onNotify={showToast}
      />
      {showAdminConsole && (
        <AdminPanel
          open={adminModalOpen}
          onClose={() => setAdminModalOpen(false)}
          currentUserId={user.id}
          currentUserRole={user.role}
          currentUserPermissions={user.permissions || []}
          onWorkspaceChanged={onRefreshBootstrap}
          onNotify={showToast}
        />
      )}
    </div>
  );
}
