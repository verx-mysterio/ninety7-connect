"use client";

import { Check, Copy, Laptop, Monitor, QrCode, Smartphone, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { Device, Invite } from "@/lib/types";
import { QrCodeBox } from "./QrCodeBox";

interface LinkDeviceModalProps {
  open: boolean;
  onClose: () => void;
  devices: Device[];
  currentDeviceId: string;
  onDevicesChanged: () => void;
}

export function LinkDeviceModal({
  open,
  onClose,
  devices,
  currentDeviceId,
  onDevicesChanged,
}: LinkDeviceModalProps) {
  const [invite, setInvite] = useState<Invite | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");

  if (!open) return null;

  const generateLink = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/devices/link", { method: "POST" });
      if (res.ok) {
        const data = (await res.json()) as { invite: Invite };
        setInvite(data.invite);
      } else {
        const err = await res.json().catch(() => ({}));
        setErrorMsg(err.error || `Failed to generate QR (${res.status})`);
      }
    } catch {
      setErrorMsg("Network error while creating device pairing code.");
    } finally {
      setLoading(false);
    }
  };

  const joinUrl =
    invite && typeof window !== "undefined"
      ? `${window.location.origin}/join/${invite.code}`
      : "";

  const copyText = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleRevoke = async (deviceId: string) => {
    const res = await fetch(`/api/devices/${deviceId}`, { method: "DELETE" });
    if (res.ok) {
      onDevicesChanged();
    }
  };

  const handleRename = async (deviceId: string) => {
    if (!editLabel.trim()) return;
    const res = await fetch(`/api/devices/${deviceId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: editLabel.trim() }),
    });
    if (res.ok) {
      setEditingId(null);
      onDevicesChanged();
    }
  };

  const getDeviceIcon = (platform: string) => {
    const p = platform.toLowerCase();
    if (p.includes("android") || p.includes("ios")) return <Smartphone className="h-4 w-4" />;
    if (p.includes("mac") || p.includes("linux")) return <Laptop className="h-4 w-4" />;
    return <Monitor className="h-4 w-4" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Your Linked Devices
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pair your phone, laptop, or office PC once — stays connected permanently.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-2">
          {devices.map((d) => {
            const isCurrent = d.id === currentDeviceId;
            return (
              <div
                key={d.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
                    {getDeviceIcon(d.platform)}
                  </div>
                  <div className="min-w-0">
                    {editingId === d.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="w-36 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleRename(d.id)}
                          className="rounded-md bg-indigo-600 px-2 py-1 text-xs font-medium text-white"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                          {d.label}
                        </span>
                        {isCurrent && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                            This device
                          </span>
                        )}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {d.platform} · Last active {new Date(d.lastSeenAt).toLocaleString()}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {editingId !== d.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(d.id);
                        setEditLabel(d.label);
                      }}
                      className="rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-700"
                    >
                      Rename
                    </button>
                  )}
                  {!isCurrent && (
                    <button
                      type="button"
                      onClick={() => handleRevoke(d.id)}
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                      title="Remove this device"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 rounded-xl border border-indigo-100 bg-indigo-50/60 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/30">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-indigo-950 dark:text-indigo-200">
                Pair Another Device or PC Tray
              </h3>
              <p className="text-xs text-indigo-700 dark:text-indigo-400">
                Single-use code valid for 1 hour. Scan with phone or enter in Windows Tray app.
              </p>
            </div>
            <button
              type="button"
              onClick={generateLink}
              disabled={loading}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <QrCode className="h-4 w-4" />
              {loading ? "Creating..." : invite ? "New QR" : "Generate QR"}
            </button>
          </div>

          {errorMsg && (
            <div className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {invite && (
            <div className="mt-4 flex flex-col items-center gap-3 rounded-xl bg-white p-4 shadow-xs dark:bg-slate-900 sm:flex-row">
              <QrCodeBox value={joinUrl} size={152} />
              <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Pairing Code
                </div>
                <div className="font-mono text-xl font-bold tracking-widest text-slate-900 dark:text-white">
                  {invite.code}
                </div>
                <div className="truncate text-xs text-slate-500 dark:text-slate-400">{joinUrl}</div>
                <button
                  type="button"
                  onClick={() => copyText(joinUrl)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied link!" : "Copy Pairing Link"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
