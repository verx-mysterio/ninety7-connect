"use client";

import {
  ArrowLeft,
  Bell,
  BellOff,
  Camera,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Crown,
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileArchive,
  FileText,
  Film,
  Flame,
  FolderUp,
  Forward,
  HardDrive,
  Hash,
  Image as ImageIcon,
  Laptop,
  Loader2,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  Moon,
  Paperclip,
  Pin,
  QrCode,
  RefreshCw,
  Reply,
  Search,
  Send,
  Shield,
  Square,
  Sun,
  Trash2,
  UploadCloud,
  User as UserIcon,
  UserPlus,
  Volume2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { uploadAndCreateItem } from "@/lib/client-upload";
import { hasAnyAdminPermission, type PermissionKey } from "@/lib/permissions";
import type {
  BootstrapPayload,
  ItemType,
  ItemWithSender,
  RealtimeEvent,
  ScopeType,
} from "@/lib/types";
import { canonicalDmScopeId, extractUrls, formatBytes } from "@/lib/utils";
import { AdminPanel } from "./AdminPanel";
import { ForwardModal } from "./ForwardModal";
import { InviteView } from "./InviteView";
import { LinkDeviceModal } from "./LinkDeviceModal";
import { PinSettingsModal } from "./PinModal";
import { PreviewModal } from "./PreviewModal";
import { ProfileView } from "./ProfileView";
import { ScanToPdfModal } from "./ScanToPdfModal";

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

function renderMentionText(text: string, myName: string) {
  const parts = text.split(/(@all|@[A-Za-z0-9_.\- ]{2,24})/g);
  return parts.map((part, idx) => {
    if (!part.startsWith("@") || part.length < 2) {
      return <span key={idx}>{part}</span>;
    }
    const lower = part.slice(1).trim().toLowerCase();
    const isMe = lower === "all" || lower === myName.toLowerCase();
    return (
      <span
        key={idx}
        className={`rounded px-1 py-0.2 font-semibold ${
          isMe
            ? "bg-amber-400/35 text-amber-950 ring-1 ring-amber-500/40 dark:bg-amber-400/25 dark:text-amber-200"
            : "bg-sky-500/15 text-sky-700 dark:bg-sky-400/20 dark:text-sky-300"
        }`}
      >
        {part}
      </span>
    );
  });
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

  const [composerText, setComposerText] = useState("");
  const [sending, setSending] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<ItemWithSender | null>(null);
  const [devicesModalOpen, setDevicesModalOpen] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [forwardingItem, setForwardingItem] = useState<ItemWithSender | null>(null);
  const [replyingTo, setReplyingTo] = useState<ItemWithSender | null>(null);
  const [expandedReceiptsId, setExpandedReceiptsId] = useState<string | null>(null);
  const [pinnedBannerOpen, setPinnedBannerOpen] = useState(true);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [zipping, setZipping] = useState(false);
  const [unreadMap, setUnreadMap] = useState<Record<string, number>>(
    bootstrap.unreadCounts || {}
  );
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const voiceCancelRef = useRef(false);
  const [sseConnected, setSseConnected] = useState(false);

  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const channelRef = useRef(channel);
  channelRef.current = channel;
  const alertsRef = useRef(alertsEnabled);
  alertsRef.current = alertsEnabled;

  useEffect(() => {
    if (bootstrap.unreadCounts) {
      setUnreadMap(bootstrap.unreadCounts);
    }
  }, [bootstrap.unreadCounts]);

  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute("webkitdirectory", "");
      folderInputRef.current.setAttribute("directory", "");
    }
  }, [navTab, mobileChatOpen]);

  useEffect(() => {
    return () => {
      if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        voiceCancelRef.current = true;
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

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
      if (!silent) setLoadingItems(true);
      try {
        const params = new URLSearchParams({
          scopeType: target.scopeType,
          scopeId: target.scopeId,
          itemType: filter,
          q: query,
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
          const data = (await res.json()) as { items: ItemWithSender[] };
          setItems(data.items);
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

  useEffect(() => {
    const source = new EventSource("/api/stream");
    source.onopen = () => setSseConnected(true);
    source.onerror = () => setSseConnected(false);

    source.onmessage = (ev) => {
      try {
        const event = JSON.parse(ev.data) as RealtimeEvent;
        if (event.type === "connected") {
          setSseConnected(true);
          return;
        }
        if (event.type === "device:revoked" && event.deviceId === device.id) {
          source.close();
          onRevoked();
          return;
        }
        if (event.type === "user:revoked" && event.userId === user.id) {
          source.close();
          onRevoked();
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
          } else if (event.item.senderUserId !== user.id) {
            const k = `${event.item.scopeType}:${event.item.scopeId}`;
            setUnreadMap((prev) => ({ ...prev, [k]: (prev[k] || 0) + 1 }));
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
        if (event.type === "item:deleted") {
          const cur = channelRef.current;
          if (event.scopeType === cur.scopeType && event.scopeId === cur.scopeId) {
            setItems((prev) => prev.filter((i) => i.id !== event.itemId));
          }
        }
      } catch {
        // Ignore malformed event
      }
    };

    return () => {
      source.close();
      setSseConnected(false);
    };
  }, [device.id, user.id, onRevoked]);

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

  const handleSendText = async () => {
    const trimmed = composerText.trim();
    if (!trimmed || sending || !canSendText) return;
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
          replyToItemId: replyingTo?.id,
        }),
      });
      if (res.status === 401) {
        const err = await res.json().catch(() => ({}));
        if (err.revoked) {
          onRevoked();
          return;
        }
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to send");
      }
      const data = (await res.json()) as { item: ItemWithSender };
      setComposerText("");
      setReplyingTo(null);
      setItems((prev) => (prev.some((i) => i.id === data.item.id) ? prev : [data.item, ...prev]));
      scrollToBottom(true);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to send message");
    } finally {
      setSending(false);
    }
  };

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

  const handlePasteEvent = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const clipboardItems = Array.from(e.clipboardData?.items || []);
    const pastedFiles: File[] = [];
    for (const item of clipboardItems) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f) {
          const ext = f.type.split("/")[1] || "png";
          const named =
            f.name && f.name !== "image.png"
              ? f
              : new File([f], `clipboard-${Date.now()}.${ext}`, { type: f.type || "image/png" });
          pastedFiles.push(named);
        }
      }
    }
    if (pastedFiles.length > 0 && canUploadFiles) {
      e.preventDefault();
      await handleUploadFiles(pastedFiles);
    }
  };

  const handleQuickPasteButton = async () => {
    try {
      if (navigator.clipboard?.read && canUploadFiles) {
        const clipItems = await navigator.clipboard.read();
        for (const ci of clipItems) {
          const imgType = ci.types.find((t) => t.startsWith("image/"));
          if (imgType) {
            const blob = await ci.getType(imgType);
            const ext = imgType.split("/")[1] || "png";
            const file = new File([blob], `clipboard-${Date.now()}.${ext}`, { type: imgType });
            await handleUploadFiles([file]);
            return;
          }
        }
      }
      const text = await navigator.clipboard.readText();
      if (text) {
        setComposerText((prev) => (prev ? `${prev}\n${text}` : text));
      }
    } catch {
      setErrorBanner("Clipboard access blocked by browser — press Ctrl+V inside the text box.");
    }
  };

  const handleCopyText = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    showToast("Copied to clipboard");
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleToggleReaction = async (itemId: string, reaction = "super_fire") => {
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
  };

  const handleDeleteItem = async (itemId: string) => {
    const res = await fetch(`/api/items/${itemId}`, { method: "DELETE" });
    if (res.ok) {
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      setSelectedIds((prev) => prev.filter((id) => id !== itemId));
      await onRefreshBootstrap();
      showToast("Deleted");
    } else {
      const err = await res.json().catch(() => ({}));
      setErrorBanner(err.error || "Could not delete item");
    }
  };

  const handleTogglePin = async (itemId: string) => {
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
  };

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

  const startVoiceRecording = async () => {
    if (recordingVoice || !canUploadFiles) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setErrorBanner("Voice recording is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      voiceChunksRef.current = [];
      voiceCancelRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (voiceTimerRef.current) {
          clearInterval(voiceTimerRef.current);
          voiceTimerRef.current = null;
        }
        setRecordingVoice(false);
        const canceled = voiceCancelRef.current;
        setVoiceSeconds(0);
        if (canceled || voiceChunksRef.current.length === 0) return;
        const mimeType = recorder.mimeType || "audio/webm";
        const ext = mimeType.includes("mp4") ? "m4a" : mimeType.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(voiceChunksRef.current, { type: mimeType });
        const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: mimeType });
        await handleUploadFiles([file]);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingVoice(true);
      setVoiceSeconds(0);
      voiceTimerRef.current = setInterval(() => {
        setVoiceSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setErrorBanner("Microphone permission denied.");
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    voiceCancelRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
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

  const mentionMatch = composerText.match(/(?:^|\s)@([A-Za-z0-9_.\- ]*)$/);
  const mentionSuggestions = useMemo(() => {
    if (!mentionMatch) return [];
    const query = mentionMatch[1].trim().toLowerCase();
    const pool = [
      { id: "all", label: "all", subtitle: "Notify everyone here" },
      ...bootstrap.staff
        .filter((s) => s.status === "active" && s.id !== user.id)
        .map((s) => ({ id: s.id, label: s.name, subtitle: s.roleName })),
    ];
    return pool
      .filter((entry) => entry.label.toLowerCase().includes(query))
      .slice(0, 6);
  }, [mentionMatch, bootstrap.staff, user.id]);

  const insertMention = (label: string) => {
    setComposerText((prev) =>
      prev.replace(/(^|\s)@([A-Za-z0-9_.\- ]*)$/, `$1@${label} `)
    );
  };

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

            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold text-slate-900 dark:text-white sm:text-base">
                {channel.title}
              </h1>
              <p className="truncate text-xs text-slate-500 dark:text-[#8696a0]">
                {channel.subtitle} · Pull down to refresh
              </p>
            </div>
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

      {/* Scrollable Chat Canvas with Pull-to-Refresh */}
      <div
        ref={scrollContainerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className="chat-wallpaper relative flex-1 overflow-y-auto px-3 py-4 sm:px-6"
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
            {orderedItems.map((item) => {
              const isMine = item.senderUserId === user.id;
              const isSenderAdmin = item.senderRole === "admin";
              const canDelete =
                hasPerm("delete_any_item") || (isMine && hasPerm("delete_own_items"));
              const canPinItem =
                channel.scopeType === "personal" ||
                isMine ||
                hasPerm("delete_any_item") ||
                hasPerm("create_rooms");
              const urls = item.textContent ? extractUrls(item.textContent) : [];
              const fileUrl = `/api/files/${item.id}`;
              const downloadUrl = `/api/files/${item.id}?download=1`;

              const superFire = item.reactions?.find((r) => r.reaction === "super_fire");
              const hasSuperFired = Boolean(superFire?.userIds.includes(user.id));
              const hasAnySuperFire = Boolean(superFire && superFire.count > 0);
              const isSelected = selectedIds.includes(item.id);
              const receiptsList = item.receipts || [];
              const seenByNames = receiptsList.map((r) => r.userName);
              const downloadedByNames = receiptsList
                .filter((r) => Boolean(r.downloadedAt))
                .map((r) => r.userName);
              const seenCount = seenByNames.length;
              const downloadedCount = downloadedByNames.length;
              const receiptsExpanded = expandedReceiptsId === item.id;

              const bubbleClass = isSenderAdmin
                ? `gold-admin-bubble ${isMine ? "rounded-tr-sm" : "rounded-tl-sm"}`
                : isMine
                ? "rounded-tr-sm bg-[#d9fdd3] text-slate-900 dark:bg-[#005c4b] dark:text-white"
                : "rounded-tl-sm bg-white text-slate-900 dark:bg-[#202c33] dark:text-slate-100";

              return (
                <div
                  key={item.id}
                  id={`item-${item.id}`}
                  className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`group relative max-w-[88%] rounded-2xl px-3.5 py-2.5 shadow-xs sm:max-w-[74%] ${bubbleClass} ${
                      hasAnySuperFire ? "super-fire-bubble" : ""
                    }`}
                  >
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {selectMode && Boolean(item.storageKey) && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedIds((prev) => [...prev, item.id]);
                              } else {
                                setSelectedIds((prev) => prev.filter((id) => id !== item.id));
                              }
                            }}
                            className="h-3.5 w-3.5 accent-[#00a884]"
                            aria-label={`Select ${item.fileName || "file"}`}
                          />
                        )}
                        {isSenderAdmin ? (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="aurora-name rounded-md bg-white/80 px-1.5 py-0.5 font-extrabold tracking-tight dark:bg-slate-950/85">
                              {item.senderName}
                            </span>
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-600 px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wider text-amber-950 shadow-xs ring-1 ring-amber-800/30">
                              <Crown className="h-2.5 w-2.5" />
                              Admin
                            </span>
                          </span>
                        ) : (
                          !isMine && (
                            <span className="truncate font-bold text-[#008069] dark:text-[#53bdeb]">
                              {item.senderName}
                            </span>
                          )
                        )}
                        {item.senderDeviceLabel && (
                          <span className="truncate text-[10px] opacity-65">
                            {item.senderDeviceLabel}
                          </span>
                        )}
                        {item.pinnedAt && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-800 dark:text-amber-200">
                            <Pin className="h-2.5 w-2.5" />
                            Pinned
                          </span>
                        )}
                        {item.forwardedFromName && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] italic opacity-75">
                            <Forward className="h-2.5 w-2.5" />
                            Forwarded ({item.forwardedFromName})
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        {canSendText && (
                          <button
                            type="button"
                            onClick={() => setReplyingTo(item)}
                            className="rounded-md p-1 opacity-70 transition hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
                            title="Reply / Quote"
                            aria-label="Reply"
                          >
                            <Reply className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setForwardingItem(item)}
                          className="rounded-md p-1 opacity-70 transition hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
                          title="Forward to another Room or Chat"
                          aria-label="Forward"
                        >
                          <Forward className="h-3 w-3" />
                        </button>
                        {canPinItem && (
                          <button
                            type="button"
                            onClick={() => handleTogglePin(item.id)}
                            className={`rounded-md p-1 transition hover:bg-black/10 dark:hover:bg-white/10 ${
                              item.pinnedAt ? "text-amber-600 opacity-100" : "opacity-70 hover:opacity-100"
                            }`}
                            title={item.pinnedAt ? "Unpin message" : "Pin important circular"}
                            aria-label={item.pinnedAt ? "Unpin message" : "Pin message"}
                          >
                            <Pin className="h-3 w-3" />
                          </button>
                        )}
                        {item.textContent && (
                          <button
                            type="button"
                            onClick={() => handleCopyText(item.id, item.textContent!)}
                            className="rounded-md px-1.5 py-0.5 text-[10px] font-medium opacity-75 transition hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
                            title="Copy text"
                          >
                            {copiedId === item.id ? (
                              <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-300">
                                <Check className="h-3 w-3" /> Copied
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5">
                                <Copy className="h-3 w-3" /> Copy
                              </span>
                            )}
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            className="rounded-md p-0.5 opacity-60 transition hover:bg-rose-500/15 hover:text-rose-600 hover:opacity-100 dark:hover:text-rose-400"
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {item.replyTo && (
                      <button
                        type="button"
                        onClick={() => {
                          document
                            .getElementById(`item-${item.replyTo!.id}`)
                            ?.scrollIntoView({ behavior: "smooth", block: "center" });
                        }}
                        className="mb-1.5 block w-full rounded-lg border-l-4 border-[#00a884] bg-black/5 px-2.5 py-1.5 text-left text-[11px] hover:bg-black/10 dark:bg-black/25"
                      >
                        <div className="font-bold opacity-90">{item.replyTo.senderName}</div>
                        <div className="truncate opacity-75">
                          {item.replyTo.preview || "Attachment"}
                        </div>
                      </button>
                    )}

                    {item.itemType === "image" && item.storageKey && (
                      <div className="mb-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item)}
                          className="block overflow-hidden rounded-xl bg-black/5"
                        >
                          <img
                            src={fileUrl}
                            alt={item.fileName || "Shared photo"}
                            className="max-h-72 w-auto object-contain"
                          />
                        </button>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] opacity-75">
                          <span className="inline-flex items-center gap-1 truncate">
                            <ImageIcon className="h-3 w-3" />
                            {item.fileName} · {formatBytes(item.fileSize)}
                          </span>
                          <a href={downloadUrl} className="font-semibold hover:underline">
                            Save
                          </a>
                        </div>
                      </div>
                    )}

                    {item.itemType === "video" && item.storageKey && (
                      <div className="mb-1.5">
                        <video
                          src={fileUrl}
                          controls
                          preload="metadata"
                          playsInline
                          className="max-h-72 w-full rounded-xl bg-black"
                        />
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] opacity-75">
                          <span className="inline-flex items-center gap-1 truncate">
                            <Film className="h-3 w-3" />
                            {item.fileName} · {formatBytes(item.fileSize)}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPreviewItem(item)}
                              className="font-semibold hover:underline"
                            >
                              Expand
                            </button>
                            <a href={downloadUrl} className="font-semibold hover:underline">
                              Save
                            </a>
                          </div>
                        </div>
                      </div>
                    )}

                    {item.itemType === "audio" && item.storageKey && (
                      <div className="mb-1.5 rounded-xl bg-black/5 p-2.5 dark:bg-black/25">
                        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 font-semibold">
                            <Volume2 className="h-3.5 w-3.5 text-[#00a884]" />
                            {item.fileName || "Voice Note"}
                          </span>
                          <a href={downloadUrl} className="font-semibold hover:underline">
                            Save
                          </a>
                        </div>
                        <audio src={fileUrl} controls preload="metadata" className="h-9 w-full min-w-[210px]" />
                      </div>
                    )}

                    {(item.itemType === "pdf" || item.itemType === "file") && item.storageKey && (
                      <div className="mb-1.5 flex items-center justify-between gap-3 rounded-xl bg-black/5 p-2.5 dark:bg-black/25">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                              item.itemType === "pdf"
                                ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                                : "bg-sky-500/15 text-sky-600 dark:text-sky-400"
                            }`}
                          >
                            {item.itemType === "pdf" ? (
                              <FileText className="h-4 w-4" />
                            ) : (
                              <FileIcon className="h-4 w-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold">
                              {item.fileName}
                            </div>
                            <div className="text-[10px] opacity-70">
                              {formatBytes(item.fileSize)}
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.itemType === "pdf" && (
                            <button
                              type="button"
                              onClick={() => setPreviewItem(item)}
                              className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2 py-1 text-[11px] font-semibold text-slate-800 hover:bg-white dark:bg-white/10 dark:text-white"
                            >
                              <Eye className="h-3 w-3" />
                              View
                            </button>
                          )}
                          <a
                            href={downloadUrl}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#00a884] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#008f6f]"
                          >
                            <Download className="h-3 w-3" />
                            Get
                          </a>
                        </div>
                      </div>
                    )}

                    {item.textContent && (
                      <div>
                        <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed">
                          {renderMentionText(item.textContent, user.name)}
                        </p>
                        {urls.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {urls.map((u) => (
                              <a
                                key={u}
                                href={u}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg bg-black/5 px-2 py-0.5 text-[11px] font-medium text-[#027eb5] hover:underline dark:bg-black/20 dark:text-[#53bdeb]"
                              >
                                <ExternalLink className="h-3 w-3" />
                                <span className="max-w-[220px] truncate">{u}</span>
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleReaction(item.id, "super_fire")}
                          title={
                            superFire?.userNames.length
                              ? `Super Fire by: ${superFire.userNames.join(", ")}`
                              : "React Super Fire"
                          }
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition active:scale-95 ${
                            hasSuperFired
                              ? "bg-gradient-to-r from-orange-500 via-amber-500 to-rose-500 text-white shadow-xs"
                              : hasAnySuperFire
                              ? "bg-orange-500/15 text-orange-700 hover:bg-orange-500/25 dark:bg-orange-500/25 dark:text-orange-200"
                              : "bg-black/5 opacity-75 hover:bg-orange-500/15 hover:text-orange-600 hover:opacity-100 dark:bg-white/10"
                          }`}
                        >
                          <Flame
                            className={`h-3.5 w-3.5 ${
                              hasAnySuperFire ? "fire-flame-icon text-orange-300" : ""
                            }`}
                          />
                          <span>Super Fire</span>
                          {hasAnySuperFire && (
                            <span className="ml-0.5 rounded-full bg-black/20 px-1.5 text-[10px]">
                              {superFire!.count}
                            </span>
                          )}
                        </button>

                        {superFire && superFire.userNames.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {superFire.userNames.slice(0, 5).map((rName, idx) => (
                              <span
                                key={`${rName}-${idx}`}
                                className="inline-flex items-center gap-0.5 rounded-full border border-orange-400/50 bg-gradient-to-r from-orange-500/20 to-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-orange-800 dark:text-orange-200"
                              >
                                <span aria-hidden="true">🔥</span>
                                {rName}
                              </span>
                            ))}
                            {superFire.userNames.length > 5 && (
                              <span
                                title={superFire.userNames.join(", ")}
                                className="rounded-full bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700 dark:text-orange-200"
                              >
                                +{superFire.userNames.length - 5}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-[10px] opacity-70">
                        {(seenCount > 0 || downloadedCount > 0) && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReceiptsId(receiptsExpanded ? null : item.id)
                            }
                            className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-medium hover:bg-black/10 dark:hover:bg-white/10"
                            title="View Seen & Downloaded details"
                          >
                            <Eye className="h-3 w-3" />
                            {seenCount}
                            {Boolean(item.storageKey) && (
                              <>
                                <span>·</span>
                                <Download className="h-3 w-3" />
                                {downloadedCount}
                              </>
                            )}
                          </button>
                        )}
                        <span>
                          {new Date(item.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                    </div>

                    {receiptsExpanded && receiptsList.length > 0 && (
                      <div className="mt-1.5 rounded-lg bg-black/5 px-2.5 py-1.5 text-[10.5px] dark:bg-black/25">
                        <div>
                          <span className="font-semibold">Viewed ({seenCount}):</span>{" "}
                          {seenByNames.length > 0
                            ? seenByNames.join(", ")
                            : "No other viewers yet"}
                        </div>
                        {Boolean(item.storageKey) && (
                          <div className="mt-0.5">
                            <span className="font-semibold">Downloaded ({downloadedCount}):</span>{" "}
                            {downloadedByNames.length > 0
                              ? downloadedByNames.join(", ")
                              : "None yet"}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Bottom Composer */}
      <footer
        className={`border-t border-slate-200 bg-[#f0f2f5] px-3 py-2.5 dark:border-slate-800 dark:bg-[#202c33] sm:px-5 ${
          !showBackOnMobile ? "pb-20 md:pb-2.5" : ""
        }`}
      >
        <div className="mx-auto max-w-4xl">
          {isDmBlocked || (!canSendText && !canUploadFiles) ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-xs text-slate-500 dark:bg-[#111b21] dark:text-[#8696a0]">
              <Lock className="h-4 w-4" />
              {isDmBlocked
                ? "Direct messaging is disabled for your current role."
                : `Read-only mode (${user.roleName}): you can view and download items here.`}
            </div>
          ) : (
            <>
              {uploadStatus && (
                <div className="mb-2 flex items-center gap-2 rounded-xl bg-white px-3 py-1.5 text-xs font-medium text-[#008069] shadow-2xs dark:bg-[#111b21] dark:text-[#00a884]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {uploadStatus}
                </div>
              )}

              {replyingTo && (
                <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border-l-4 border-[#00a884] bg-white px-3 py-2 text-xs shadow-2xs dark:bg-[#111b21]">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-[#008069] dark:text-[#00a884]">
                      Replying to {replyingTo.senderName}
                    </div>
                    <div className="truncate text-slate-600 dark:text-slate-300">
                      {replyingTo.fileName || replyingTo.textContent || "Message"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    aria-label="Cancel reply"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {mentionSuggestions.length > 0 && canSendText && (
                <div className="mb-2 flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-700 dark:bg-[#111b21]">
                  {mentionSuggestions.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => insertMention(m.label)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#f0f2f5] px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-[#00a884] hover:text-white dark:bg-[#202c33] dark:text-slate-100"
                    >
                      <span>@{m.label}</span>
                      <span className="text-[10px] opacity-65">{m.subtitle}</span>
                    </button>
                  ))}
                </div>
              )}

              {recordingVoice ? (
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-2.5 shadow-2xs dark:bg-[#2a3942]">
                  <div className="flex items-center gap-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500" />
                    Recording Voice Note ·{" "}
                    {`${Math.floor(voiceSeconds / 60)}:${String(voiceSeconds % 60).padStart(2, "0")}`}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => stopVoiceRecording(true)}
                      className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => stopVoiceRecording(false)}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#00a884] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#008f6f]"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      Send Voice
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canUploadFiles && (
                      <>
                        <input
                          ref={fileInputRef}
                          type="file"
                          multiple
                          className="hidden"
                          onChange={async (e) => {
                            const list = Array.from(e.target.files || []);
                            e.target.value = "";
                            await handleUploadFiles(list);
                          }}
                        />
                        <input
                          ref={folderInputRef}
                          type="file"
                          multiple
                          className="hidden"
                          onChange={async (e) => {
                            const list = Array.from(e.target.files || []);
                            e.target.value = "";
                            await handleUploadFiles(list);
                          }}
                        />
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-2xs transition hover:bg-slate-100 disabled:opacity-50 dark:bg-[#2a3942] dark:text-[#d1d7db]"
                          title="Attach Photos, Videos, PDFs, or Files"
                          aria-label="Attach files"
                        >
                          <Paperclip className="h-3.5 w-3.5 text-[#00a884]" />
                          <span>Files</span>
                        </button>
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => setScanModalOpen(true)}
                          className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-2xs transition hover:bg-slate-100 disabled:opacity-50 dark:bg-[#2a3942] dark:text-[#d1d7db]"
                          title="Scan pages to PDF"
                          aria-label="Scan to PDF"
                        >
                          <Camera className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
                          <span>Scan PDF</span>
                        </button>
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => folderInputRef.current?.click()}
                          className="hidden items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-2xs transition hover:bg-slate-100 disabled:opacity-50 dark:bg-[#2a3942] dark:text-[#d1d7db] sm:inline-flex"
                          title="Upload an entire Folder"
                          aria-label="Upload folder"
                        >
                          <FolderUp className="h-3.5 w-3.5 text-amber-500" />
                          <span>Folder</span>
                        </button>
                      </>
                    )}

                    {canSendText && (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={handleQuickPasteButton}
                        className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-2xs transition hover:bg-slate-100 disabled:opacity-50 dark:bg-[#2a3942] dark:text-[#d1d7db]"
                        title="Paste clipboard text or image"
                        aria-label="Paste from clipboard"
                      >
                        <ClipboardPaste className="h-3.5 w-3.5 text-sky-500" />
                        <span>Paste</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-end gap-2">
                    {canSendText && (
                      <div className="min-w-0 flex-1 rounded-2xl bg-white px-4 py-2 shadow-2xs dark:bg-[#2a3942]">
                        <textarea
                          rows={1}
                          value={composerText}
                          onChange={(e) => setComposerText(e.target.value)}
                          onPaste={handlePasteEvent}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              handleSendText();
                            }
                          }}
                          placeholder={`Message ${channel.title} (type @ to mention, Ctrl+V screenshot)...`}
                          className="max-h-28 w-full resize-none bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white"
                        />
                      </div>
                    )}

                    {canUploadFiles && (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={startVoiceRecording}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-slate-600 shadow-2xs transition hover:bg-slate-100 disabled:opacity-50 dark:bg-[#2a3942] dark:text-[#aebac1]"
                        title="Record Voice Note"
                        aria-label="Record voice note"
                      >
                        <Mic className="h-4.5 w-4.5" />
                      </button>
                    )}

                    {canSendText && (
                      <button
                        type="button"
                        disabled={sending || !composerText.trim()}
                        onClick={handleSendText}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white shadow-sm transition hover:bg-[#008f6f] disabled:opacity-40"
                        aria-label="Send message"
                      >
                        <Send className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </footer>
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
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${avatarColorFor(
                            member.id
                          )}`}
                        >
                          {member.name.slice(0, 2).toUpperCase()}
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
          canInstallPwa={Boolean(installPrompt)}
          showAdminConsole={showAdminConsole}
          onToggleDarkMode={toggleDarkMode}
          onToggleAlerts={toggleAlerts}
          onInstallPwa={handleInstallPwa}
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
