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
  Menu,
  Paperclip,
  QrCode,
  Search,
  Send,
  Shield,
  Smartphone,
  Trash2,
  UploadCloud,
  User as UserIcon,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { uploadAndCreateItem } from "@/lib/client-upload";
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

export function WorkspaceApp({
  bootstrap,
  onRefreshBootstrap,
  onRevoked,
}: WorkspaceAppProps) {
  const user = bootstrap.user!;
  const device = bootstrap.device!;
  const workspace = bootstrap.workspace!;

  const [sidebarOpen, setSidebarOpen] = useState(false);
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
    if (!trimmed || sending) return;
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
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to send message");
    } finally {
      setSending(false);
    }
  };

  const handleUploadFiles = async (files: File[]) => {
    if (files.length === 0) return;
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
    if (pastedFiles.length > 0) {
      e.preventDefault();
      await handleUploadFiles(pastedFiles);
    }
  };

  const handleQuickPasteButton = async () => {
    try {
      if (navigator.clipboard?.read) {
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
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleDeleteItem = async (itemId: string) => {
    const res = await fetch(`/api/items/${itemId}`, { method: "DELETE" });
    if (res.ok) {
      setItems((prev) => prev.filter((i) => i.id !== itemId));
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

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-slate-900 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-500 font-bold text-white">
              97
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-white">{workspace.schoolName}</div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <span
                  className={`h-2 w-2 rounded-full ${
                    sseConnected ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
                {sseConnected ? "Live Sync" : "Reconnecting"} · {bootstrap.storageMode === "supabase" ? "Cloud" : "Local"}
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
                ? "bg-indigo-600 font-semibold text-white"
                : "text-slate-300 hover:bg-slate-800"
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
            Office Rooms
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
                      ? "bg-indigo-600 font-semibold text-white"
                      : "text-slate-300 hover:bg-slate-800"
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
                        ? "bg-indigo-600 font-semibold text-white"
                        : "text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    <UserIcon className="h-4 w-4 shrink-0 text-slate-400" />
                    <div className="min-w-0">
                      <div className="truncate">{member.name}</div>
                      <div className="truncate text-[10px] text-slate-400">{member.title}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="space-y-2 border-t border-slate-800 p-3">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setDevicesModalOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <QrCode className="h-3.5 w-3.5 text-sky-400" />
            Pair Device
          </button>
          <button
            type="button"
            onClick={toggleAlerts}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            {alertsEnabled ? (
              <Bell className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <BellOff className="h-3.5 w-3.5 text-slate-400" />
            )}
            {alertsEnabled ? "Alerts On" : "Alerts Off"}
          </button>
        </div>

        {user.role === "admin" && (
          <button
            type="button"
            onClick={() => setAdminModalOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500/20 px-3 py-2 text-xs font-semibold text-indigo-300 ring-1 ring-indigo-500/40 hover:bg-indigo-500/30"
          >
            <Shield className="h-3.5 w-3.5" />
            Admin Console & QR Invites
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

        <div className="rounded-xl bg-slate-950/60 px-3 py-2 text-[11px]">
          <div className="truncate font-semibold text-slate-200">{user.name}</div>
          <div className="truncate text-slate-400">
            {device.label} · {device.platform}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="relative flex h-screen overflow-hidden bg-slate-50"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        setDragging(false);
        const files = Array.from(e.dataTransfer?.files || []);
        if (files.length > 0) {
          await handleUploadFiles(files);
        }
      }}
    >
      {/* Drag & Drop Overlay */}
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center bg-indigo-950/75 text-white backdrop-blur-xs">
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
          <div className="flex-1 bg-slate-900/50" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <main className="flex min-w-0 flex-1 flex-col">
        {/* Header + Search + Filters */}
        <header className="border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 md:hidden"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-base font-bold text-slate-900 sm:text-lg">
                  {channel.title}
                </h1>
                <p className="truncate text-xs text-slate-500">{channel.subtitle}</p>
              </div>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search text, files, staff..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-xs text-slate-800 outline-none focus:border-indigo-400 focus:bg-white"
              />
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
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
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
            <div className="mb-4 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
              <span>{errorBanner}</span>
              <button type="button" onClick={() => setErrorBanner(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {loadingItems ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading shared items...</div>
          ) : items.length === 0 ? (
            <div className="mx-auto mt-10 max-w-md rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <UploadCloud className="mx-auto mb-3 h-10 w-10 text-indigo-400" />
              <h3 className="text-sm font-semibold text-slate-900">Nothing shared here yet</h3>
              <p className="mt-1 text-xs text-slate-500">
                Paste copied text or screenshots (<kbd className="rounded bg-slate-100 px-1">Ctrl+V</kbd>),
                drag & drop photos/videos/PDFs, or use the attach button below.
              </p>
            </div>
          ) : (
            <div className="mx-auto max-w-4xl space-y-3">
              {items.map((item) => {
                const canDelete = user.role === "admin" || item.senderUserId === user.id;
                const urls = item.textContent ? extractUrls(item.textContent) : [];
                const fileUrl = `/api/files/${item.id}`;
                const downloadUrl = `/api/files/${item.id}?download=1`;

                return (
                  <article
                    key={item.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-slate-300"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
                          {item.senderName.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="font-semibold text-slate-900">{item.senderName}</span>
                            {item.senderDeviceLabel && (
                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                {item.senderDeviceLabel}
                              </span>
                            )}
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
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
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
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Delete item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {item.textContent && (
                      <div className="mt-3">
                        <p className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800">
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
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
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
                          className="group relative block overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                        >
                          <img
                            src={fileUrl}
                            alt={item.fileName || "Shared photo"}
                            className="max-h-80 w-auto object-contain"
                          />
                        </button>
                        <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                          <span className="flex items-center gap-1.5 truncate">
                            <ImageIcon className="h-3.5 w-3.5 text-sky-500" />
                            {item.fileName} · {formatBytes(item.fileSize)}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPreviewItem(item)}
                              className="font-medium text-indigo-600 hover:underline"
                            >
                              Zoom
                            </button>
                            <a
                              href={downloadUrl}
                              className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-indigo-600"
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
                        <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                          <span className="flex items-center gap-1.5 truncate">
                            <Film className="h-3.5 w-3.5 text-purple-500" />
                            {item.fileName} · {formatBytes(item.fileSize)}
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setPreviewItem(item)}
                              className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Theater
                            </button>
                            <a
                              href={downloadUrl}
                              className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-indigo-600"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Download
                            </a>
                          </div>
                        </div>
                      </div>
                    )}

                    {(item.itemType === "pdf" || item.itemType === "file") && item.storageKey && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                              item.itemType === "pdf"
                                ? "bg-rose-100 text-rose-600"
                                : "bg-sky-100 text-sky-600"
                            }`}
                          >
                            {item.itemType === "pdf" ? (
                              <FileText className="h-5 w-5" />
                            ) : (
                              <FileIcon className="h-5 w-5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-slate-900">
                              {item.fileName}
                            </div>
                            <div className="text-xs text-slate-500">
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
                              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              View PDF
                            </button>
                          )}
                          <a
                            href={downloadUrl}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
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
        <footer className="border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="mx-auto max-w-4xl">
            {uploadStatus && (
              <div className="mb-2 flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700">
                <UploadCloud className="h-4 w-4 animate-pulse" />
                {uploadStatus}
              </div>
            )}

            <div className="flex flex-col gap-2 rounded-2xl border border-slate-300 bg-slate-50 p-2 focus-within:border-indigo-500 focus-within:bg-white">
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
                className="w-full resize-none bg-transparent px-2 py-1 text-sm text-slate-900 outline-none placeholder:text-slate-400"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2">
                <div className="flex items-center gap-1.5">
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
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <Paperclip className="h-3.5 w-3.5 text-indigo-600" />
                    Files / Photos / Video / PDF
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={handleQuickPasteButton}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5 text-sky-600" />
                    Paste
                  </button>
                </div>

                <button
                  type="button"
                  disabled={sending || !composerText.trim()}
                  onClick={handleSendText}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </div>
            </div>
          </div>
        </footer>
      </main>

      <PreviewModal item={previewItem} onClose={() => setPreviewItem(null)} />
      <LinkDeviceModal
        open={devicesModalOpen}
        onClose={() => setDevicesModalOpen(false)}
        devices={bootstrap.myDevices}
        currentDeviceId={device.id}
        onDevicesChanged={onRefreshBootstrap}
      />
      {user.role === "admin" && (
        <AdminPanel
          open={adminModalOpen}
          onClose={() => setAdminModalOpen(false)}
          currentUserId={user.id}
          onWorkspaceChanged={onRefreshBootstrap}
        />
      )}
    </div>
  );
}
