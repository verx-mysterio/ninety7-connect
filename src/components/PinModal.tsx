"use client";

import { Delete, KeyRound, Lock, ShieldCheck, Unlock, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

export async function clientHashPin(userId: string, pin: string): Promise<string> {
  const bytes = new TextEncoder().encode(`n97_pin:${userId}:${pin}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function getLocalPinKey(userId: string): string {
  return `n97_local_pin_${userId}`;
}

export function getPinIdleMinutesKey(userId: string): string {
  return `n97_pin_idle_mins_${userId}`;
}

interface PinLockScreenProps {
  userId: string;
  userName: string;
  schoolName: string;
  onUnlocked: () => void;
}

export function PinLockScreen({
  userId,
  userName,
  schoolName,
  onUnlocked,
}: PinLockScreenProps) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [shake, setShake] = useState(false);

  const verifyPin = useCallback(
    async (digits: string) => {
      setChecking(true);
      setError(null);
      try {
        const res = await fetch("/api/pin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "verify", pin: digits }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          fallbackLocal?: boolean;
          error?: string;
        };

        if (res.ok && data.ok) {
          onUnlocked();
          return;
        }

        if (data.fallbackLocal) {
          const saved = localStorage.getItem(getLocalPinKey(userId));
          const entered = await clientHashPin(userId, digits);
          if (saved && saved === entered) {
            onUnlocked();
            return;
          }
        }

        setError(data.error || "Incorrect 4-digit PIN");
        setPin("");
        setShake(true);
        setTimeout(() => setShake(false), 400);
      } finally {
        setChecking(false);
      }
    },
    [onUnlocked, userId]
  );

  const pressDigit = useCallback(
    (d: string) => {
      if (checking || pin.length >= 4) return;
      const next = pin + d;
      setPin(next);
      setError(null);
      if (next.length === 4) {
        verifyPin(next);
      }
    },
    [checking, pin, verifyPin]
  );

  const backspace = useCallback(() => {
    if (checking) return;
    setPin((p) => p.slice(0, -1));
    setError(null);
  }, [checking]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        pressDigit(e.key);
      } else if (e.key === "Backspace") {
        backspace();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [backspace, pressDigit]);

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "back"];

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#111b21] p-4 text-white">
      <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#202c33] p-7 text-center shadow-2xl">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#00a884]/20 text-[#00a884]">
          <Lock className="h-7 w-7" />
        </div>
        <div className="text-xs font-medium text-[#8696a0]">{schoolName}</div>
        <h1 className="mt-1 text-lg font-bold text-white">Locked for {userName}</h1>
        <p className="mt-1 text-xs text-[#8696a0]">Enter your 4-digit PIN to open chats</p>

        <div className={`my-6 flex justify-center gap-4 ${shake ? "animate-shake" : ""}`}>
          {[0, 1, 2, 3].map((idx) => {
            const filled = idx < pin.length;
            return (
              <div
                key={idx}
                className={`h-4 w-4 rounded-full border-2 transition ${
                  filled
                    ? "scale-110 border-[#00a884] bg-[#00a884]"
                    : "border-[#8696a0]/60 bg-transparent"
                }`}
              />
            );
          })}
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-300">
            {error}
          </div>
        )}

        <div className="mx-auto grid max-w-[250px] grid-cols-3 gap-3">
          {keys.map((k, i) => {
            if (k === "") return <div key={`empty-${i}`} />;
            if (k === "back") {
              return (
                <button
                  key="back"
                  type="button"
                  onClick={backspace}
                  disabled={checking}
                  aria-label="Backspace"
                  className="flex h-14 items-center justify-center rounded-2xl bg-white/5 text-slate-300 transition hover:bg-white/10 active:scale-95"
                >
                  <Delete className="h-5 w-5" />
                </button>
              );
            }
            return (
              <button
                key={k}
                type="button"
                onClick={() => pressDigit(k)}
                disabled={checking}
                className="flex h-14 items-center justify-center rounded-2xl bg-white/10 text-xl font-semibold text-white transition hover:bg-white/20 active:scale-95"
              >
                {k}
              </button>
            );
          })}
        </div>

        {checking && <div className="mt-4 text-xs text-[#00a884]">Verifying PIN...</div>}
      </div>
    </div>
  );
}

interface PinSettingsModalProps {
  open: boolean;
  userId: string;
  hasPin: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onLockNow: () => void;
  onNotify: (msg: string) => void;
}

export function PinSettingsModal({
  open,
  userId,
  hasPin,
  onClose,
  onUpdated,
  onLockNow,
  onNotify,
}: PinSettingsModalProps) {
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [idleMins, setIdleMins] = useState("0");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      setError(null);
      setIdleMins(localStorage.getItem(getPinIdleMinutesKey(userId)) || "0");
    }
  }, [open, userId]);

  if (!open) return null;

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{4}$/.test(newPin)) {
      setError("New PIN must be exactly 4 digits (0-9).");
      return;
    }
    if (newPin !== confirmPin) {
      setError("New PIN and confirmation do not match.");
      return;
    }

    if (hasPin) {
      const localSaved = localStorage.getItem(getLocalPinKey(userId));
      if (localSaved) {
        const curHash = await clientHashPin(userId, currentPin);
        if (curHash !== localSaved) {
          setError("Current PIN is incorrect.");
          return;
        }
      }
    }

    setSaving(true);
    try {
      const res = await fetch("/api/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set",
          pin: newPin,
          currentPin: hasPin ? currentPin : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        storage?: "server" | "device_local";
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Could not save PIN");
      }

      if (data.storage === "device_local") {
        localStorage.setItem(getLocalPinKey(userId), await clientHashPin(userId, newPin));
      } else {
        localStorage.removeItem(getLocalPinKey(userId));
      }

      await onUpdated();
      onNotify(hasPin ? "4-digit PIN updated" : "4-digit PIN lock enabled");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save PIN");
    } finally {
      setSaving(false);
    }
  };

  const handleRemovePin = async () => {
    setError(null);
    if (!/^\d{4}$/.test(currentPin)) {
      setError("Enter your current 4-digit PIN to disable PIN lock.");
      return;
    }
    const localSaved = localStorage.getItem(getLocalPinKey(userId));
    if (localSaved) {
      const curHash = await clientHashPin(userId, currentPin);
      if (curHash !== localSaved) {
        setError("Current PIN is incorrect.");
        return;
      }
    }

    setSaving(true);
    try {
      const res = await fetch("/api/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove", currentPin }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Could not remove PIN");
      }
      localStorage.removeItem(getLocalPinKey(userId));
      await onUpdated();
      onNotify("4-digit PIN lock disabled");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove PIN");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#202c33]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-700/70">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-[#00a884]/20 dark:text-[#00a884]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                4-Digit PIN Lock
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {hasPin ? "PIN lock is active on your account" : "Protect your chats on shared PCs & phones"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {hasPin && (
          <div className="mt-4 space-y-2.5">
            <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/30">
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                <ShieldCheck className="h-4 w-4" />
                PIN Protection Enabled
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLockNow();
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-[#00a884] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#008f6f]"
              >
                <Lock className="h-3.5 w-3.5" />
                Lock Now
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 dark:border-slate-700 dark:bg-[#111b21]">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Auto-Lock when idle
              </span>
              <select
                value={idleMins}
                onChange={(e) => {
                  const v = e.target.value;
                  setIdleMins(v);
                  localStorage.setItem(getPinIdleMinutesKey(userId), v);
                  window.dispatchEvent(new Event("n97-pin-idle-updated"));
                  onNotify(v === "0" ? "Auto-lock disabled" : `Auto-lock set to ${v} min`);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 dark:border-slate-600 dark:bg-[#202c33] dark:text-slate-100"
              >
                <option value="0">Off</option>
                <option value="1">1 minute</option>
                <option value="5">5 minutes</option>
                <option value="10">10 minutes</option>
                <option value="30">30 minutes</option>
              </select>
            </div>
          </div>
        )}

        <form onSubmit={handleSetPin} className="mt-4 space-y-3">
          {hasPin && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Current 4-Digit PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="••••"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-center font-mono text-lg tracking-[0.5em] outline-none focus:border-[#00a884] dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {hasPin ? "New PIN" : "Enter 4-Digit PIN"}
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="••••"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-center font-mono text-lg tracking-[0.5em] outline-none focus:border-[#00a884] dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Confirm PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="••••"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-center font-mono text-lg tracking-[0.5em] outline-none focus:border-[#00a884] dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {hasPin ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleRemovePin}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300"
              >
                <Unlock className="h-3.5 w-3.5" />
                Disable PIN
              </button>
            ) : (
              <span />
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#00a884] px-4 py-2 text-xs font-semibold text-white hover:bg-[#008f6f] disabled:opacity-50"
            >
              <Lock className="h-3.5 w-3.5" />
              {saving ? "Saving..." : hasPin ? "Update PIN" : "Enable 4-Digit PIN"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
