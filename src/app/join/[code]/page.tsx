"use client";

import { AlertTriangle, CheckCircle2, Laptop, QrCode, Smartphone } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Invite } from "@/lib/types";

interface InvitePreviewResponse {
  valid: boolean;
  reason?: string;
  invite?: Invite;
  targetUserName?: string;
  schoolName?: string;
  roomNames?: string[];
}

function defaultDeviceName(): string {
  if (typeof navigator === "undefined") return "Staff Device";
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("android")) return "Android Phone";
  if (ua.includes("iphone")) return "iPhone";
  if (ua.includes("ipad")) return "iPad";
  if (ua.includes("windows")) return "Office PC";
  if (ua.includes("macintosh")) return "Mac Laptop";
  return "Web Device";
}

export default function JoinInvitePage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = params.code;

  const [preview, setPreview] = useState<InvitePreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [title, setTitle] = useState("Office Staff");
  const [deviceLabel, setDeviceLabel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDeviceLabel(defaultDeviceName());
    fetch(`/api/invites/${encodeURIComponent(code)}`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as InvitePreviewResponse;
        setPreview(data);
      })
      .catch(() => {
        setPreview({ valid: false, reason: "Unable to verify invite link." });
      })
      .finally(() => setLoading(false));
  }, [code]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/invites/${encodeURIComponent(code)}/redeem`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          title,
          deviceLabel: deviceLabel || defaultDeviceName(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Could not join");
      }
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Verifying invite...
      </div>
    );
  }

  if (!preview?.valid || !preview.invite) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-3xl border border-amber-200 bg-white p-8 text-center shadow-xl">
          <AlertTriangle className="mx-auto mb-3 h-12 w-12 text-amber-500" />
          <h1 className="text-lg font-bold text-slate-900">Invite Not Valid</h1>
          <p className="mt-2 text-sm text-slate-600">
            {preview?.reason || "This invite link is expired, already used, or revoked."}
          </p>
        </div>
      </div>
    );
  }

  const isDeviceLink = preview.invite.kind === "link_device";

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-50 via-white to-sky-50 p-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-xl">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white">
            {isDeviceLink ? <Smartphone className="h-6 w-6" /> : <QrCode className="h-6 w-6" />}
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              {preview.schoolName || "Ninety7 Connect"}
            </h1>
            <p className="text-xs text-slate-500">{preview.invite.label}</p>
          </div>
        </div>

        {isDeviceLink ? (
          <div className="mb-5 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4 text-xs text-indigo-900">
            Linking this device permanently to <strong>{preview.targetUserName}</strong>&apos;s
            profile. Your My Devices clipboard, office rooms, and direct messages will sync
            automatically.
          </div>
        ) : (
          <div className="mb-5 rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4 text-xs text-emerald-900">
            <div className="flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Permanent one-time connection
            </div>
            <p className="mt-1 text-emerald-800">
              Join once and stay connected across Wi-Fi, hotspots, and cellular data until an admin
              removes access.
            </p>
            {preview.roomNames && preview.roomNames.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {preview.roomNames.map((rn) => (
                  <span
                    key={rn}
                    className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                  >
                    #{rn}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleJoin} className="space-y-4">
          {!isDeviceLink && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Your Full Name
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Ramesh Sharma"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Office / Designation
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Accounts Office"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Name This Device
            </label>
            <div className="relative">
              <Laptop className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                required
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
                placeholder="e.g., Accounts PC or My Phone"
                className="w-full rounded-xl border border-slate-300 py-2.5 pr-3.5 pl-9 text-sm outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            {submitting ? "Connecting..." : "Connect This Device Permanently"}
          </button>
        </form>
      </div>
    </div>
  );
}
