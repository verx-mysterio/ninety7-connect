"use client";

import { AlertTriangle, ArrowRight, KeyRound, Lock, RefreshCw, School, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PinLockScreen, getLocalPinKey, getPinIdleMinutesKey } from "@/components/PinModal";
import { WorkspaceApp } from "@/components/WorkspaceApp";
import type { BootstrapPayload } from "@/lib/types";

function guessDeviceLabel(): string {
  if (typeof navigator === "undefined") return "My Device";
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("android")) return "Android Phone";
  if (ua.includes("iphone")) return "iPhone";
  if (ua.includes("ipad")) return "iPad";
  if (ua.includes("windows")) return "Office Windows PC";
  if (ua.includes("macintosh")) return "MacBook / Mac";
  return "Web Device";
}

export default function HomePage() {
  const router = useRouter();
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [revokedNow, setRevokedNow] = useState(false);
  const [pinUnlocked, setPinUnlocked] = useState(false);

  // Setup state
  const [schoolName, setSchoolName] = useState("Ninety7 School");
  const [adminName, setAdminName] = useState("");
  const [adminTitle, setAdminTitle] = useState("Principal / Admin");
  const [deviceLabel, setDeviceLabel] = useState("");
  const [setupError, setSetupError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Join by code state
  const [inviteInput, setInviteInput] = useState("");

  useEffect(() => {
    setDeviceLabel(guessDeviceLabel());
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || `Server error (${res.status})`);
      }
      if (data) {
        const payload = data as BootstrapPayload;
        setBootstrap(payload);
        if (payload.revoked) setRevokedNow(true);
        if (payload.user) {
          const hasAnyPin =
            Boolean(payload.user.hasPin) ||
            Boolean(localStorage.getItem(getLocalPinKey(payload.user.id)));
          payload.user.hasPin = hasAnyPin;
          const unlockKey = `n97_pin_unlocked_${payload.user.id}`;
          if (!hasAnyPin || sessionStorage.getItem(unlockKey) === "1") {
            setPinUnlocked(true);
          } else {
            setPinUnlocked(false);
          }
        }
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to connect to server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  // Auto-lock after configured idle minutes
  useEffect(() => {
    const userId = bootstrap?.user?.id;
    const hasPin = bootstrap?.user?.hasPin;
    if (!bootstrap?.authenticated || !userId || !hasPin || !pinUnlocked) return;

    let timer: ReturnType<typeof setTimeout> | null = null;

    const resetTimer = () => {
      if (timer) clearTimeout(timer);
      const mins = Number(localStorage.getItem(getPinIdleMinutesKey(userId)) || "0");
      if (!mins || mins <= 0) return;
      timer = setTimeout(() => {
        sessionStorage.removeItem(`n97_pin_unlocked_${userId}`);
        setPinUnlocked(false);
      }, mins * 60_000);
    };

    resetTimer();
    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "touchstart",
      "scroll",
    ];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    window.addEventListener("n97-pin-idle-updated", resetTimer);

    return () => {
      if (timer) clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
      window.removeEventListener("n97-pin-idle-updated", resetTimer);
    };
  }, [bootstrap?.authenticated, bootstrap?.user?.hasPin, bootstrap?.user?.id, pinUnlocked]);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSetupError(null);
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schoolName,
          adminName,
          adminTitle,
          deviceLabel: deviceLabel || guessDeviceLabel(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Setup failed");
      }
      await loadBootstrap();
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : "Setup failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = inviteInput.trim();
    if (!raw) return;
    const match = raw.match(/\/join\/([^/?#]+)/i);
    const code = match ? match[1] : raw;
    router.push(`/join/${encodeURIComponent(code)}`);
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Connecting to Ninety7 Connect...
      </div>
    );
  }

  if (bootstrap && !bootstrap.configured) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-50 via-white to-sky-50 p-4">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-xl">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md">
              <School className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">Ninety7 Connect</h1>
              <p className="text-xs text-slate-500">Initial School Workspace Setup</p>
            </div>
          </div>

          <form onSubmit={handleSetup} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                School / Organization Name
              </label>
              <input
                required
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                placeholder="e.g., St. Xavier High School"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Your Name (First Admin)
              </label>
              <input
                required
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                placeholder="e.g., Principal / IT Coordinator"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Role / Title
                </label>
                <input
                  value={adminTitle}
                  onChange={(e) => setAdminTitle(e.target.value)}
                  placeholder="School Admin"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  This Device Name
                </label>
                <input
                  value={deviceLabel}
                  onChange={(e) => setDeviceLabel(e.target.value)}
                  placeholder="Admin Office PC"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {setupError && (
              <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {setupError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              {submitting ? "Creating Workspace..." : "Create School Workspace"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (revokedNow) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-3xl border border-rose-200 bg-white p-8 text-center shadow-xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">Access Revoked</h1>
          <p className="mt-2 text-sm text-slate-600">
            This device or staff account was removed by an administrator. You can no longer view
            or send items from this device.
          </p>
          <form onSubmit={handleJoinSubmit} className="mt-6 space-y-3 text-left">
            <label className="block text-xs font-semibold text-slate-700">
              Have a new invite code or link?
            </label>
            <div className="flex gap-2">
              <input
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
                placeholder="Paste invite link or code..."
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Join
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (bootstrap && !bootstrap.authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 via-white to-indigo-50 p-4">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-xl">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white">
              <KeyRound className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                {bootstrap.workspace?.schoolName || "Ninety7 Connect"}
              </h1>
              <p className="text-xs text-slate-500">Connect this device permanently</p>
            </div>
          </div>

          <p className="mb-5 text-sm text-slate-600">
            Scan the QR code shared by your school admin, or paste your invite link / pairing code
            below once. Your device stays connected automatically across Wi-Fi, hotspots, and
            cellular data.
          </p>

          <form onSubmit={handleJoinSubmit} className="space-y-3">
            <input
              required
              value={inviteInput}
              onChange={(e) => setInviteInput(e.target.value)}
              placeholder="Paste invite link or 8-character code..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Continue to Join
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (loadError || !bootstrap) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-3xl border border-amber-200 bg-white p-8 shadow-xl">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Setup Check Needed</h1>
              <p className="text-xs text-slate-500">Ninety7 Connect could not reach the database</p>
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 font-mono text-xs text-rose-700 break-words">
            {loadError || "Empty response from /api/bootstrap."}
          </div>
          <p className="mt-3 text-xs text-slate-600">
            Make sure you ran <code>supabase/schema.sql</code> in Supabase SQL Editor and added{" "}
            <code>NEXT_PUBLIC_SUPABASE_URL</code> + <code>SUPABASE_SERVICE_ROLE_KEY</code> in
            Vercel Environment Variables, then redeploy.
          </p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              loadBootstrap();
            }}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <RefreshCw className="h-4 w-4" />
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!bootstrap?.authenticated) return null;

  if (bootstrap.user?.hasPin && !pinUnlocked) {
    return (
      <PinLockScreen
        userId={bootstrap.user.id}
        userName={bootstrap.user.name}
        schoolName={bootstrap.workspace?.schoolName || "Ninety7 Connect"}
        onUnlocked={() => {
          sessionStorage.setItem(`n97_pin_unlocked_${bootstrap.user!.id}`, "1");
          setPinUnlocked(true);
        }}
      />
    );
  }

  return (
    <WorkspaceApp
      bootstrap={bootstrap}
      onRefreshBootstrap={loadBootstrap}
      onRevoked={() => setRevokedNow(true)}
      onLockNow={() => {
        if (bootstrap.user) {
          sessionStorage.removeItem(`n97_pin_unlocked_${bootstrap.user.id}`);
        }
        setPinUnlocked(false);
      }}
    />
  );
}
