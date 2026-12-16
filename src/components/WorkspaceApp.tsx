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
  KeyRound,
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
  Trash2,
  UploadCloud,
  User as UserIcon,
  UserPlus,
  Users,
  VolumeX,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getMemoryCachedChannel,
  readCachedChannel,
  writeCachedChannel,
} from "@/lib/chat-cache";
import { uploadAndCreateItem } from "@/lib/client-upload";
import {
  loadNotifPrefs,
  type NotifPrefs,
  saveNotifPrefs,
  shouldNotifyChannel,
} from "@/lib/notif-prefs";
import {
  enqueueOutboxItem,
  listOutboxItems,
  type OutboxEntry,
  removeOutboxItem,
} from "@/lib/outbox";
import { hasAnyAdminPermission, type PermissionKey } from "@/lib/permissions";
import {
  type ChatWallpaperId,
  playNotificationChime,
  SOUND_PREF_KEY,
  WALLPAPER_PREF_KEY,
} from "@/lib/sound";
import type {
  ActionFormStatus,
  ActionFormType,
  BootstrapPayload,
  ItemType,
  ItemWithSender,
  RealtimeEvent,
  ScopeType,
  TaskStatus,
} from "@/lib/types";
import { canonicalDmScopeId, formatBytes } from "@/lib/utils";
import {
  decryptTextWithPassphrase,
  encryptTextWithPassphrase,
  isEncryptedEnvelope,
} from "@/lib/vault-crypto";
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
import { StaffDirectoryModal } from "./StaffDirectoryModal";
import { StarredDrawer } from "./StarredDrawer";
import { TasksModal } from "./TasksModal";
import { TemplateFormModal } from "./TemplateFormModal";
import { VaultPassphraseModal } from "./VaultPassphraseModal";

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
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [outboxEntries, setOutboxEntries] = useState<OutboxEntry[]>([]);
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
  const [tasksModalOpen, setTasksModalOpen] = useState(false);
  const [staffDirOpen, setStaffDirOpen] = useState(false);
  const [pollModalOpen, setPollModalOpen] = useState(false);
  const [templateModalMode, setTemplateModalMode] = useState<"templates" | "forms" | null>(null);
  const [injectedTemplateText, setInjectedTemplateText] = useState<string | null>(null);
  const [vaultModalOpen, setVaultModalOpen] = useState(false);
  const [vaultKeys, setVaultKeys] = useState<Record<string, string>>({});
  const [decryptedTexts, setDecryptedTexts] = useState<Record<string, string | null>>({});
  const [notifPrefs, setNotifPrefs] = useState<NotifPrefs>(() => loadNotifPrefs(user.id));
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
  const unreadMapRef = useRef(unreadMap);
  unreadMapRef.current = unreadMap;
  const notifPrefsRef = useRef(notifPrefs);
  notifPrefsRef.current = notifPrefs;
  const notifiedIdsRef = useRef<Set<string>>(new Set());
  const fetchSeqRef = useRef(0);

  const notifyDevice = useCallback(
    async (opts: { tag: string; title: string; body: string }) => {
      if (typeof Notification === "undefined" || Notification.permission !== "granted") {
        return;
      }
      if (notifiedIdsRef.current.has(opts.tag)) return;
      notifiedIdsRef.current.add(opts.tag);
      if (notifiedIdsRef.current.size > 200) {
        const first = notifiedIdsRef.current.values().next().value;
        if (first) notifiedIdsRef.current.delete(first);
      }

      const notifOptions: NotificationOptions = {
        body: opts.body,
        icon: "/icon-192.png?v=5",
        badge: "/icon-192.png?v=5",
        tag: opts.tag,
        data: { url: "/" },
      };

      try {
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg) {
            await reg.showNotification(opts.title, notifOptions);
            return;
          }
        }
      } catch {
        // Fallback to window Notification below
      }

      try {
        new Notification(opts.title, {
          body: opts.body,
          icon: "/icon-192.png?v=5",
          tag: opts.tag,
        });
      } catch {
        // Browsers requiring SW notifications cannot open raw window Notification
      }
    },
    []
  );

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
      const savedPref = localStorage.getItem("n97_alerts_enabled");
      setAlertsEnabled(savedPref !== "0");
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
      const reqSeq = ++fetchSeqRef.current;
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
            reqSeq === fetchSeqRef.current &&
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
          limit: query.trim() ? "100" : "50",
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
            reqSeq !== fetchSeqRef.current ||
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
    if (navTab !== "my_devices" && navTab !== "rooms") return;
    if (searchQuery.trim()) {
      const timer = setTimeout(() => {
        fetchItems(channel, typeFilter, searchQuery);
      }, 180);
      return () => clearTimeout(timer);
    }
    fetchItems(channel, typeFilter, searchQuery);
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
        if (
          event.item.scheduledFor &&
          new Date(event.item.scheduledFor).getTime() > Date.now() &&
          event.item.senderUserId !== user.id
        ) {
          return;
        }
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
          const chKey = `${event.item.scopeType}:${event.item.scopeId}`;
          const isUrgent =
            event.item.senderRole === "admin" ||
            Boolean(event.item.textContent?.toLowerCase().includes("@all"));
          if (
            shouldNotifyChannel({
              prefs: notifPrefsRef.current,
              channelKey: chKey,
              isUrgentOrAdminMention: isUrgent,
            })
          ) {
            playNotificationChime();
            if (alertsRef.current) {
              const body = event.item.fileName
                ? `Shared ${event.item.fileName}`
                : event.item.isEncrypted
                ? "Encrypted Vault message"
                : event.item.textContent?.slice(0, 100) || "New shared item";
              notifyDevice({
                tag: `item-${event.item.id}`,
                title: `${event.item.senderName} · Ninety7 Connect`,
                body,
              });
            }
          }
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
      if (event.type === "item:edited") {
        const cur = channelRef.current;
        if (event.scopeType === cur.scopeType && event.scopeId === cur.scopeId) {
          setItems((prev) =>
            prev.map((i) =>
              i.id === event.itemId
                ? { ...i, textContent: event.textContent, editedAt: event.editedAt }
                : i
            )
          );
        }
        return;
      }
      if (event.type === "item:task") {
        const cur = channelRef.current;
        if (event.scopeType === cur.scopeType && event.scopeId === cur.scopeId) {
          setItems((prev) =>
            prev.map((i) =>
              i.id === event.itemId
                ? {
                    ...i,
                    taskAssigneeId: event.taskAssigneeId,
                    taskAssigneeName: event.taskAssigneeName,
                    taskStatus: event.taskStatus,
                    taskDueAt: event.taskDueAt,
                  }
                : i
            )
          );
        }
        return;
      }
      if (event.type === "item:approved") {
        const cur = channelRef.current;
        if (event.scopeType === cur.scopeType && event.scopeId === cur.scopeId) {
          setItems((prev) =>
            prev.map((i) =>
              i.id === event.itemId
                ? {
                    ...i,
                    approvedBy: event.approvedBy,
                    approvedByName: event.approvedByName,
                    approvedAt: event.approvedAt,
                  }
                : i
            )
          );
          setPreviewItem((curPrev) =>
            curPrev && curPrev.id === event.itemId
              ? {
                  ...curPrev,
                  approvedBy: event.approvedBy,
                  approvedByName: event.approvedByName,
                  approvedAt: event.approvedAt,
                }
              : curPrev
          );
        }
        return;
      }
      if (event.type === "item:form") {
        const cur = channelRef.current;
        if (event.scopeType === cur.scopeType && event.scopeId === cur.scopeId) {
          setItems((prev) =>
            prev.map((i) =>
              i.id === event.itemId
                ? {
                    ...i,
                    formStatus: event.formStatus,
                    formDecidedBy: event.formDecidedBy,
                    formDecidedByName: event.formDecidedByName,
                  }
                : i
            )
          );
        }
        return;
      }
      if (event.type === "item:burned") {
        const cur = channelRef.current;
        if (event.scopeType === cur.scopeType && event.scopeId === cur.scopeId) {
          setItems((prev) =>
            prev.map((i) =>
              i.id === event.itemId
                ? {
                    ...i,
                    viewOnceOpenedBy: Array.from(
                      new Set([...(i.viewOnceOpenedBy || []), event.openedByUserId])
                    ),
                  }
                : i
            )
          );
        }
        return;
      }
      if (event.type === "nudge:ping") {
        if (event.targetUserIds.includes(user.id)) {
          playNotificationChime();
          showToast(`Reminder from ${event.fromUserName}: ${event.preview}`);
          if (alertsRef.current) {
            notifyDevice({
              tag: `nudge-${event.itemId}`,
              title: `Reminder from ${event.fromUserName}`,
              body: event.preview,
            });
          }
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
    [device.id, notifyDevice, onRefreshBootstrap, onRevoked, showToast, user.id]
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

  // Silent zero-flicker delta sync + cross-room notifications + metadata (ticks/reactions/tasks)
  useEffect(() => {
    let syncCount = 0;
    const syncDelta = async () => {
      if (typeof document === "undefined" || refreshing || loadingItems) {
        return;
      }
      const isVisible = document.visibilityState === "visible";
      const inChatView = navTab === "my_devices" || navTab === "rooms";
      if (!isVisible && !alertsRef.current) {
        return;
      }
      syncCount++;
      const cur = channelRef.current;
      const latest = itemsRef.current[0]?.createdAt;
      try {
        if (
          latest &&
          inChatView &&
          typeFilter === "all" &&
          searchQuery.trim() === ""
        ) {
          const params = new URLSearchParams({
            scopeType: cur.scopeType,
            scopeId: cur.scopeId,
            since: latest,
            limit: "30",
          });
          const res = await fetch(`/api/items?${params.toString()}`, { cache: "no-store" });
          if (res.ok) {
            const data = (await res.json()) as { items?: ItemWithSender[] };
            const incoming = data.items || [];
            if (
              incoming.length > 0 &&
              channelRef.current.scopeType === cur.scopeType &&
              channelRef.current.scopeId === cur.scopeId
            ) {
              const incomingOtherDevice = incoming.filter((i) => i.senderDeviceId !== device.id);
              if (incomingOtherDevice.length > 0) {
                const chKey = `${cur.scopeType}:${cur.scopeId}`;
                const isUrgent =
                  incomingOtherDevice[0].senderRole === "admin" ||
                  Boolean(incomingOtherDevice[0].textContent?.toLowerCase().includes("@all"));
                if (
                  shouldNotifyChannel({
                    prefs: notifPrefsRef.current,
                    channelKey: chKey,
                    isUrgentOrAdminMention: isUrgent,
                  })
                ) {
                  playNotificationChime();
                  if (alertsRef.current) {
                    const first = incomingOtherDevice[0];
                    notifyDevice({
                      tag: `item-${first.id}`,
                      title: `${first.senderName} · Ninety7 Connect`,
                      body: first.fileName
                        ? `Shared ${first.fileName}`
                        : first.isEncrypted
                        ? "Encrypted Vault message"
                        : first.textContent?.slice(0, 100) || "New shared item",
                    });
                  }
                }
              }
              setItems((prev) => {
                const existing = new Set(prev.map((p) => p.id));
                const brandNew = incoming.filter((i) => !existing.has(i.id));
                if (brandNew.length === 0) return prev;
                const merged = [...brandNew, ...prev];
                writeCachedChannel(cur.scopeType, cur.scopeId, merged, hasMoreItems).catch(
                  () => {}
                );
                return merged;
              });
            }
          }
        }

        // Every 2nd tick: check cross-room unread counts (works even on serverless Vercel!) + active item receipts/tasks
        if (syncCount % 2 === 0) {
          const countsRes = await fetch("/api/bootstrap?countsOnly=1", { cache: "no-store" });
          if (countsRes.ok) {
            const countsData = (await countsRes.json()) as {
              unreadCounts?: Record<string, number>;
            };
            const nextMap = countsData.unreadCounts || {};
            const prevMap = unreadMapRef.current;
            for (const [k, count] of Object.entries(nextMap)) {
              if (
                count > (prevMap[k] || 0) &&
                k !== `${cur.scopeType}:${cur.scopeId}` &&
                alertsRef.current &&
                shouldNotifyChannel({ prefs: notifPrefsRef.current, channelKey: k })
              ) {
                playNotificationChime();
                const roomName = k.startsWith("room:")
                  ? bootstrap.rooms.find((r) => r.id === k.slice(5))?.name || "Office Room"
                  : k.startsWith("personal:")
                  ? "My Devices"
                  : "Personal Chat";
                notifyDevice({
                  tag: `unread-${k}-${count}`,
                  title: `${roomName} · Ninety7 Connect`,
                  body: `You have ${count} unread transfer${count > 1 ? "s" : ""}`,
                });
              }
            }
            setUnreadMap(nextMap);
          }

          if (isVisible && inChatView) {
            const trackedIds = itemsRef.current
              .filter((i) => !i.pendingOffline)
              .slice(0, 35)
              .map((i) => i.id);
            if (trackedIds.length > 0) {
              const metaParams = new URLSearchParams({
                scopeType: cur.scopeType,
                scopeId: cur.scopeId,
                ids: trackedIds.join(","),
              });
              const metaRes = await fetch(`/api/items?${metaParams.toString()}`, {
                cache: "no-store",
              });
              if (metaRes.ok) {
                const metaData = (await metaRes.json()) as { items?: ItemWithSender[] };
                const refreshed = metaData.items || [];
                if (
                  refreshed.length > 0 &&
                  channelRef.current.scopeType === cur.scopeType &&
                  channelRef.current.scopeId === cur.scopeId
                ) {
                  const mapById = new Map(refreshed.map((r) => [r.id, r]));
                  setItems((prev) => prev.map((old) => mapById.get(old.id) || old));
                }
              }
            }
          }
        }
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
  }, [
    bootstrap.rooms,
    device.id,
    hasMoreItems,
    loadingItems,
    navTab,
    notifyDevice,
    refreshing,
    searchQuery,
    typeFilter,
  ]);

  // Offline Outbox load + auto-flush on reconnect
  useEffect(() => {
    listOutboxItems(channel.scopeType, channel.scopeId).then(setOutboxEntries);
  }, [channel.scopeType, channel.scopeId]);

  useEffect(() => {
    const flushOutbox = async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const queued = await listOutboxItems();
      if (queued.length === 0) return;
      let flushedCount = 0;
      for (const entry of queued) {
        try {
          const res = await fetch("/api/items", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              scopeType: entry.scopeType,
              scopeId: entry.scopeId,
              textContent: entry.textContent,
              replyToItemId: entry.replyToItemId || undefined,
              allowAck: Boolean(entry.allowAck),
              scheduledFor: entry.scheduledFor || undefined,
              taskAssigneeId: entry.taskAssigneeId || undefined,
              taskDueAt: entry.taskDueAt || undefined,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as { item: ItemWithSender };
            await removeOutboxItem(entry.localId);
            setOutboxEntries((prev) => prev.filter((o) => o.localId !== entry.localId));
            if (
              channelRef.current.scopeType === entry.scopeType &&
              channelRef.current.scopeId === entry.scopeId
            ) {
              setItems((prev) =>
                prev.some((i) => i.id === data.item.id) ? prev : [data.item, ...prev]
              );
            }
            flushedCount++;
          }
        } catch {
          break;
        }
      }
      if (flushedCount > 0) {
        setToastMsg(`Sent ${flushedCount} queued offline message${flushedCount > 1 ? "s" : ""}`);
      }
    };

    window.addEventListener("online", flushOutbox);
    flushOutbox();
    return () => window.removeEventListener("online", flushOutbox);
  }, []);

  useEffect(() => {
    const targetId = pendingScrollItemIdRef.current;
    if (!targetId || loadingItems) return;
    const el = document.getElementById(`item-${targetId}`);
    if (el) {
      pendingScrollItemIdRef.current = null;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [items, loadingItems]);

  const orderedItems = useMemo(() => {
    const serverChrono = [...items].reverse();
    const pendingMapped: ItemWithSender[] = outboxEntries.map((entry) => ({
      id: entry.localId,
      scopeType: entry.scopeType,
      scopeId: entry.scopeId,
      senderUserId: user.id,
      senderDeviceId: device.id,
      itemType: "text",
      textContent: entry.textContent,
      fileName: null,
      fileSize: null,
      mimeType: null,
      storageKey: null,
      pinnedAt: null,
      pinnedBy: null,
      replyToItemId: entry.replyToItemId || null,
      forwardedFromName: null,
      allowAck: Boolean(entry.allowAck),
      poll: null,
      scheduledFor: entry.scheduledFor || null,
      taskAssigneeId: entry.taskAssigneeId || null,
      taskStatus: entry.taskAssigneeId ? "pending" : null,
      createdAt: entry.createdAt,
      senderName: user.name,
      senderTitle: user.title,
      senderRole: user.role,
      senderRoleName: user.roleName,
      senderDeviceLabel: device.label,
      reactions: [],
      receipts: [],
      replyTo: null,
      acks: [],
      pendingOffline: true,
    }));
    return [...serverChrono, ...pendingMapped];
  }, [
    device.id,
    device.label,
    items,
    outboxEntries,
    user.id,
    user.name,
    user.role,
    user.roleName,
    user.title,
  ]);

  const timelineUnits = useMemo(() => {
    const units: Array<
      | { kind: "single"; item: ItemWithSender }
      | { kind: "album"; id: string; items: ItemWithSender[] }
    > = [];
    for (let i = 0; i < orderedItems.length; i++) {
      const first = orderedItems[i];
      const canGroup = (it: ItemWithSender) =>
        it.itemType === "image" &&
        Boolean(it.storageKey) &&
        !it.pendingOffline &&
        !it.poll &&
        !it.allowAck &&
        !it.taskStatus &&
        !it.textContent;

      if (canGroup(first)) {
        const album = [first];
        let j = i + 1;
        while (j < orderedItems.length && album.length < 6) {
          const next = orderedItems[j];
          const dt =
            new Date(next.createdAt).getTime() - new Date(first.createdAt).getTime();
          if (
            canGroup(next) &&
            next.senderUserId === first.senderUserId &&
            Math.abs(dt) <= 90_000
          ) {
            album.push(next);
            j++;
          } else {
            break;
          }
        }
        if (album.length >= 2) {
          units.push({ kind: "album", id: album[0].id, items: album });
          i = j - 1;
          continue;
        }
      }
      units.push({ kind: "single", item: first });
    }
    return units;
  }, [orderedItems]);

  const isItemDelivered = useCallback(
    (item: ItemWithSender): boolean => {
      if (item.pendingOffline) return false;
      if ((item.receipts?.length || 0) > 0) return true;
      const itemMs = new Date(item.createdAt).getTime() - 2000;
      if (channel.scopeType === "personal") {
        return bootstrap.myDevices.filter((d) => !d.revokedAt).length > 1;
      }
      if (channel.scopeType === "dm") {
        const peer = bootstrap.staff.find(
          (s) => s.id !== user.id && canonicalDmScopeId(user.id, s.id) === channel.scopeId
        );
        return Boolean(peer?.lastSeenAt && new Date(peer.lastSeenAt).getTime() >= itemMs);
      }
      return bootstrap.staff.some(
        (s) =>
          s.id !== user.id &&
          s.status !== "revoked" &&
          Boolean(s.lastSeenAt && new Date(s.lastSeenAt).getTime() >= itemMs)
      );
    },
    [bootstrap.myDevices, bootstrap.staff, channel.scopeId, channel.scopeType, user.id]
  );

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
    async (
      trimmed: string,
      replyToItemId?: string,
      allowAck?: boolean,
      opts?: { scheduledFor?: string | null; taskAssigneeId?: string | null; viewOnce?: boolean }
    ): Promise<boolean> => {
      if (!trimmed || sending || !canSendText) return false;

      const targetRoom =
        channel.scopeType === "room"
          ? bootstrap.rooms.find((r) => r.id === channel.scopeId) || null
          : null;
      const roomPass = targetRoom?.encrypted ? vaultKeys[targetRoom.id] || "" : "";
      if (targetRoom?.encrypted && !roomPass) {
        setVaultModalOpen(true);
        showToast("Enter the Vault Room passphrase before sending");
        return false;
      }

      let outgoingText = trimmed;
      let isEncrypted = false;
      if (targetRoom?.encrypted && roomPass) {
        outgoingText = await encryptTextWithPassphrase(trimmed, roomPass);
        isEncrypted = true;
      }

      const queueOffline = async () => {
        const entry: OutboxEntry = {
          localId: `outbox_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          scopeType: channel.scopeType,
          scopeId: channel.scopeId,
          textContent: outgoingText,
          replyToItemId: replyToItemId || null,
          allowAck: Boolean(allowAck),
          scheduledFor: opts?.scheduledFor || null,
          taskAssigneeId: opts?.taskAssigneeId || null,
          createdAt: new Date().toISOString(),
        };
        await enqueueOutboxItem(entry);
        setOutboxEntries((prev) => [...prev, entry]);
        setReplyingTo(null);
        showToast("Offline: queued (⏱) & will auto-send when back online");
        scrollToBottom(true);
        return true;
      };

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return queueOffline();
      }

      setSending(true);
      setErrorBanner(null);
      try {
        const res = await fetch("/api/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scopeType: channel.scopeType,
            scopeId: channel.scopeId,
            textContent: outgoingText,
            replyToItemId,
            allowAck: Boolean(allowAck),
            scheduledFor: opts?.scheduledFor || undefined,
            taskAssigneeId: opts?.taskAssigneeId || undefined,
            viewOnce: Boolean(opts?.viewOnce),
            isEncrypted,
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
        if (opts?.scheduledFor) {
          showToast("Circular scheduled cleanly");
        }
        scrollToBottom(true);
        return true;
      } catch (err) {
        if (err instanceof TypeError) {
          return queueOffline();
        }
        setErrorBanner(err instanceof Error ? err.message : "Failed to send message");
        return false;
      } finally {
        setSending(false);
      }
    },
    [
      bootstrap.rooms,
      canSendText,
      channel.scopeId,
      channel.scopeType,
      hasMoreItems,
      onRevoked,
      scrollToBottom,
      sending,
      showToast,
      vaultKeys,
    ]
  );

  const handleUploadFiles = async (
    files: File[],
    opts?: { scheduledFor?: string | null; taskAssigneeId?: string | null; viewOnce?: boolean }
  ) => {
    if (files.length === 0 || !canUploadFiles) return;
    setSending(true);
    setErrorBanner(null);
    setUploadProgress(2);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setUploadStatus(`Uploading ${i + 1}/${files.length}: ${file.name}`);
        setUploadProgress(4);
        const created = await uploadAndCreateItem({
          scopeType: channel.scopeType,
          scopeId: channel.scopeId,
          file,
          scheduledFor: opts?.scheduledFor,
          taskAssigneeId: opts?.taskAssigneeId,
          viewOnce: opts?.viewOnce,
          onProgress: (pct) => setUploadProgress(pct),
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
      setUploadProgress(null);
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
    async (itemId: string, mode: "everyone" | "me" = "everyone") => {
      const url = mode === "me" ? `/api/items/${itemId}?mode=me` : `/api/items/${itemId}`;
      const res = await fetch(url, { method: "DELETE" });
      if (res.ok) {
        setItems((prev) => prev.filter((i) => i.id !== itemId));
        setSelectedIds((prev) => prev.filter((id) => id !== itemId));
        if (mode === "everyone") {
          onRefreshBootstrap().catch(() => {});
          showToast("Deleted for everyone");
        } else {
          showToast("Removed from your view");
        }
      } else {
        const err = await res.json().catch(() => ({}));
        setErrorBanner(err.error || "Could not delete item");
      }
    },
    [onRefreshBootstrap, showToast]
  );

  const handleEditItem = useCallback(
    async (itemId: string, newText: string) => {
      const res = await fetch(`/api/items/${itemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ textContent: newText }),
      });
      if (res.ok) {
        const data = (await res.json()) as { item: ItemWithSender };
        setItems((prev) => prev.map((i) => (i.id === itemId ? data.item : i)));
        showToast("Message edited");
      } else {
        const err = await res.json().catch(() => ({}));
        setErrorBanner(err.error || "Could not edit message");
      }
    },
    [showToast]
  );

  const handleSetTask = useCallback(
    async (itemId: string, assigneeId: string | null, status: TaskStatus) => {
      const res = await fetch(`/api/items/${itemId}/task`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assigneeId, status }),
      });
      if (res.ok) {
        const data = (await res.json()) as { item: ItemWithSender };
        setItems((prev) => prev.map((i) => (i.id === itemId ? data.item : i)));
        showToast("Task updated");
      } else {
        const err = await res.json().catch(() => ({}));
        setErrorBanner(err.error || "Could not update task");
      }
    },
    [showToast]
  );

  const handleApproveItem = useCallback(
    async (itemId: string) => {
      const res = await fetch(`/api/items/${itemId}/approve`, { method: "POST" });
      if (res.ok) {
        const data = (await res.json()) as { item: ItemWithSender; stampedPdf?: boolean };
        setItems((prev) => prev.map((i) => (i.id === itemId ? data.item : i)));
        showToast(data.stampedPdf ? "PDF stamped & approved ✓" : "Circular approved ✓");
      } else {
        const err = await res.json().catch(() => ({}));
        setErrorBanner(err.error || "Could not approve item");
      }
    },
    [showToast]
  );

  const handleNudgeUnread = useCallback(
    async (itemId: string) => {
      const res = await fetch(`/api/items/${itemId}/remind`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const n = Number(data.notifiedCount || 0);
        showToast(
          n > 0 ? `Nudged ${n} unread staff member(s)` : "Everyone has already read this!"
        );
      } else {
        setErrorBanner(data.error || "Could not send reminder");
      }
    },
    [showToast]
  );

  const handleDecideForm = useCallback(
    async (itemId: string, status: Extract<ActionFormStatus, "approved" | "rejected">) => {
      const res = await fetch(`/api/items/${itemId}/form`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        const data = (await res.json()) as { item: ItemWithSender };
        setItems((prev) => prev.map((i) => (i.id === itemId ? data.item : i)));
        showToast(`Request marked ${status}`);
      } else {
        const err = await res.json().catch(() => ({}));
        setErrorBanner(err.error || "Could not update request");
      }
    },
    [showToast]
  );

  const handleSubmitForm = useCallback(
    async (params: {
      formType: ActionFormType;
      summaryText: string;
      formData: Record<string, string>;
    }): Promise<boolean> => {
      const res = await fetch("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scopeType: channel.scopeType,
          scopeId: channel.scopeId,
          textContent: params.summaryText,
          formType: params.formType,
          formData: params.formData,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { item: ItemWithSender };
        setItems((prev) => (prev.some((i) => i.id === data.item.id) ? prev : [data.item, ...prev]));
        showToast("Request form submitted");
        scrollToBottom(true);
        return true;
      }
      const err = await res.json().catch(() => ({}));
      setErrorBanner(err.error || "Could not submit form");
      return false;
    },
    [channel.scopeId, channel.scopeType, scrollToBottom, showToast]
  );

  const handleBatchStar = async () => {
    for (const id of selectedIds) {
      await fetch(`/api/items/${id}/star`, { method: "POST" }).catch(() => {});
    }
    showToast(`Toggled Star on ${selectedIds.length} item(s)`);
    setSelectMode(false);
    setSelectedIds([]);
  };

  const handleBatchDelete = async () => {
    if (!window.confirm(`Hide/remove ${selectedIds.length} selected item(s) from your view?`)) {
      return;
    }
    for (const id of selectedIds) {
      await fetch(`/api/items/${id}?mode=me`, { method: "DELETE" }).catch(() => {});
    }
    const delSet = new Set(selectedIds);
    setItems((prev) => prev.filter((i) => !delSet.has(i.id)));
    showToast(`Removed ${selectedIds.length} item(s)`);
    setSelectMode(false);
    setSelectedIds([]);
  };

  useEffect(() => {
    const pass = channel.scopeType === "room" ? vaultKeys[channel.scopeId] || "" : "";
    const encryptedItems = items.filter(
      (i) => i.isEncrypted && i.textContent && isEncryptedEnvelope(i.textContent)
    );
    if (encryptedItems.length === 0) return;
    if (!pass) {
      const reset: Record<string, string | null> = {};
      for (const it of encryptedItems) reset[it.id] = null;
      setDecryptedTexts(reset);
      return;
    }
    let cancelled = false;
    Promise.all(
      encryptedItems.map(async (it) => [
        it.id,
        await decryptTextWithPassphrase(it.textContent!, pass),
      ] as const)
    ).then((entries) => {
      if (!cancelled) {
        setDecryptedTexts(Object.fromEntries(entries));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [items, channel.scopeType, channel.scopeId, vaultKeys]);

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
      setErrorBanner("Notifications are not supported in this browser.");
      return;
    }
    if (Notification.permission === "denied") {
      setErrorBanner(
        "Notifications are blocked in your browser settings. Click the Lock/Site icon beside the URL and allow Notifications, then tap the Bell icon again."
      );
      return;
    }
    if (Notification.permission === "granted") {
      const next = !alertsEnabled;
      setAlertsEnabled(next);
      localStorage.setItem("n97_alerts_enabled", next ? "1" : "0");
      if (next) {
        await subscribePushIfConfigured();
        await notifyDevice({
          tag: `n97-alerts-on-${Date.now()}`,
          title: "Ninety7 Connect Alerts Enabled",
          body: "You will now receive instant alerts for new circulars, files & chats.",
        });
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
    localStorage.setItem("n97_alerts_enabled", granted ? "1" : "0");
    if (granted) {
      await subscribePushIfConfigured();
      await notifyDevice({
        tag: `n97-alerts-on-${Date.now()}`,
        title: "Ninety7 Connect Alerts Enabled",
        body: "You will now receive instant alerts for new circulars, files & chats.",
      });
      showToast("Notifications enabled");
    } else if (perm === "denied") {
      setErrorBanner("Notification permission was denied. Enable it in browser site settings to receive alerts.");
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
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 sm:px-3"
                title="Pair another phone, laptop, or PC"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Pair Device</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setAppsModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl bg-[#00a884] px-2.5 py-1.5 text-[11px] font-bold text-white shadow-2xs hover:bg-[#008f6f] md:hidden"
              title="Download Android APK & Windows App"
              aria-label="Get APK and Apps"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>APK</span>
            </button>
            <button
              type="button"
              onClick={() => setTasksModalOpen(true)}
              className="hidden rounded-full p-2 text-slate-600 transition hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10 sm:inline-flex"
              title="Office Tasks & Follow-Ups"
              aria-label="Open Tasks"
            >
              <CheckSquare className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setStaffDirOpen(true)}
              className="hidden rounded-full p-2 text-slate-600 transition hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10 sm:inline-flex"
              title="School Staff Directory"
              aria-label="Open Staff Directory"
            >
              <Users className="h-4 w-4" />
            </button>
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
              className={`hidden rounded-full p-2 transition hover:bg-black/5 dark:hover:bg-white/10 sm:inline-flex ${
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
              className="hidden rounded-full p-2 text-slate-600 transition hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10 sm:inline-flex"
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
            {channel.scopeType === "room" && activeRoom?.encrypted && (
              <button
                type="button"
                onClick={() => setVaultModalOpen(true)}
                className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${
                  vaultKeys[activeRoom.id]
                    ? "bg-emerald-600 text-white"
                    : "bg-amber-500 text-amber-950"
                }`}
                title="Enter / change Room AES-256 Vault passphrase"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {vaultKeys[activeRoom.id] ? "Unlocked" : "Unlock Vault"}
                </span>
              </button>
            )}
            {channel.scopeType !== "personal" && (
              <button
                type="button"
                onClick={() => {
                  const key = `${channel.scopeType}:${channel.scopeId}`;
                  const isMuted = notifPrefs.mutedChannelKeys.includes(key);
                  const next: NotifPrefs = {
                    ...notifPrefs,
                    mutedChannelKeys: isMuted
                      ? notifPrefs.mutedChannelKeys.filter((k) => k !== key)
                      : [...notifPrefs.mutedChannelKeys, key],
                  };
                  setNotifPrefs(next);
                  saveNotifPrefs(user.id, next);
                  showToast(isMuted ? "Channel alerts unmuted" : "Channel muted");
                }}
                className="rounded-full p-2 text-slate-600 transition hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                title="Mute / Unmute this channel"
                aria-label="Mute channel"
              >
                <VolumeX
                  className={`h-4 w-4 ${
                    notifPrefs.mutedChannelKeys.includes(`${channel.scopeType}:${channel.scopeId}`)
                      ? "text-rose-500"
                      : ""
                  }`}
                />
              </button>
            )}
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
            <div className="flex items-center gap-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search text or file name in ${channel.title}...`}
                className="flex-1 rounded-xl bg-white px-3 py-1.5 text-xs text-slate-800 outline-none focus:ring-1 focus:ring-[#00a884] dark:bg-[#111b21] dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => setGlobalSearchOpen(true)}
                className="shrink-0 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#008069] hover:bg-slate-50 dark:border-slate-700 dark:bg-[#111b21] dark:text-[#00a884]"
                title="Search across all rooms, chats & devices"
              >
                All Rooms
              </button>
            </div>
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
              {selectedIds.length} selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={handleBatchStar}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 font-semibold text-amber-950 hover:bg-amber-400 disabled:opacity-50"
              >
                <Star className="h-3.5 w-3.5" />
                Star
              </button>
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
                disabled={selectedIds.length === 0}
                onClick={handleBatchDelete}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hide Selected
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
            {timelineUnits.map((unit, idx) => {
              const firstItem = unit.kind === "album" ? unit.items[0] : unit.item;
              const prevUnit = idx > 0 ? timelineUnits[idx - 1] : null;
              const prevFirst = prevUnit
                ? prevUnit.kind === "album"
                  ? prevUnit.items[0]
                  : prevUnit.item
                : null;
              const dateLabel = formatDateSeparator(firstItem.createdAt);
              const prevDateLabel = prevFirst ? formatDateSeparator(prevFirst.createdAt) : null;
              const showDateDivider = dateLabel !== prevDateLabel;

              if (unit.kind === "album") {
                const isMine = firstItem.senderUserId === user.id;
                return (
                  <div key={`album-${unit.id}`} className="space-y-2.5">
                    {showDateDivider && (
                      <div className="my-1 flex justify-center">
                        <span className="rounded-full bg-white/90 px-3 py-0.5 text-[11px] font-semibold text-slate-600 shadow-2xs dark:bg-[#202c33] dark:text-[#8696a0]">
                          {dateLabel}
                        </span>
                      </div>
                    )}
                    <div className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}>
                      <div
                        className={`max-w-[88%] rounded-2xl p-2.5 shadow-xs sm:max-w-[72%] ${
                          firstItem.senderRole === "admin"
                            ? "gold-admin-bubble"
                            : isMine
                            ? "bg-[#d9fdd3] text-slate-900 dark:bg-[#005c4b] dark:text-white"
                            : "bg-white text-slate-900 dark:bg-[#202c33] dark:text-slate-100"
                        }`}
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-bold">
                          <span>
                            {firstItem.senderName} · {unit.items.length} Photos Album
                          </span>
                          <span className="text-[10px] font-normal opacity-70">
                            {new Date(firstItem.createdAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {unit.items.map((imgItem) => (
                            <button
                              key={imgItem.id}
                              type="button"
                              onClick={() => setPreviewItem(imgItem)}
                              className="group relative overflow-hidden rounded-xl border border-black/10 dark:border-white/10"
                              title={imgItem.fileName || "Open photo"}
                            >
                              <img
                                src={`/api/files/${imgItem.id}`}
                                alt={imgItem.fileName || "Album photo"}
                                loading="lazy"
                                className="h-32 w-full object-cover transition group-hover:scale-105"
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }

              const item = unit.item;
              const isMine = item.senderUserId === user.id;
              const canDelete =
                hasPerm("delete_any_item") || (isMine && hasPerm("delete_own_items"));
              const canPinItem =
                channel.scopeType === "personal" ||
                isMine ||
                hasPerm("delete_any_item") ||
                hasPerm("create_rooms");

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
                    currentUserRole={user.role}
                    staffMembers={bootstrap.staff.filter((s) => s.status !== "revoked")}
                    isDelivered={isItemDelivered(item)}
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
                    onEditItem={handleEditItem}
                    onSetTask={handleSetTask}
                    onApproveItem={handleApproveItem}
                    onDecideForm={handleDecideForm}
                    onNudgeUnread={handleNudgeUnread}
                    decryptedText={
                      item.isEncrypted ? decryptedTexts[item.id] ?? null : undefined
                    }
                    vaultLocked={Boolean(
                      item.isEncrypted && !decryptedTexts[item.id]
                    )}
                    onUnlockVault={() => setVaultModalOpen(true)}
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
        uploadProgress={uploadProgress}
        replyingTo={replyingTo}
        showMobileBottomNavPadding={!showBackOnMobile}
        onCancelReply={() => setReplyingTo(null)}
        onSendText={handleSendText}
        onUploadFiles={handleUploadFiles}
        onOpenScanModal={() => setScanModalOpen(true)}
        onOpenPollModal={() => setPollModalOpen(true)}
        onOpenTemplatesModal={(m) => setTemplateModalMode(m)}
        injectedTemplateText={injectedTemplateText}
        onClearInjectedTemplate={() => setInjectedTemplateText(null)}
        isVaultRoom={Boolean(activeRoom?.encrypted)}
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
          <img
            src="/icon-192.png?v=5"
            alt="Ninety7 Connect"
            className="mb-2 h-11 w-11 rounded-2xl shadow-md"
          />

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
            onClick={() => setTasksModalOpen(true)}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-white/5 hover:text-[#00a884]"
            title="Office Tasks & Follow-Ups"
            aria-label="Open Office Tasks"
          >
            <CheckSquare className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setStaffDirOpen(true)}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-white/5 hover:text-[#00a884]"
            title="Staff Directory"
            aria-label="Open Staff Directory"
          >
            <Users className="h-4 w-4" />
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
                  onClick={() => setAppsModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#00a884] px-2.5 py-1.5 text-[11px] font-bold text-white shadow-2xs hover:bg-[#008f6f] md:hidden"
                  title="Download Android APK & Windows App"
                  aria-label="Get Android APK"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>APK</span>
                </button>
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
          quietHoursEnabled={notifPrefs.quietHoursEnabled}
          soundEnabled={soundEnabled}
          wallpaper={wallpaper}
          canInstallPwa={Boolean(installPrompt)}
          showAdminConsole={showAdminConsole}
          onToggleDarkMode={toggleDarkMode}
          onToggleAlerts={toggleAlerts}
          onToggleQuietHours={() => {
            const next = { ...notifPrefs, quietHoursEnabled: !notifPrefs.quietHoursEnabled };
            setNotifPrefs(next);
            saveNotifPrefs(user.id, next);
            showToast(next.quietHoursEnabled ? "Quiet Hours (9 PM – 7 AM) active" : "Quiet Hours disabled");
          }}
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

      <PreviewModal
        item={previewItem}
        currentUserRole={user.role}
        viewerName={user.name}
        onItemUpdated={(updated) => {
          setPreviewItem(updated);
          setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
          showToast("Official approval stamped ✓");
        }}
        onClose={() => setPreviewItem(null)}
      />
      <TemplateFormModal
        open={templateModalMode !== null}
        initialMode={templateModalMode || "templates"}
        onClose={() => setTemplateModalMode(null)}
        onApplyTemplateText={(txt) => setInjectedTemplateText(txt)}
        onSubmitForm={handleSubmitForm}
      />
      <VaultPassphraseModal
        open={vaultModalOpen}
        roomTitle={channel.title}
        currentPassphrase={channel.scopeType === "room" ? vaultKeys[channel.scopeId] || "" : ""}
        onClose={() => setVaultModalOpen(false)}
        onSavePassphrase={(pass) => {
          if (channel.scopeType !== "room") return;
          setVaultKeys((prev) => ({ ...prev, [channel.scopeId]: pass }));
          showToast(pass ? "Vault unlocked for this session" : "Vault locked");
        }}
      />
      <TasksModal
        open={tasksModalOpen}
        currentUserId={user.id}
        onClose={() => setTasksModalOpen(false)}
        onJumpToItem={(scopeType, scopeId, itemId) => {
          let title = "Chat";
          let subtitle = "Shared channel";
          if (scopeType === "personal") {
            title = "My Devices";
            subtitle = `Synced across your ${bootstrap.myDevices.length} linked device(s)`;
          } else if (scopeType === "room") {
            const room = bootstrap.rooms.find((r) => r.id === scopeId);
            if (room) {
              title = room.name;
              subtitle = room.description || "Shared room";
            }
          } else {
            const peer = bootstrap.staff.find(
              (s) => s.id !== user.id && canonicalDmScopeId(user.id, s.id) === scopeId
            );
            if (peer) {
              title = peer.name;
              subtitle = `${peer.title} · Direct Chat`;
            }
          }
          handleJumpToItem(scopeType, scopeId, title, subtitle, itemId);
        }}
        onTaskUpdated={(updated) =>
          setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)))
        }
      />
      <StaffDirectoryModal
        open={staffDirOpen}
        currentUserId={user.id}
        staff={bootstrap.staff}
        onClose={() => setStaffDirOpen(false)}
        onStartDm={(peerId) => {
          const peer = bootstrap.staff.find((s) => s.id === peerId);
          if (!peer) return;
          setChannel({
            scopeType: "dm",
            scopeId: canonicalDmScopeId(user.id, peer.id),
            title: peer.name,
            subtitle: `${peer.title} · Direct Chat`,
          });
          setNavTab("rooms");
          setMobileChatOpen(true);
        }}
      />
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
