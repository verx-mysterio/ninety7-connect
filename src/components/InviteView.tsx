"use client";

import {
  Ban,
  Check,
  Copy,
  Plus,
  QrCode,
  Shield,
  UserPlus,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { CustomRole, Invite, Role, Room } from "@/lib/types";
import { QrCodeBox } from "./QrCodeBox";

interface InviteViewProps {
  onOpenAdminConsole?: () => void;
  onNotify: (msg: string) => void;
}

export function InviteView({ onOpenAdminConsole, onNotify }: InviteViewProps) {
  const [rooms, setRooms] = useState<Array<Room & { memberIds: string[] }>>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [roles, setRoles] = useState<CustomRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [invLabel, setInvLabel] = useState("New Staff Onboarding");
  const [invRoleId, setInvRoleId] = useState<string>("role_staff");
  const [invMaxUses, setInvMaxUses] = useState<string>("1");
  const [invExpiresHours, setInvExpiresHours] = useState<string>("24");
  const [invRoomIds, setInvRoomIds] = useState<string[]>([]);
  const [qrInviteCode, setQrInviteCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as {
          rooms: Array<Room & { memberIds: string[] }>;
          invites: Invite[];
          roles: CustomRole[];
        };
        setRooms(data.rooms || []);
        setInvites(data.invites || []);
        setRoles(data.roles || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const selectedRole = roles.find((r) => r.id === invRoleId);
      const roleBase: Role = selectedRole?.baseRole || "staff";
      const customRoleId =
        selectedRole && !selectedRole.isSystem ? selectedRole.id : selectedRole?.id || null;

      const res = await fetch("/api/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: invLabel,
          role: roleBase,
          customRoleId,
          roomIds: invRoomIds,
          maxUses: invMaxUses === "unlimited" ? null : Number(invMaxUses),
          expiresInHours: invExpiresHours === "never" ? null : Number(invExpiresHours),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Failed to create invite (${res.status})`);
      }
      const data = (await res.json()) as { invite: Invite };
      setQrInviteCode(data.invite.code);
      onNotify("Invite QR & link created");
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create invite");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (inviteId: string) => {
    const res = await fetch(`/api/admin/invites/${inviteId}`, { method: "DELETE" });
    if (res.ok) {
      onNotify("Invite revoked");
      await loadData();
    }
  };

  const copyLink = async (code: string) => {
    const url = `${window.location.origin}/join/${code}`;
    await navigator.clipboard.writeText(url);
    setCopiedCode(code);
    onNotify("Invite link copied");
    setTimeout(() => setCopiedCode(null), 1800);
  };

  const joinInvites = invites.filter((i) => i.kind === "join_user");

  return (
    <div className="flex-1 overflow-y-auto bg-[#f0f2f5] p-4 pb-24 dark:bg-[#0b141a] sm:p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Invite Staff (Admin)
            </h1>
            <p className="text-xs text-slate-500 dark:text-[#8696a0]">
              Generate a permanent QR code or invite link for new staff PCs, laptops, and phones.
            </p>
          </div>
          {onOpenAdminConsole && (
            <button
              type="button"
              onClick={onOpenAdminConsole}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 dark:border-slate-700 dark:bg-[#202c33] dark:text-slate-200"
            >
              <Shield className="h-4 w-4 text-indigo-500" />
              Manage Staff, Rooms & Roles
            </button>
          )}
        </div>

        <form
          onSubmit={handleCreateInvite}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#202c33]"
        >
          <div className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <UserPlus className="h-4 w-4 text-[#00a884]" />
            Create New Staff Invite QR / Link
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Invite Label
              </label>
              <input
                value={invLabel}
                onChange={(e) => setInvLabel(e.target.value)}
                placeholder="e.g., Accounts PC"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Role
              </label>
              <select
                value={invRoleId}
                onChange={(e) => setInvRoleId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
              >
                {roles.length === 0 ? (
                  <>
                    <option value="role_staff">Staff Member</option>
                    <option value="role_admin">School Admin</option>
                  </>
                ) : (
                  roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Usage Limit
              </label>
              <select
                value={invMaxUses}
                onChange={(e) => setInvMaxUses(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
              >
                <option value="1">Single-use (1 person)</option>
                <option value="5">Up to 5 people</option>
                <option value="25">Up to 25 people</option>
                <option value="unlimited">Unlimited uses</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Expires After
              </label>
              <select
                value={invExpiresHours}
                onChange={(e) => setInvExpiresHours(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
              >
                <option value="1">1 hour</option>
                <option value="24">24 hours</option>
                <option value="168">7 days</option>
                <option value="never">Never expires</option>
              </select>
            </div>
          </div>

          {rooms.length > 0 && (
            <div className="mt-3">
              <div className="mb-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Assign Office Rooms:
              </div>
              <div className="flex flex-wrap gap-2">
                {rooms.map((r) => {
                  const checked = invRoomIds.includes(r.id) || r.isDefault;
                  return (
                    <label
                      key={r.id}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                        checked
                          ? "border-[#00a884] bg-[#00a884]/10 text-[#008069] dark:text-[#00a884]"
                          : "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-[#111b21] dark:text-slate-300"
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={r.isDefault}
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setInvRoomIds((prev) => [...prev, r.id]);
                          } else {
                            setInvRoomIds((prev) => prev.filter((id) => id !== r.id));
                          }
                        }}
                        className="accent-[#00a884]"
                      />
                      #{r.name}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#00a884] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#008f6f] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {submitting ? "Creating..." : "Create Invite & QR"}
            </button>
          </div>
        </form>

        <div className="space-y-3">
          {loading ? (
            <div className="text-xs text-slate-500 dark:text-slate-400">Loading invites...</div>
          ) : joinInvites.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-[#202c33] dark:text-slate-400">
              No staff invites created yet. Use the form above to generate your first QR code.
            </div>
          ) : (
            joinInvites.map((inv) => {
              const isExpired = inv.expiresAt ? new Date(inv.expiresAt).getTime() < Date.now() : false;
              const isUsedUp = inv.maxUses !== null && inv.useCount >= inv.maxUses;
              const isRevoked = Boolean(inv.revokedAt);
              const isValid = !isExpired && !isUsedUp && !isRevoked;
              const url =
                typeof window !== "undefined" ? `${window.location.origin}/join/${inv.code}` : "";
              const showQr = qrInviteCode === inv.code;

              return (
                <div
                  key={inv.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-[#202c33]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {inv.label}
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-[#111b21] dark:text-slate-300">
                          {inv.code}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            isValid
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                              : "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                          }`}
                        >
                          {isRevoked ? "Revoked" : isExpired ? "Expired" : isUsedUp ? "Used up" : "Active"}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Role: {roles.find((r) => r.id === inv.customRoleId)?.name || inv.role} · Uses:{" "}
                        {inv.useCount}
                        {inv.maxUses ? `/${inv.maxUses}` : " (unlimited)"}
                      </div>
                    </div>

                    {isValid && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setQrInviteCode(showQr ? null : inv.code)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          {showQr ? "Hide QR" : "Show QR"}
                        </button>
                        <button
                          type="button"
                          onClick={() => copyLink(inv.code)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          {copiedCode === inv.code ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedCode === inv.code ? "Copied" : "Copy Link"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevoke(inv.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-300"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Revoke
                        </button>
                      </div>
                    )}
                  </div>

                  {showQr && isValid && (
                    <div className="mt-4 flex flex-col items-center gap-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 dark:border-emerald-900/40 dark:bg-[#111b21] sm:flex-row">
                      <QrCodeBox value={url} size={168} />
                      <div className="min-w-0 flex-1 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                        <div className="font-bold text-slate-900 dark:text-white">
                          Scan once to join {inv.label} permanently
                        </div>
                        <p>
                          Staff scan this QR on their phone camera or open the link on a PC/laptop
                          once. They stay signed in across Wi-Fi, hotspots, and cellular data.
                        </p>
                        <div className="break-all rounded-lg bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700 dark:bg-[#202c33] dark:text-slate-200">
                          {url}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
