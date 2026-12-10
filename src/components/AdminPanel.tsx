"use client";

import {
  Ban,
  Check,
  Copy,
  Hash,
  Plus,
  QrCode,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { Invite, Role, Room, StaffWithDevices } from "@/lib/types";
import { QrCodeBox } from "./QrCodeBox";

interface AdminPanelProps {
  open: boolean;
  onClose: () => void;
  currentUserId: string;
  onWorkspaceChanged: () => void;
}

type AdminTab = "invites" | "staff" | "rooms";

export function AdminPanel({
  open,
  onClose,
  currentUserId,
  onWorkspaceChanged,
}: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>("invites");
  const [staff, setStaff] = useState<StaffWithDevices[]>([]);
  const [rooms, setRooms] = useState<Array<Room & { memberIds: string[] }>>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(false);

  // Create invite state
  const [invLabel, setInvLabel] = useState("New Staff Onboarding");
  const [invRole, setInvRole] = useState<Role>("staff");
  const [invMaxUses, setInvMaxUses] = useState<string>("1");
  const [invExpiresHours, setInvExpiresHours] = useState<string>("24");
  const [invRoomIds, setInvRoomIds] = useState<string[]>([]);
  const [qrInviteCode, setQrInviteCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Create room state
  const [roomName, setRoomName] = useState("");
  const [roomDesc, setRoomDesc] = useState("");
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [editingRoomMembers, setEditingRoomMembers] = useState<string[]>([]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/overview");
      if (res.ok) {
        const data = (await res.json()) as {
          staff: StaffWithDevices[];
          rooms: Array<Room & { memberIds: string[] }>;
          invites: Invite[];
        };
        setStaff(data.staff);
        setRooms(data.rooms);
        setInvites(data.invites);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadOverview();
    }
  }, [open, loadOverview]);

  if (!open) return null;

  const activeStaff = staff.filter((s) => s.status === "active");

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        label: invLabel,
        role: invRole,
        roomIds: invRoomIds,
        maxUses: invMaxUses === "unlimited" ? null : Number(invMaxUses),
        expiresInHours: invExpiresHours === "never" ? null : Number(invExpiresHours),
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { invite: Invite };
      setQrInviteCode(data.invite.code);
      await loadOverview();
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    const res = await fetch(`/api/admin/invites/${inviteId}`, { method: "DELETE" });
    if (res.ok) await loadOverview();
  };

  const handleRevokeDevice = async (deviceId: string) => {
    const res = await fetch(`/api/devices/${deviceId}`, { method: "DELETE" });
    if (res.ok) {
      await loadOverview();
      onWorkspaceChanged();
    }
  };

  const handleRevokeUser = async (userId: string, name: string) => {
    if (!window.confirm(`Remove ${name} and immediately disconnect all their devices?`)) {
      return;
    }
    const res = await fetch(`/api/admin/staff/${userId}/revoke`, { method: "POST" });
    if (res.ok) {
      await loadOverview();
      onWorkspaceChanged();
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomName.trim()) return;
    const res = await fetch("/api/admin/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: roomName,
        description: roomDesc,
        memberIds: activeStaff.map((s) => s.id),
      }),
    });
    if (res.ok) {
      setRoomName("");
      setRoomDesc("");
      await loadOverview();
      onWorkspaceChanged();
    }
  };

  const handleSaveRoomMembers = async (roomId: string) => {
    const res = await fetch(`/api/admin/rooms/${roomId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberIds: editingRoomMembers }),
    });
    if (res.ok) {
      setEditingRoomId(null);
      await loadOverview();
      onWorkspaceChanged();
    }
  };

  const copyInviteLink = async (code: string) => {
    const url = `${window.location.origin}/join/${code}`;
    await navigator.clipboard.writeText(url);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">School Admin Console</h2>
              <p className="text-xs text-slate-500">
                Create invite QR codes, manage office rooms, and instantly revoke any device or staff member.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex border-b border-slate-200 bg-slate-50 px-6">
          <button
            type="button"
            onClick={() => setTab("invites")}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition ${
              tab === "invites"
                ? "border-indigo-600 text-indigo-600"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            <QrCode className="h-4 w-4" />
            Invite Links & QRs ({invites.filter((i) => i.kind === "join_user" && !i.revokedAt).length})
          </button>
          <button
            type="button"
            onClick={() => setTab("staff")}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition ${
              tab === "staff"
                ? "border-indigo-600 text-indigo-600"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            <Users className="h-4 w-4" />
            Staff & Devices ({activeStaff.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("rooms")}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition ${
              tab === "rooms"
                ? "border-indigo-600 text-indigo-600"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            <Hash className="h-4 w-4" />
            Office Rooms ({rooms.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading && <div className="mb-4 text-xs text-slate-500">Refreshing admin data...</div>}

          {tab === "invites" && (
            <div className="space-y-6">
              <form
                onSubmit={handleCreateInvite}
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <UserPlus className="h-4 w-4 text-indigo-600" />
                  Generate New Staff Invite Link / QR
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Invite Label
                    </label>
                    <input
                      value={invLabel}
                      onChange={(e) => setInvLabel(e.target.value)}
                      placeholder="e.g., Accounts Office PC"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Role
                    </label>
                    <select
                      value={invRole}
                      onChange={(e) => setInvRole(e.target.value as Role)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      <option value="staff">Staff Member</option>
                      <option value="admin">School Admin</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Usage Limit
                    </label>
                    <select
                      value={invMaxUses}
                      onChange={(e) => setInvMaxUses(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      <option value="1">Single-use (1 person)</option>
                      <option value="5">Up to 5 people</option>
                      <option value="25">Up to 25 people</option>
                      <option value="unlimited">Unlimited uses</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Invite Expiry
                    </label>
                    <select
                      value={invExpiresHours}
                      onChange={(e) => setInvExpiresHours(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      <option value="1">1 hour</option>
                      <option value="24">24 hours</option>
                      <option value="168">7 days</option>
                      <option value="never">Never expires</option>
                    </select>
                  </div>
                </div>

                <div className="mt-3">
                  <div className="mb-1.5 text-[11px] font-medium text-slate-600">
                    Pre-assign Office Rooms (General Staff is always included):
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {rooms.map((r) => {
                      const checked = invRoomIds.includes(r.id) || r.isDefault;
                      return (
                        <label
                          key={r.id}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                            checked
                              ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                              : "border-slate-200 bg-white text-slate-600"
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
                            className="accent-indigo-600"
                          />
                          #{r.name}
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-4 flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Plus className="h-4 w-4" />
                    Create Invite & QR
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                {invites
                  .filter((i) => i.kind === "join_user")
                  .map((inv) => {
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
                        className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-slate-900">{inv.label}</span>
                              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                                {inv.code}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  isValid
                                    ? "bg-emerald-100 text-emerald-700"
                                    : "bg-slate-200 text-slate-600"
                                }`}
                              >
                                {isRevoked
                                  ? "Revoked"
                                  : isExpired
                                  ? "Expired"
                                  : isUsedUp
                                  ? "Used up"
                                  : "Active"}
                              </span>
                            </div>
                            <div className="mt-1 text-xs text-slate-500">
                              Role: {inv.role} · Uses: {inv.useCount}
                              {inv.maxUses ? `/${inv.maxUses}` : " (unlimited)"}
                              {inv.expiresAt
                                ? ` · Expires ${new Date(inv.expiresAt).toLocaleString()}`
                                : " · Never expires"}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {isValid && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setQrInviteCode(showQr ? null : inv.code)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <QrCode className="h-3.5 w-3.5" />
                                  {showQr ? "Hide QR" : "Show QR"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => copyInviteLink(inv.code)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  {copiedCode === inv.code ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                  {copiedCode === inv.code ? "Copied" : "Copy Link"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRevokeInvite(inv.id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                  Revoke
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {showQr && isValid && (
                          <div className="mt-4 flex flex-col items-center gap-4 rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 sm:flex-row">
                            <QrCodeBox value={url} size={160} />
                            <div className="space-y-1.5 text-xs text-slate-600">
                              <div className="font-semibold text-slate-900">
                                Scan once to connect permanently
                              </div>
                              <p>
                                Staff member scans this QR code with their phone camera (or opens the link on
                                a PC/laptop), enters their name once, and stays permanently signed in.
                              </p>
                              <div className="break-all rounded-lg bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700">
                                {url}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {tab === "staff" && (
            <div className="space-y-4">
              {staff.map((member) => {
                const isSelf = member.id === currentUserId;
                const isActive = member.status === "active";
                return (
                  <div
                    key={member.id}
                    className={`rounded-2xl border p-4 ${
                      isActive ? "border-slate-200 bg-white" : "border-slate-200 bg-slate-50 opacity-70"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{member.name}</span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            {member.title}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              member.role === "admin"
                                ? "bg-indigo-100 text-indigo-700"
                                : "bg-sky-100 text-sky-700"
                            }`}
                          >
                            {member.role}
                          </span>
                          {!isActive && (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                              Removed
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">
                          Joined {new Date(member.createdAt).toLocaleDateString()} ·{" "}
                          {member.devices.filter((d) => !d.revokedAt).length} active device(s)
                        </div>
                      </div>
                      {isActive && !isSelf && (
                        <button
                          type="button"
                          onClick={() => handleRevokeUser(member.id, member.name)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove Staff & Kick All Devices
                        </button>
                      )}
                    </div>

                    {member.devices.length > 0 && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {member.devices.map((dev) => (
                          <div
                            key={dev.id}
                            className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                              dev.revokedAt
                                ? "border-slate-200 bg-slate-100 text-slate-400"
                                : "border-slate-200 bg-slate-50/70 text-slate-700"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold">
                                {dev.label}{" "}
                                <span className="font-normal text-slate-500">({dev.platform})</span>
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {dev.revokedAt
                                  ? `Revoked ${new Date(dev.revokedAt).toLocaleString()}`
                                  : `Last seen ${new Date(dev.lastSeenAt).toLocaleString()}`}
                              </div>
                            </div>
                            {!dev.revokedAt && isActive && (
                              <button
                                type="button"
                                onClick={() => handleRevokeDevice(dev.id)}
                                className="ml-2 shrink-0 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                              >
                                Kick
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === "rooms" && (
            <div className="space-y-6">
              <form
                onSubmit={handleCreateRoom}
                className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-end"
              >
                <div className="flex-1">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    New Office Room Name
                  </label>
                  <input
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="e.g., Library, Transport Office"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex-1">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Description
                  </label>
                  <input
                    value={roomDesc}
                    onChange={(e) => setRoomDesc(e.target.value)}
                    placeholder="Optional purpose"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-4 w-4" />
                  Add Room
                </button>
              </form>

              <div className="space-y-3">
                {rooms.map((room) => {
                  const isEditing = editingRoomId === room.id;
                  return (
                    <div key={room.id} className="rounded-xl border border-slate-200 bg-white p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-slate-900">#{room.name}</div>
                          <div className="text-xs text-slate-500">
                            {room.description || "Office room"} · {room.memberIds.length} member(s)
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              setEditingRoomId(null);
                            } else {
                              setEditingRoomId(room.id);
                              setEditingRoomMembers(room.memberIds);
                            }
                          }}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {isEditing ? "Cancel" : "Manage Members"}
                        </button>
                      </div>

                      {isEditing && (
                        <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50 p-3">
                          <div className="flex flex-wrap gap-2">
                            {activeStaff.map((s) => {
                              const checked = editingRoomMembers.includes(s.id);
                              return (
                                <label
                                  key={s.id}
                                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                                    checked
                                      ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                                      : "border-slate-200 bg-white text-slate-600"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setEditingRoomMembers((prev) => [...prev, s.id]);
                                      } else {
                                        setEditingRoomMembers((prev) =>
                                          prev.filter((id) => id !== s.id)
                                        );
                                      }
                                    }}
                                    className="accent-indigo-600"
                                  />
                                  {s.name}
                                </label>
                              );
                            })}
                          </div>
                          <div className="mt-3 flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleSaveRoomMembers(room.id)}
                              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                            >
                              Save Room Access
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
