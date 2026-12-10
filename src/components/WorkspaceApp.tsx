"use client";

import {
  Bell,
  BellOff,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileText,
  Film,
  Hash,
  Image as ImageIcon,
  Laptop,
  Lock,
  Menu,
  Moon,
  Paperclip,
  QrCode,
  Search,
  Send,
  Shield,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  UploadCloud,
  User as UserIcon,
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
import { LinkDeviceModal } from "./LinkDeviceModal";
import { PreviewModal } from "./PreviewModal";

interface WorkspaceAppProps {
  bootstrap: BootstrapPayload;
  onRefreshBootstrap: () => Promise<void>;
  onRevoked: () => void;
}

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

const ITEM_BADGE_MAP: Record<ItemType, { label: string; cls: string }> = {
  text: {
    label: "Text",
    cls: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300",
  },
  image: {
    label: "Photo",
    cls: "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
  },
  video: {
    label: "Video",
    cls: "bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300",
  },
  pdf: {
    label: "PDF",
    cls: "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
  },
  file: {
    label: "File",
    cls: "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
  },
};

export function WorkspaceApp({
  bootstrap,
  onRefreshBootstrap,
  onRevoked,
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
  const showAdminConsole =
    user.role === "admin" || hasAnyAdminPermission(user.permissions || []);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [channel, setChannel] = useState<ActiveChannel>({
    scopeType: "personal",
    scopeId: user.id,
    title: "My Devices",
    subtitle: `Synced across your ${bootstrap.myDevices.length} linked device(s)`,
  });

  const [items, setItems] = useState<ItemWithSender[]>([]);
  const [loadingItems, setLoadingItems] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<FilterChip>("all");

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
  const [sseConnected, setSseConnected] = useState(false);

  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const channelRef = useRef(channel);
  channelRef.current = channel;
  const alertsRef = useRef(alertsEnabled);
  alertsRef.current = alertsEnabled;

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

  // Fallback to My Devices if the currently open room was deleted
  useEffect(() => {
    if (
      channel.scopeType === "room" &&
      !bootstrap.rooms.some((r) => r.id === channel.scopeId)
    ) {
      setChannel({
        scopeType: "personal",
        scopeId: user.id,
        title: "My Devices",
        subtitle: `Synced across your ${bootstrap.myDevices.length} linked device(s)`,
      });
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
        const res = await fetch(`/api/items?${params.toString()}`);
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
        }
      } finally {
        if (!silent) setLoadingItems(false);
      }
    },
    [onRevoked]
  );

  useEffect(() => {
    fetchItems(channel, typeFilter, searchQuery);
  }, [channel, typeFilter, searchQuery, fetchItems]);

  // Realtime SSE connection for instant cross-network updates & instant admin revocation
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
        if (event.type === "workspace:updated") {
          onRefreshBootstrap();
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
  }, [device.id, user.id, onRefreshBootstrap, onRevoked]);

  // Refresh when tab regains focus (helps on mobile wake-up / network switch)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        fetchItems(channelRef.current, typeFilter, searchQuery, true);
        onRefreshBootstrap();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [fetchItems, onRefreshBootstrap, searchQuery, typeFilter]);

  // Serverless cloud sync fallback (for Vercel + Supabase where SSE isn't shared across instances)
  useEffect(() => {
    if (bootstrap.storageMode !== "supabase") return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchItems(channelRef.current, typeFilter, searchQuery, true);
        onRefreshBootstrap();
      }
    }, 3500);
    return () => clearInterval(timer);
  }, [bootstrap.storageMode, fetchItems, onRefreshBootstrap, searchQuery, typeFilter]);

  const otherStaff = useMemo(
    () => bootstrap.staff.filter((s) => s.id !== user.id && s.status === "active"),
    [bootstrap.staff, user.id]
  );

  const selectChannel = (next: ActiveChannel) => {
    setChannel(next);
    setSidebarOpen(false);
    setErrorBanner(null);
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
      setItems((prev) => (prev.some((i) => i.id === data.item.id) ? prev : [data.item, ...prev]));
      showToast("Sent");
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
      showToast(files.length > 1 ? `Uploaded ${files.length} files` : "File shared");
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

  const handleDeleteItem = async (itemId: string) => {
    const res = await fetch(`/api/items/${itemId}`, { method: "DELETE" });
    if (res.ok) {
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      showToast("Item deleted");
    } else {
      const err = await res.json().catch(() => ({}));
      setErrorBanner(err.error || "Could not delete item");
    }
  };

  const toggleAlerts = async () => {
    if (typeof Notification === "undefined") {
      setErrorBanner("Desktop notifications are not supported in this browser.");
      return;
    }
    if (Notification.permission === "granted") {
      setAlertsEnabled((v) => !v);
      return;
    }
    const perm = await Notification.requestPermission();
    setAlertsEnabled(perm === "granted");
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const filterOptions: Array<{ key: FilterChip; label: string }> = [
    { key: "all", label: "All" },
    { key: "text", label: "Text & Links" },
    { key: "image", label: "Photos" },
    { key: "video", label: "Videos" },
    { key: "pdf", label: "PDFs" },
    { key: "file", label: "Files" },
  ];

  const isDmBlocked = channel.scopeType === "dm" && !canDirectMsg;

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 text-sm font-extrabold text-white shadow-md">
              97
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-white">{workspace.schoolName}</div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <span
                  className={`h-2 w-2 rounded-full ${
                    sseConnected || bootstrap.storageMode === "supabase"
                      ? "bg-emerald-400"
                      : "bg-amber-400"
                  }`}
                />
                {bootstrap.storageMode === "supabase" ? "Cloud Sync" : sseConnected ? "Live Sync" : "Reconnecting"}
              </div>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 md:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        <div>
          <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Personal Space
          </div>
          <button
            type="button"
            onClick={() =>
              selectChannel({
                scopeType: "personal",
                scopeId: user.id,
                title: "My Devices",
                subtitle: `Synced across your ${bootstrap.myDevices.length} linked device(s)`,
              })
            }
            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition ${
              channel.scopeType === "personal"
                ? "bg-gradient-to-r from-indigo-600 to-indigo-500 font-semibold text-white shadow-sm"
                : "text-slate-300 hover:bg-slate-800/80"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Laptop className="h-4 w-4 shrink-0" />
              My Devices
            </span>
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px]">
              {bootstrap.myDevices.length}
            </span>
          </button>
        </div>

        <div>
          <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Office Rooms ({bootstrap.rooms.length})
          </div>
          <div className="space-y-1">
            {bootstrap.rooms.map((room) => {
              const active = channel.scopeType === "room" && channel.scopeId === room.id;
              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() =>
                    selectChannel({
                      scopeType: "room",
                      scopeId: room.id,
                      title: `# ${room.name}`,
                      subtitle: room.description || "Office room",
                    })
                  }
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition ${
                    active
                      ? "bg-gradient-to-r from-indigo-600 to-indigo-500 font-semibold text-white shadow-sm"
                      : "text-slate-300 hover:bg-slate-800/80"
                  }`}
                >
                  <Hash className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="truncate">{room.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Direct (Staff)
          </div>
          {otherStaff.length === 0 ? (
            <div className="px-3 py-2 text-xs text-slate-500">
              No other staff joined yet. Use Admin Console to invite staff.
            </div>
          ) : (
            <div className="space-y-1">
              {otherStaff.map((member) => {
                const dmId = canonicalDmScopeId(user.id, member.id);
                const active = channel.scopeType === "dm" && channel.scopeId === dmId;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() =>
                      selectChannel({
                        scopeType: "dm",
                        scopeId: dmId,
                        title: member.name,
                        subtitle: `Direct transfer · ${member.title}`,
                      })
                    }
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition ${
                      active
                        ? "bg-gradient-to-r from-indigo-600 to-indigo-500 font-semibold text-white shadow-sm"
                        : "text-slate-300 hover:bg-slate-800/80"
                    }`}
                  >
                    <UserIcon className="h-4 w-4 shrink-0 text-slate-400" />
                    <div className="min-w-0">
                      <div className="truncate">{member.name}</div>
                      <div className="truncate text-[10px] text-slate-400">
                        {member.roleName || member.title}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="space-y-2 border-t border-slate-800/80 p-3">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setDevicesModalOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-2.5 py-2 text-xs font-medium text-slate-200 ring-1 ring-slate-800 hover:bg-slate-800"
          >
            <QrCode className="h-3.5 w-3.5 text-sky-400" />
            Pair Device
          </button>
          <button
            type="button"
            onClick={toggleAlerts}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-2.5 py-2 text-xs font-medium text-slate-200 ring-1 ring-slate-800 hover:bg-slate-800"
          >
            {alertsEnabled ? (
              <Bell className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <BellOff className="h-3.5 w-3.5 text-slate-400" />
            )}
            {alertsEnabled ? "Alerts On" : "Alerts Off"}
          </button>
        </div>

        {showAdminConsole && (
          <button
            type="button"
            onClick={() => setAdminModalOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500/20 px-3 py-2 text-xs font-semibold text-indigo-300 ring-1 ring-indigo-500/40 hover:bg-indigo-500/30"
          >
            <Shield className="h-3.5 w-3.5" />
            Admin & Role Console
          </button>
        )}

        {installPrompt && (
          <button
            type="button"
            onClick={handleInstallPwa}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            <Smartphone className="h-3.5 w-3.5" />
            Install App on Device
          </button>
        )}

        <div className="rounded-xl bg-slate-900/90 px-3 py-2 text-[11px] ring-1 ring-slate-800/80">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-semibold text-slate-100">{user.name}</span>
            <span className="shrink-0 rounded-md bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300">
              {user.roleName}
            </span>
          </div>
          <div className="mt-0.5 truncate text-slate-400">
            {device.label} · {device.platform}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="relative flex h-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
      onDragOver={(e) => {
        if (!canUploadFiles || isDmBlocked) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        setDragging(false);
        if (!canUploadFiles || isDmBlocked) return;
        const files = Array.from(e.dataTransfer?.files || []);
        if (files.length > 0) {
          await handleUploadFiles(files);
        }
      }}
    >
      {/* Drag & Drop Overlay */}
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center bg-indigo-950/80 text-white backdrop-blur-xs">
          <UploadCloud className="mb-3 h-14 w-14 text-sky-300" />
          <div className="text-xl font-bold">Drop files to share into {channel.title}</div>
          <div className="mt-1 text-sm text-indigo-200">
            Photos, videos, PDFs, or any document
          </div>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden w-72 shrink-0 md:block">{renderSidebarContent()}</aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="w-72 shrink-0">{renderSidebarContent()}</div>
          <div className="flex-1 bg-slate-950/60" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <main className="flex min-w-0 flex-1 flex-col">
        {/* Header + Search + Filters */}
        <header className="border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 md:hidden"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-base font-bold text-slate-900 dark:text-white sm:text-lg">
                    {channel.title}
                  </h1>
                  <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300 sm:inline-block">
                    {items.length} item{items.length === 1 ? "" : "s"}
                  </span>
                </div>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {channel.subtitle}
                </p>
              </div>
            </div>

            <div className="flex w-full items-center gap-2 sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search text, files, staff..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-xs text-slate-800 outline-none focus:border-indigo-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-900"
                />
              </div>
              <button
                type="button"
                onClick={toggleDarkMode}
                className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
                aria-label="Toggle theme"
              >
                {darkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {filterOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setTypeFilter(opt.key)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  typeFilter === opt.key
                    ? "bg-indigo-600 text-white shadow-2xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </header>

        {/* Items Timeline */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {errorBanner && (
            <div className="mx-auto mb-4 flex max-w-4xl items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
              <span>{errorBanner}</span>
              <button type="button" onClick={() => setErrorBanner(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {loadingItems ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              Loading shared items...
            </div>
          ) : items.length === 0 ? (
            <div className="mx-auto mt-10 max-w-md rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center shadow-2xs dark:border-slate-700 dark:bg-slate-900">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-500 dark:bg-indigo-950 dark:text-indigo-400">
                <Sparkles className="h-6 w-6" />
              </div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Nothing shared here yet
              </h3>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                {canSendText || canUploadFiles
                  ? "Paste copied text or screenshots (Ctrl+V), drag & drop photos/videos/PDFs, or use the attach button below."
                  : "Items shared into this room will appear here automatically."}
              </p>
            </div>
          ) : (
            <div className="mx-auto max-w-4xl space-y-3">
              {items.map((item) => {
                const canDelete =
                  hasPerm("delete_any_item") ||
                  (item.senderUserId === user.id && hasPerm("delete_own_items"));
                const urls = item.textContent ? extractUrls(item.textContent) : [];
                const fileUrl = `/api/files/${item.id}`;
                const downloadUrl = `/api/files/${item.id}?download=1`;
                const badge = ITEM_BADGE_MAP[item.itemType] || ITEM_BADGE_MAP.file;

                return (
                  <article
                    key={item.id}
                    className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs transition hover:border-indigo-200 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-100 to-sky-100 text-xs font-bold text-indigo-700 dark:from-indigo-950 dark:to-sky-950 dark:text-indigo-300">
                          {item.senderName.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {item.senderName}
                            </span>
                            {item.senderDeviceLabel && (
                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {item.senderDeviceLabel}
                              </span>
                            )}
                            <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {new Date(item.createdAt).toLocaleString()}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        {item.textContent && (
                          <button
                            type="button"
                            onClick={() => handleCopyText(item.id, item.textContent!)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            {copiedId === item.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            {copiedId === item.id ? "Copied!" : "Copy"}
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                            title="Delete item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {item.textContent && (
                      <div className="mt-3">
                        <p className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 dark:bg-slate-950/70 dark:text-slate-200">
                          {item.textContent}
                        </p>
                        {urls.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {urls.map((u) => (
                              <a
                                key={u}
                                href={u}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                              >
                                <ExternalLink className="h-3 w-3" />
                                <span className="max-w-xs truncate">{u}</span>
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {item.itemType === "image" && item.storageKey && (
                      <div className="mt-3">
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item)}
                          className="group relative block overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950"
                        >
                          <img
                            src={fileUrl}
                            alt={item.fileName || "Shared photo"}
                            className="max-h-80 w-auto object-contain transition group-hover:scale-[1.01]"
                          />
                        </button>
                        <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                          <span className="flex items-center gap-1.5 truncate">
                            <ImageIcon className="h-3.5 w-3.5 text-sky-500" />
                            {item.fileName} · {formatBytes(item.fileSize)}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPreviewItem(item)}
                              className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                            >
                              Zoom
                            </button>
                            <a
                              href={downloadUrl}
                              className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-indigo-600 dark:text-slate-200 dark:hover:text-indigo-400"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Save
                            </a>
                          </div>
                        </div>
                      </div>
                    )}

                    {item.itemType === "video" && item.storageKey && (
                      <div className="mt-3">
                        <video
                          src={fileUrl}
                          controls
                          preload="metadata"
                          playsInline
                          className="max-h-80 w-full rounded-xl bg-black"
                        />
                        <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                          <span className="flex items-center gap-1.5 truncate">
                            <Film className="h-3.5 w-3.5 text-purple-500" />
                            {item.fileName} · {formatBytes(item.fileSize)}
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setPreviewItem(item)}
                              className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Theater
                            </button>
                            <a
                              href={downloadUrl}
                              className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-indigo-600 dark:text-slate-200 dark:hover:text-indigo-400"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Download
                            </a>
                          </div>
                        </div>
                      </div>
                    )}

                    {(item.itemType === "pdf" || item.itemType === "file") && item.storageKey && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-950/60">
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                              item.itemType === "pdf"
                                ? "bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-400"
                                : "bg-sky-100 text-sky-600 dark:bg-sky-950 dark:text-sky-400"
                            }`}
                          >
                            {item.itemType === "pdf" ? (
                              <FileText className="h-5 w-5" />
                            ) : (
                              <FileIcon className="h-5 w-5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                              {item.fileName}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {formatBytes(item.fileSize)}
                              {item.mimeType ? ` · ${item.mimeType}` : ""}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {item.itemType === "pdf" && (
                            <button
                              type="button"
                              onClick={() => setPreviewItem(item)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950 dark:text-indigo-300"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              View PDF
                            </button>
                          )}
                          <a
                            href={downloadUrl}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download
                          </a>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Universal Composer & Dropzone */}
        <footer className="border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
          <div className="mx-auto max-w-4xl">
            {isDmBlocked || (!canSendText && !canUploadFiles) ? (
              <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <Lock className="h-4 w-4" />
                {isDmBlocked
                  ? "Direct messaging is disabled for your current role."
                  : `Read-only mode (${user.roleName}): you can view and download items here.`}
              </div>
            ) : (
              <>
                {uploadStatus && (
                  <div className="mb-2 flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                    <UploadCloud className="h-4 w-4 animate-pulse" />
                    {uploadStatus}
                  </div>
                )}

                <div className="flex flex-col gap-2 rounded-2xl border border-slate-300 bg-slate-50 p-2 focus-within:border-indigo-500 focus-within:bg-white dark:border-slate-700 dark:bg-slate-950 dark:focus-within:bg-slate-900">
                  {canSendText && (
                    <textarea
                      rows={2}
                      value={composerText}
                      onChange={(e) => setComposerText(e.target.value)}
                      onPaste={handlePasteEvent}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSendText();
                        }
                      }}
                      placeholder={`Paste text, links, or Ctrl+V screenshots into ${channel.title}...`}
                      className="w-full resize-none bg-transparent px-2 py-1 text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
                    />
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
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
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            <Paperclip className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                            Files / Photos / Video / PDF
                          </button>
                        </>
                      )}
                      {canSendText && (
                        <button
                          type="button"
                          disabled={sending}
                          onClick={handleQuickPasteButton}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          <ClipboardPaste className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                          Paste
                        </button>
                      )}
                    </div>

                    {canSendText && (
                      <button
                        type="button"
                        disabled={sending || !composerText.trim()}
                        onClick={handleSendText}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Send
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </footer>
      </main>

      {/* Floating Toast */}
      {toastMsg && (
        <div className="fixed right-5 bottom-24 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg dark:bg-indigo-600">
          <Check className="h-4 w-4 text-emerald-400 dark:text-white" />
          {toastMsg}
        </div>
      )}

      <PreviewModal item={previewItem} onClose={() => setPreviewItem(null)} />
      <LinkDeviceModal
        open={devicesModalOpen}
        onClose={() => setDevicesModalOpen(false)}
        devices={bootstrap.myDevices}
        currentDeviceId={device.id}
        onDevicesChanged={onRefreshBootstrap}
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
