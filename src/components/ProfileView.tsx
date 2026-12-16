"use client";

import {
  Bell,
  BellOff,
  Check,
  Copy,
  Download,
  HardDrive,
  KeyRound,
  Laptop,
  Lock,
  Monitor,
  Moon,
  QrCode,
  Shield,
  Smartphone,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useState } from "react";
import { CHAT_WALLPAPERS, type ChatWallpaperId } from "@/lib/sound";
import type { BootstrapPayload, Invite } from "@/lib/types";
import { formatBytes } from "@/lib/utils";
import { QrCodeBox } from "./QrCodeBox";

interface ProfileViewProps {
  bootstrap: BootstrapPayload;
  darkMode: boolean;
  alertsEnabled: boolean;
  quietHoursEnabled?: boolean;
  soundEnabled: boolean;
  wallpaper: ChatWallpaperId;
  canInstallPwa: boolean;
  showAdminConsole: boolean;
  onToggleDarkMode: () => void;
  onToggleAlerts: () => void;
  onToggleQuietHours?: () => void;
  onToggleSound: () => void;
  onChangeWallpaper: (wp: ChatWallpaperId) => void;
  onInstallPwa: () => void;
  onOpenAppsModal: () => void;
  onOpenPinModal: () => void;
  onLockNow: () => void;
  onOpenAdminConsole: () => void;
  onRefreshBootstrap: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function ProfileView({
  bootstrap,
  darkMode,
  alertsEnabled,
  quietHoursEnabled = false,
  soundEnabled,
  wallpaper,
  canInstallPwa,
  showAdminConsole,
  onToggleDarkMode,
  onToggleAlerts,
  onToggleQuietHours,
  onToggleSound,
  onChangeWallpaper,
  onInstallPwa,
  onOpenAppsModal,
  onOpenPinModal,
  onLockNow,
  onOpenAdminConsole,
  onRefreshBootstrap,
  onNotify,
}: ProfileViewProps) {
  const user = bootstrap.user!;
  const device = bootstrap.device!;
  const workspace = bootstrap.workspace!;
  const storage = bootstrap.storageUsage;

  const [pairInvite, setPairInvite] = useState<Invite | null>(null);
  const [pairLoading, setPairLoading] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);
  const [copiedPair, setCopiedPair] = useState(false);

  const handleGenerateOwnQr = async () => {
    setPairLoading(true);
    setPairError(null);
    try {
      const res = await fetch("/api/devices/link", { method: "POST" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Could not generate pairing QR (${res.status})`);
      }
      const data = (await res.json()) as { invite: Invite };
      setPairInvite(data.invite);
      onNotify("Personal device pairing QR created");
    } catch (err) {
      setPairError(err instanceof Error ? err.message : "Failed to generate pairing QR");
    } finally {
      setPairLoading(false);
    }
  };

  const handleRemoveDevice = async (deviceId: string) => {
    const res = await fetch(`/api/devices/${deviceId}`, { method: "DELETE" });
    if (res.ok) {
      onNotify("Device removed");
      await onRefreshBootstrap();
    }
  };

  const pairUrl =
    pairInvite && typeof window !== "undefined"
      ? `${window.location.origin}/join/${pairInvite.code}`
      : "";

  const copyPairUrl = async () => {
    if (!pairUrl) return;
    await navigator.clipboard.writeText(pairUrl);
    setCopiedPair(true);
    onNotify("Pairing link copied");
    setTimeout(() => setCopiedPair(false), 1800);
  };

  const remPct = storage?.remainingPercent ?? 100;
  const barColor = remPct > 30 ? "bg-[#00a884]" : remPct > 10 ? "bg-amber-500" : "bg-rose-500";

  return (
    <div className="flex-1 overflow-y-auto bg-[#f0f2f5] p-4 pb-24 dark:bg-[#0b141a] sm:p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        {/* Profile Header Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#202c33]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#00a884] text-xl font-bold text-white shadow-sm">
                {user.name.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-bold text-slate-900 dark:text-white">{user.name}</h1>
                  <span className="rounded-full bg-[#00a884]/15 px-2.5 py-0.5 text-xs font-semibold text-[#008069] dark:text-[#00a884]">
                    {user.roleName}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-[#8696a0]">
                  {user.title} · {workspace.schoolName}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  This device: {device.label} ({device.platform})
                </p>
              </div>
            </div>

            {showAdminConsole && (
              <button
                type="button"
                onClick={onOpenAdminConsole}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Shield className="h-4 w-4" />
                Admin Console (Staff, Rooms & Roles)
              </button>
            )}
          </div>
        </div>

        {/* Mobile APK & Windows App Quick Download Banner */}
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-2xs dark:border-emerald-900/60 dark:bg-[#202c33]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#00a884] text-white">
                <Smartphone className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Install Ninety7 Connect App
                </h2>
                <p className="text-xs text-slate-600 dark:text-[#8696a0]">
                  Download the standalone Android .APK or Windows Desktop .EXE app.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href="https://github.com/verx-mysterio/ninety7-connect/releases/download/latest-apps/Ninety7-Connect.apk"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00a884] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#008f6f]"
              >
                <Download className="h-3.5 w-3.5" />
                Download APK
              </a>
              <button
                type="button"
                onClick={onOpenAppsModal}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#111b21] dark:text-slate-200"
              >
                <Monitor className="h-3.5 w-3.5" />
                All Apps
              </button>
            </div>
          </div>
        </div>

        {/* Storage Remaining Card */}
        {storage && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#202c33]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <HardDrive className="h-4 w-4 text-[#00a884]" />
                School Storage Remaining: {storage.remainingPercent}%
              </div>
              <span className="text-xs text-slate-500 dark:text-[#8696a0]">
                {formatBytes(storage.usedBytes)} used of {formatBytes(storage.quotaBytes)}
              </span>
            </div>
            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-[#111b21]">
              <div
                className={`h-full rounded-full transition-all ${barColor}`}
                style={{ width: `${Math.max(2, Math.min(100, storage.remainingPercent))}%` }}
              />
            </div>
          </div>
        )}

        {/* Pair My Devices (Own Device QR) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#202c33]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                My Linked Devices ({bootstrap.myDevices.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8696a0]">
                Link your own phone, laptop, or office PC permanently to sync My Devices.
              </p>
            </div>
            <button
              type="button"
              disabled={pairLoading}
              onClick={handleGenerateOwnQr}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#00a884] px-4 py-2 text-xs font-semibold text-white hover:bg-[#008f6f] disabled:opacity-50"
            >
              <QrCode className="h-4 w-4" />
              {pairLoading ? "Generating..." : pairInvite ? "New Device QR" : "Pair Another Device (QR)"}
            </button>
          </div>

          {pairError && (
            <div className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {pairError}
            </div>
          )}

          {pairInvite && (
            <div className="mt-4 flex flex-col items-center gap-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 dark:border-emerald-900/40 dark:bg-[#111b21] sm:flex-row">
              <QrCodeBox value={pairUrl} size={156} />
              <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Your Personal Pairing Code
                </div>
                <div className="font-mono text-2xl font-bold tracking-widest text-slate-900 dark:text-white">
                  {pairInvite.code}
                </div>
                <div className="break-all text-xs text-slate-500 dark:text-slate-400">{pairUrl}</div>
                <button
                  type="button"
                  onClick={copyPairUrl}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#202c33] dark:text-slate-200"
                >
                  {copiedPair ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedPair ? "Copied!" : "Copy Pairing Link"}
                </button>
              </div>
            </div>
          )}

          <div className="mt-4 space-y-2">
            {bootstrap.myDevices.map((d) => {
              const isCurrent = d.id === device.id;
              const p = d.platform.toLowerCase();
              return (
                <div
                  key={d.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-[#111b21]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
                      {p.includes("android") || p.includes("ios") ? (
                        <Smartphone className="h-4 w-4" />
                      ) : p.includes("mac") ? (
                        <Laptop className="h-4 w-4" />
                      ) : (
                        <Monitor className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-800 dark:text-white">
                          {d.label}
                        </span>
                        {isCurrent && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                            This device
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-[#8696a0]">
                        {d.platform} · Last active {new Date(d.lastSeenAt).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  {!isCurrent && (
                    <button
                      type="button"
                      onClick={() => handleRemoveDevice(d.id)}
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                      title="Remove this device"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 4-Digit PIN Lock & Preferences */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#202c33]">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <KeyRound className="h-4 w-4 text-[#00a884]" />
              4-Digit PIN Lock
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-[#8696a0]">
              {user.hasPin
                ? "PIN protection is ON. Require your 4-digit PIN when opening the app."
                : "Add a 4-digit PIN to keep your chats private on shared office PCs."}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onOpenPinModal}
                className="rounded-xl bg-[#00a884] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#008f6f]"
              >
                {user.hasPin ? "Manage / Change PIN" : "Set 4-Digit PIN"}
              </button>
              {user.hasPin && (
                <button
                  type="button"
                  onClick={onLockNow}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Lock Now
                </button>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#202c33]">
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              App Preferences
            </div>
            <div className="mt-3 space-y-2.5">
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span className="flex items-center gap-2">
                  {darkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
                  {darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
                </span>
                <span className="text-[11px] text-slate-400">{darkMode ? "Dark" : "Light"}</span>
              </button>

              <button
                type="button"
                onClick={onToggleAlerts}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span className="flex items-center gap-2">
                  {alertsEnabled ? (
                    <Bell className="h-4 w-4 text-[#00a884]" />
                  ) : (
                    <BellOff className="h-4 w-4" />
                  )}
                  Desktop / Mobile Alerts
                </span>
                <span className="text-[11px] text-slate-400">{alertsEnabled ? "On" : "Off"}</span>
              </button>

              {onToggleQuietHours && (
                <button
                  type="button"
                  onClick={onToggleQuietHours}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  title="Mute non-urgent room alerts between 9:00 PM and 7:00 AM"
                >
                  <span className="flex items-center gap-2">
                    <Moon className={`h-4 w-4 ${quietHoursEnabled ? "text-amber-500" : ""}`} />
                    School Quiet Hours (9 PM – 7 AM)
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {quietHoursEnabled ? "Active" : "Off"}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={onToggleSound}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span className="flex items-center gap-2">
                  {soundEnabled ? (
                    <Volume2 className="h-4 w-4 text-[#00a884]" />
                  ) : (
                    <VolumeX className="h-4 w-4" />
                  )}
                  Incoming Message Chime
                </span>
                <span className="text-[11px] text-slate-400">{soundEnabled ? "On" : "Muted"}</span>
              </button>

              <div className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-700">
                <div className="mb-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Chat Wallpaper
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CHAT_WALLPAPERS.map((wp) => (
                    <button
                      key={wp.id}
                      type="button"
                      onClick={() => onChangeWallpaper(wp.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                        wallpaper === wp.id
                          ? "border-[#00a884] bg-[#00a884]/10 text-[#008069] dark:text-[#00a884]"
                          : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                      }`}
                    >
                      <span className={`h-3 w-3 rounded-full border border-black/15 ${wp.swatch}`} />
                      {wp.label}
                    </button>
                  ))}
                </div>
              </div>

              {canInstallPwa && (
                <button
                  type="button"
                  onClick={onInstallPwa}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Smartphone className="h-4 w-4" />
                  1-Click Install App Now
                </button>
              )}

              <button
                type="button"
                onClick={onOpenAppsModal}
                className="flex w-full items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-300"
              >
                <span className="flex items-center gap-2">
                  <Monitor className="h-4 w-4" />
                  Get Windows & Mobile Apps
                </span>
                <span className="text-[10px]">Setup & Share Sheet</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
