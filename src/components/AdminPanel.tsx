"use client";

import {
  Activity,
  Ban,
  Check,
  Clock,
  Copy,
  Crown,
  FileArchive,
  HardDrive,
  Hash,
  KeyRound,
  Lock,
  Megaphone,
  Pin,
  Plus,
  QrCode,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  ALL_PERMISSIONS,
  DEFAULT_STAFF_PERMISSIONS,
  type PermissionKey,
} from "@/lib/permissions";
import type {
  AuditLogEntry,
  CustomRole,
  Invite,
  Role,
  Room,
  ScopeType,
  StaffWithDevices,
} from "@/lib/types";
import { formatBytes } from "@/lib/utils";
import { QrCodeBox } from "./QrCodeBox";

interface AdminPanelProps {
  open: boolean;
  onClose: () => void;
  currentUserId: string;
  currentUserRole: Role;
  currentUserPermissions: PermissionKey[];
  onWorkspaceChanged: () => void;
  onNotify?: (msg: string) => void;
}

type AdminTab = "invites" | "staff" | "rooms" | "roles" | "storage_audit";

interface LargestFileEntry {
  id: string;
  fileName: string;
  fileSize: number;
  scopeType: ScopeType;
  scopeId: string;
  senderName: string;
  createdAt: string;
  pinnedAt: string | null;
}

export function AdminPanel({
  open,
  onClose,
  currentUserId,
  currentUserRole,
  currentUserPermissions,
  onWorkspaceChanged,
  onNotify,
}: AdminPanelProps) {
  const can = useCallback(
    (perm: PermissionKey) => currentUserRole === "admin" || currentUserPermissions.includes(perm),
    [currentUserRole, currentUserPermissions]
  );

  const availableTabs: AdminTab[] = [
    ...(can("manage_invites") ? (["invites"] as AdminTab[]) : []),
    ...(can("manage_staff") || can("manage_roles") ? (["staff"] as AdminTab[]) : []),
    ...(can("create_rooms") ? (["rooms"] as AdminTab[]) : []),
    ...(can("manage_roles") ? (["roles"] as AdminTab[]) : []),
    ...(can("manage_staff") || can("create_rooms") ? (["storage_audit"] as AdminTab[]) : []),
  ];

  const [tab, setTab] = useState<AdminTab>("invites");
  const [staff, setStaff] = useState<StaffWithDevices[]>([]);
  const [rooms, setRooms] = useState<Array<Room & { memberIds: string[] }>>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [roles, setRoles] = useState<CustomRole[]>([]);
  const [largestFiles, setLargestFiles] = useState<LargestFileEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [cleaningUp, setCleaningUp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create invite state
  const [invLabel, setInvLabel] = useState("New Staff Onboarding");
  const [invRoleId, setInvRoleId] = useState<string>("role_staff");
  const [invMaxUses, setInvMaxUses] = useState<string>("1");
  const [invExpiresHours, setInvExpiresHours] = useState<string>("24");
  const [invRoomIds, setInvRoomIds] = useState<string[]>([]);
  const [qrInviteCode, setQrInviteCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Create room state
  const [roomName, setRoomName] = useState("");
  const [roomDesc, setRoomDesc] = useState("");
  const [roomExpireDays, setRoomExpireDays] = useState<string>("");
  const [roomAnnouncementOnly, setRoomAnnouncementOnly] = useState(false);
  const [roomEncrypted, setRoomEncrypted] = useState(false);
  const [archiveMonth, setArchiveMonth] = useState("");
  const [pruneDays, setPruneDays] = useState(60);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [editingRoomMembers, setEditingRoomMembers] = useState<string[]>([]);

  // Role builder state
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");
  const [newRoleBase, setNewRoleBase] = useState<Role>("staff");
  const [newRolePerms, setNewRolePerms] = useState<PermissionKey[]>([...DEFAULT_STAFF_PERMISSIONS]);
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [editingRolePerms, setEditingRolePerms] = useState<PermissionKey[]>([]);
  const [editingRoleDesc, setEditingRoleDesc] = useState("");

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.includes(tab)) {
      setTab(availableTabs[0]);
    }
  }, [availableTabs, tab]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/overview");
      if (res.ok) {
        const data = (await res.json()) as {
          staff: StaffWithDevices[];
          rooms: Array<Room & { memberIds: string[] }>;
          invites: Invite[];
          roles: CustomRole[];
          largestFiles?: LargestFileEntry[];
          auditLogs?: AuditLogEntry[];
        };
        setStaff(data.staff);
        setRooms(data.rooms);
        setInvites(data.invites);
        setRoles(data.roles || []);
        setLargestFiles(data.largestFiles || []);
        setAuditLogs(data.auditLogs || []);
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
    setErrorMsg(null);
    const selectedRole = roles.find((r) => r.id === invRoleId);
    const res = await fetch("/api/admin/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        label: invLabel,
        role: selectedRole?.baseRole || "staff",
        customRoleId: selectedRole?.id || null,
        roomIds: invRoomIds,
        maxUses: invMaxUses === "unlimited" ? null : Number(invMaxUses),
        expiresInHours: invExpiresHours === "never" ? null : Number(invExpiresHours),
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { invite: Invite };
      setQrInviteCode(data.invite.code);
      onNotify?.("Invite link & QR created");
      await loadOverview();
    } else {
      const err = await res.json().catch(() => ({}));
      setErrorMsg(err.error || "Failed to create invite");
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    const res = await fetch(`/api/admin/invites/${inviteId}`, { method: "DELETE" });
    if (res.ok) {
      onNotify?.("Invite revoked");
      await loadOverview();
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    const res = await fetch(`/api/devices/${deviceId}`, { method: "DELETE" });
    if (res.ok) {
      onNotify?.("Device disconnected");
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
      onNotify?.(`${name} removed`);
      await loadOverview();
      onWorkspaceChanged();
    }
  };

  const handleChangeStaffRole = async (userId: string, roleId: string) => {
    const target = roles.find((r) => r.id === roleId);
    if (!target) return;
    const res = await fetch(`/api/admin/staff/${userId}/role`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: target.baseRole,
        customRoleId: target.id,
      }),
    });
    if (res.ok) {
      onNotify?.(`Updated role to ${target.name}`);
      await loadOverview();
      onWorkspaceChanged();
    } else {
      const err = await res.json().catch(() => ({}));
      setErrorMsg(err.error || "Failed to update role");
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomName.trim()) return;
    const autoExpireDays = roomExpireDays ? Number(roomExpireDays) : null;
    const res = await fetch("/api/admin/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: roomName,
        description: roomDesc,
        memberIds: activeStaff.map((s) => s.id),
        autoExpireDays,
        announcementOnly: roomAnnouncementOnly,
        encrypted: roomEncrypted,
      }),
    });
    if (res.ok) {
      setRoomName("");
      setRoomDesc("");
      setRoomExpireDays("");
      setRoomAnnouncementOnly(false);
      setRoomEncrypted(false);
      onNotify?.("Office room created");
      await loadOverview();
      onWorkspaceChanged();
    }
  };

  const handleToggleRoomEncrypted = async (roomId: string, nextVal: boolean) => {
    const res = await fetch(`/api/admin/rooms/${roomId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ encrypted: nextVal }),
    });
    if (res.ok) {
      onNotify?.(nextVal ? "AES-256 Vault encryption enabled for room" : "Vault encryption disabled");
      await loadOverview();
      onWorkspaceChanged();
    }
  };

  const handleToggleAnnouncementOnly = async (roomId: string, nextVal: boolean) => {
    const res = await fetch(`/api/admin/rooms/${roomId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ announcementOnly: nextVal }),
    });
    if (res.ok) {
      onNotify?.(nextVal ? "Announcement-only mode enabled" : "All members can post now");
      await loadOverview();
      onWorkspaceChanged();
    }
  };

  const handleUpdateRoomExpire = async (roomId: string, autoExpireDays: number | null) => {
    const res = await fetch(`/api/admin/rooms/${roomId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ autoExpireDays }),
    });
    if (res.ok) {
      onNotify?.(
        autoExpireDays
          ? `Room auto-expire set to ${autoExpireDays} days`
          : "Room auto-expire disabled"
      );
      await loadOverview();
      onWorkspaceChanged();
    }
  };

  const handleRunCleanup = async (action: "auto_expire" | "prune_old" = "auto_expire") => {
    if (
      action === "prune_old" &&
      !window.confirm(
        `Delete unpinned, non-starred messages & files older than ${pruneDays} days?`
      )
    ) {
      return;
    }
    setCleaningUp(true);
    try {
      const res = await fetch("/api/admin/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "prune_old"
            ? { action: "prune_old", olderThanDays: pruneDays }
            : { action: "auto_expire" }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        onNotify?.(
          `Cleanup complete · removed ${data.removedCount ?? 0} item(s)${
            data.freedBytes ? ` (${formatBytes(data.freedBytes)})` : ""
          }`
        );
        await loadOverview();
        onWorkspaceChanged();
      }
    } finally {
      setCleaningUp(false);
    }
  };

  const handleDeleteLargeFile = async (itemId: string, fileName: string) => {
    if (!window.confirm(`Delete "${fileName}" to free workspace storage?`)) return;
    const res = await fetch(`/api/items/${itemId}`, { method: "DELETE" });
    if (res.ok) {
      onNotify?.(`Deleted ${fileName}`);
      await loadOverview();
      onWorkspaceChanged();
    } else {
      const err = await res.json().catch(() => ({}));
      setErrorMsg(err.error || "Failed to delete file");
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
      onNotify?.("Room access updated");
      await loadOverview();
      onWorkspaceChanged();
    }
  };

  const handleDeleteRoom = async (roomId: string, name: string) => {
    if (
      !window.confirm(
        `Delete room "#${name}"? All shared messages and files inside this room will be permanently deleted.`
      )
    ) {
      return;
    }
    const res = await fetch(`/api/admin/rooms/${roomId}`, { method: "DELETE" });
    if (res.ok) {
      onNotify?.(`Deleted room #${name}`);
      await loadOverview();
      onWorkspaceChanged();
    } else {
      const err = await res.json().catch(() => ({}));
      setErrorMsg(err.error || "Failed to delete room");
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    setErrorMsg(null);
    const res = await fetch("/api/admin/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newRoleName.trim(),
        description: newRoleDesc.trim(),
        baseRole: newRoleBase,
        permissions: newRolePerms,
      }),
    });
    if (res.ok) {
      setNewRoleName("");
      setNewRoleDesc("");
      setNewRoleBase("staff");
      setNewRolePerms([...DEFAULT_STAFF_PERMISSIONS]);
      onNotify?.("Custom role created");
      await loadOverview();
      onWorkspaceChanged();
    } else {
      const err = await res.json().catch(() => ({}));
      setErrorMsg(err.error || "Failed to create role");
    }
  };

  const handleSaveRole = async (roleId: string) => {
    const res = await fetch(`/api/admin/roles/${roleId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        description: editingRoleDesc,
        permissions: editingRolePerms,
      }),
    });
    if (res.ok) {
      setEditingRoleId(null);
      onNotify?.("Role permissions saved");
      await loadOverview();
      onWorkspaceChanged();
    } else {
      const err = await res.json().catch(() => ({}));
      setErrorMsg(err.error || "Failed to save role");
    }
  };

  const handleDeleteRole = async (roleId: string, name: string) => {
    if (!window.confirm(`Delete role "${name}"? Staff with this role will become standard Staff Members.`)) {
      return;
    }
    const res = await fetch(`/api/admin/roles/${roleId}`, { method: "DELETE" });
    if (res.ok) {
      onNotify?.(`Deleted role ${name}`);
      await loadOverview();
      onWorkspaceChanged();
    } else {
      const err = await res.json().catch(() => ({}));
      setErrorMsg(err.error || "Failed to delete role");
    }
  };

  const copyInviteLink = async (code: string) => {
    const url = `${window.location.origin}/join/${code}`;
    await navigator.clipboard.writeText(url);
    setCopiedCode(code);
    onNotify?.("Invite link copied");
    setTimeout(() => setCopiedCode(null), 1800);
  };

  const togglePerm = (list: PermissionKey[], setList: (v: PermissionKey[]) => void, key: PermissionKey) => {
    if (list.includes(key)) {
      setList(list.filter((k) => k !== key));
    } else {
      setList([...list, key]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-sm">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Admin & Control Console
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Manage QR invites, staff devices, office rooms, and custom role permissions.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap border-b border-slate-200 bg-slate-50 px-4 dark:border-slate-800 dark:bg-slate-950/50 sm:px-6">
          {can("manage_invites") && (
            <button
              type="button"
              onClick={() => setTab("invites")}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition ${
                tab === "invites"
                  ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400"
                  : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              <QrCode className="h-4 w-4" />
              Invites & QRs ({invites.filter((i) => i.kind === "join_user" && !i.revokedAt).length})
            </button>
          )}
          {(can("manage_staff") || can("manage_roles")) && (
            <button
              type="button"
              onClick={() => setTab("staff")}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition ${
                tab === "staff"
                  ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400"
                  : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              <Users className="h-4 w-4" />
              Staff & Devices ({activeStaff.length})
            </button>
          )}
          {can("create_rooms") && (
            <button
              type="button"
              onClick={() => setTab("rooms")}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition ${
                tab === "rooms"
                  ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400"
                  : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              <Hash className="h-4 w-4" />
              Office Rooms ({rooms.length})
            </button>
          )}
          {can("manage_roles") && (
            <button
              type="button"
              onClick={() => setTab("roles")}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition ${
                tab === "roles"
                  ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400"
                  : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              <KeyRound className="h-4 w-4" />
              Roles & Permissions ({roles.length})
            </button>
          )}
          {(can("manage_staff") || can("create_rooms")) && (
            <button
              type="button"
              onClick={() => setTab("storage_audit")}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition ${
                tab === "storage_audit"
                  ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400"
                  : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              <HardDrive className="h-4 w-4" />
              Storage & Audit ({largestFiles.length})
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading && (
            <div className="mb-4 text-xs text-slate-500 dark:text-slate-400">
              Refreshing admin data...
            </div>
          )}
          {errorMsg && (
            <div className="mb-4 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
              <span>{errorMsg}</span>
              <button type="button" onClick={() => setErrorMsg(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {tab === "invites" && (
            <div className="space-y-6">
              <form
                onSubmit={handleCreateInvite}
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <UserPlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  Generate New Staff Invite Link / QR
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Invite Label
                    </label>
                    <input
                      value={invLabel}
                      onChange={(e) => setInvLabel(e.target.value)}
                      placeholder="e.g., Accounts Office PC"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Assigned Role
                    </label>
                    <select
                      value={invRoleId}
                      onChange={(e) => setInvRoleId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Usage Limit
                    </label>
                    <select
                      value={invMaxUses}
                      onChange={(e) => setInvMaxUses(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="1">Single-use (1 person)</option>
                      <option value="5">Up to 5 people</option>
                      <option value="25">Up to 25 people</option>
                      <option value="unlimited">Unlimited uses</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Invite Expiry
                    </label>
                    <select
                      value={invExpiresHours}
                      onChange={(e) => setInvExpiresHours(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="1">1 hour</option>
                      <option value="24">24 hours</option>
                      <option value="168">7 days</option>
                      <option value="never">Never expires</option>
                    </select>
                  </div>
                </div>

                <div className="mt-3">
                  <div className="mb-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Pre-assign Office Rooms:
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {rooms.map((r) => {
                      const checked = invRoomIds.includes(r.id) || r.isDefault;
                      return (
                        <label
                          key={r.id}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                            checked
                              ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                              : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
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
                    const roleLabel =
                      roles.find((r) => r.id === inv.customRoleId)?.name || inv.role;

                    return (
                      <div
                        key={inv.id}
                        className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                                {inv.label}
                              </span>
                              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {inv.code}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  isValid
                                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                                    : "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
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
                            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                              Role: {roleLabel} · Uses: {inv.useCount}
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
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                                >
                                  <QrCode className="h-3.5 w-3.5" />
                                  {showQr ? "Hide QR" : "Show QR"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => copyInviteLink(inv.code)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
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
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/70"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                  Revoke
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {showQr && isValid && (
                          <div className="mt-4 flex flex-col items-center gap-4 rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/30 sm:flex-row">
                            <QrCodeBox value={url} size={160} />
                            <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                              <div className="font-semibold text-slate-900 dark:text-white">
                                Scan once to connect permanently
                              </div>
                              <p>
                                Staff member scans this QR code with their phone camera (or opens the link on
                                a PC/laptop), enters their name once, and stays permanently signed in.
                              </p>
                              <div className="break-all rounded-lg bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700 dark:bg-slate-900 dark:text-slate-200">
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
                const selectedRoleVal =
                  member.customRoleId || (member.role === "admin" ? "role_admin" : "role_staff");

                return (
                  <div
                    key={member.id}
                    className={`rounded-2xl border p-4 ${
                      isActive
                        ? "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                        : "border-slate-200 bg-slate-50 opacity-70 dark:border-slate-800 dark:bg-slate-950"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {member.name}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {member.title}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              member.role === "admin"
                                ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
                                : "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"
                            }`}
                          >
                            {member.roleName}
                          </span>
                          {!isActive && (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                              Removed
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Joined {new Date(member.createdAt).toLocaleDateString()} ·{" "}
                          {member.devices.filter((d) => !d.revokedAt).length} active device(s)
                        </div>
                      </div>

                      {isActive && !isSelf && (
                        <div className="flex flex-wrap items-center gap-2">
                          {can("manage_roles") && member.role !== "admin" && (
                            <button
                              type="button"
                              onClick={() => handleChangeStaffRole(member.id, "role_admin")}
                              className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800/50 dark:bg-amber-950/40 dark:text-amber-300"
                              title="Promote to Backup Admin so school transfers keep running when you are away"
                            >
                              <Crown className="h-3.5 w-3.5" />
                              Make Backup Admin
                            </button>
                          )}
                          {can("manage_roles") && roles.length > 0 && (
                            <select
                              value={selectedRoleVal}
                              onChange={(e) => handleChangeStaffRole(member.id, e.target.value)}
                              aria-label={`Role for ${member.name}`}
                              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              {roles.map((r) => (
                                <option key={r.id} value={r.id}>
                                  Role: {r.name}
                                </option>
                              ))}
                            </select>
                          )}
                          {can("manage_staff") && (
                            <button
                              type="button"
                              onClick={() => handleRevokeUser(member.id, member.name)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/70"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Remove Staff
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {member.devices.length > 0 && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {member.devices.map((dev) => (
                          <div
                            key={dev.id}
                            className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                              dev.revokedAt
                                ? "border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-950"
                                : "border-slate-200 bg-slate-50/70 text-slate-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold">
                                {dev.label}{" "}
                                <span className="font-normal text-slate-500 dark:text-slate-400">
                                  ({dev.platform})
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {dev.revokedAt
                                  ? `Revoked ${new Date(dev.revokedAt).toLocaleString()}`
                                  : `Last seen ${new Date(dev.lastSeenAt).toLocaleString()}`}
                              </div>
                            </div>
                            {!dev.revokedAt && isActive && can("manage_staff") && (
                              <button
                                type="button"
                                onClick={() => handleRevokeDevice(dev.id)}
                                className="ml-2 shrink-0 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:bg-slate-900 dark:text-rose-400"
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
                className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40 sm:flex-row sm:items-end"
              >
                <div className="flex-1">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    New Office Room Name
                  </label>
                  <input
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="e.g., Library, Transport Office"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="flex-1">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Description
                  </label>
                  <input
                    value={roomDesc}
                    onChange={(e) => setRoomDesc(e.target.value)}
                    placeholder="Optional purpose"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="w-full sm:w-36">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Auto-Expire
                  </label>
                  <select
                    value={roomExpireDays}
                    onChange={(e) => setRoomExpireDays(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="">Never</option>
                    <option value="7">After 7 days</option>
                    <option value="14">After 14 days</option>
                    <option value="30">After 30 days</option>
                  </select>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={roomAnnouncementOnly}
                    onChange={(e) => setRoomAnnouncementOnly(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  <span>Admin-Only</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={roomEncrypted}
                    onChange={(e) => setRoomEncrypted(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <span>Vault E2EE</span>
                </label>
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
                    <div
                      key={room.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                            <span>#{room.name}</span>
                            {room.isDefault && (
                              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
                                Default
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {room.description || "Office room"} · {room.memberIds.length} member(s)
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={room.autoExpireDays ? String(room.autoExpireDays) : ""}
                            onChange={(e) =>
                              handleUpdateRoomExpire(
                                room.id,
                                e.target.value ? Number(e.target.value) : null
                              )
                            }
                            title="Room auto-expire timer (pinned messages are kept)"
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                          >
                            <option value="">Auto-expire: Off</option>
                            <option value="7">Expire: 7d</option>
                            <option value="14">Expire: 14d</option>
                            <option value="30">Expire: 30d</option>
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              handleToggleAnnouncementOnly(room.id, !room.announcementOnly)
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                              room.announcementOnly
                                ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                            }`}
                            title="Only Admins can post in this room"
                          >
                            <Megaphone className="h-3 w-3" />
                            {room.announcementOnly ? "Announce Only" : "Open Chat"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleRoomEncrypted(room.id, !room.encrypted)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                              room.encrypted
                                ? "border-amber-400 bg-slate-900 text-amber-300"
                                : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                            }`}
                            title="Require browser AES-256-GCM passphrase inside this room"
                          >
                            <Lock className="h-3 w-3" />
                            {room.encrypted ? "Vault Locked" : "Standard"}
                          </button>
                          <a
                            href={`/api/admin/rooms/${room.id}/export`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                            title="Export entire room chat history & files as ZIP backup"
                          >
                            <FileArchive className="h-3 w-3 text-[#00a884]" />
                            Archive ZIP
                          </a>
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
                            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            {isEditing ? "Cancel" : "Manage Members"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRoom(room.id, room.name)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/70"
                            title={`Delete room #${room.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        </div>
                      </div>

                      {isEditing && (
                        <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                          <div className="flex flex-wrap gap-2">
                            {activeStaff.map((s) => {
                              const checked = editingRoomMembers.includes(s.id);
                              return (
                                <label
                                  key={s.id}
                                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                                    checked
                                      ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
                                      : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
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

          {tab === "roles" && (
            <div className="space-y-6">
              <form
                onSubmit={handleCreateRole}
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <KeyRound className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  Create Custom Role
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Role Name
                    </label>
                    <input
                      required
                      value={newRoleName}
                      onChange={(e) => setNewRoleName(e.target.value)}
                      placeholder="e.g., Accounts Lead, Lab Assistant"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Description
                    </label>
                    <input
                      value={newRoleDesc}
                      onChange={(e) => setNewRoleDesc(e.target.value)}
                      placeholder="Short summary of what this role does"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Access Level
                    </label>
                    <select
                      value={newRoleBase}
                      onChange={(e) => setNewRoleBase(e.target.value as Role)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="staff">Room-assigned (Custom permissions)</option>
                      <option value="admin">Full School Admin (All rooms & perms)</option>
                    </select>
                  </div>
                </div>

                {newRoleBase !== "admin" && (
                  <div className="mt-4">
                    <div className="mb-2 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Permissions
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {ALL_PERMISSIONS.map((perm) => {
                        const active = newRolePerms.includes(perm.key);
                        return (
                          <label
                            key={perm.key}
                            className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 text-xs transition ${
                              active
                                ? "border-indigo-300 bg-indigo-50/80 dark:border-indigo-700 dark:bg-indigo-950/50"
                                : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={active}
                              onChange={() => togglePerm(newRolePerms, setNewRolePerms, perm.key)}
                              className="mt-0.5 accent-indigo-600"
                            />
                            <div>
                              <div className="font-semibold text-slate-800 dark:text-slate-100">
                                {perm.label}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {perm.description}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="mt-4 flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Plus className="h-4 w-4" />
                    Create Role
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                {roles.map((role) => {
                  const isEditing = editingRoleId === role.id;
                  const isLockedAdmin = role.id === "role_admin";
                  const memberCount = activeStaff.filter(
                    (s) =>
                      s.customRoleId === role.id ||
                      (!s.customRoleId &&
                        ((s.role === "admin" && role.id === "role_admin") ||
                          (s.role === "staff" && role.id === "role_staff")))
                  ).length;

                  return (
                    <div
                      key={role.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-900 dark:text-white">
                              {role.name}
                            </span>
                            {role.isSystem && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                <Lock className="h-2.5 w-2.5" />
                                Built-in
                              </span>
                            )}
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                              {memberCount} member(s)
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {role.description || "Custom school role"}
                          </div>
                        </div>

                        {!isLockedAdmin && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingRoleId(null);
                                } else {
                                  setEditingRoleId(role.id);
                                  setEditingRolePerms([...role.permissions]);
                                  setEditingRoleDesc(role.description);
                                }
                              }}
                              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              {isEditing ? "Cancel" : "Edit Permissions"}
                            </button>
                            {!role.isSystem && (
                              <button
                                type="button"
                                onClick={() => handleDeleteRole(role.id, role.name)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/70"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Delete
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {!isEditing && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {role.permissions.length === 0 ? (
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              Read-only viewer (view & download only)
                            </span>
                          ) : (
                            role.permissions.map((pk) => {
                              const meta = ALL_PERMISSIONS.find((p) => p.key === pk);
                              return (
                                <span
                                  key={pk}
                                  className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                >
                                  {meta?.label || pk}
                                </span>
                              );
                            })
                          )}
                        </div>
                      )}

                      {isEditing && (
                        <div className="mt-3 space-y-3 rounded-xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                              Description
                            </label>
                            <input
                              value={editingRoleDesc}
                              onChange={(e) => setEditingRoleDesc(e.target.value)}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                          </div>
                          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {ALL_PERMISSIONS.map((perm) => {
                              const checked = editingRolePerms.includes(perm.key);
                              return (
                                <label
                                  key={perm.key}
                                  className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2 text-xs ${
                                    checked
                                      ? "border-indigo-300 bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-950/50"
                                      : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      togglePerm(editingRolePerms, setEditingRolePerms, perm.key)
                                    }
                                    className="mt-0.5 accent-indigo-600"
                                  />
                                  <span className="font-medium text-slate-800 dark:text-slate-100">
                                    {perm.label}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleSaveRole(role.id)}
                              className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                            >
                              Save Role Permissions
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

          {tab === "storage_audit" && (
            <div className="space-y-6">
              {/* Storage Cleanup Card */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                      <HardDrive className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      Smart Storage Cleanup & Largest Files
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Pinned circulars are protected from room auto-expiry. Clean up heavy files to keep free storage healthy.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={cleaningUp}
                      onClick={() => handleRunCleanup("auto_expire")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#00a884] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#008f6f] disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {cleaningUp ? "Running..." : "Run Auto-Expire Cleanup"}
                    </button>
                  </div>
                </div>

                {/* Term Archive & Smart Prune Bar */}
                <div className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileArchive className="h-4 w-4 text-[#00a884]" />
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Term ZIP Backup:
                    </span>
                    <input
                      type="month"
                      value={archiveMonth}
                      onChange={(e) => setArchiveMonth(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      title="Optional month filter (leave blank for all months)"
                    />
                    <a
                      href={`/api/admin/archive${
                        archiveMonth ? `?month=${encodeURIComponent(archiveMonth)}` : ""
                      }`}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
                    >
                      Download ZIP
                    </a>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Trash2 className="h-4 w-4 text-rose-500" />
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Prune Older Than:
                    </span>
                    <select
                      value={pruneDays}
                      onChange={(e) => setPruneDays(Number(e.target.value))}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    >
                      <option value={30}>30 Days</option>
                      <option value={60}>60 Days</option>
                      <option value={90}>90 Days</option>
                    </select>
                    <button
                      type="button"
                      disabled={cleaningUp}
                      onClick={() => handleRunCleanup("prune_old")}
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                    >
                      Clean Old
                    </button>
                  </div>
                </div>

                <div className="mt-4 space-y-2">
                  {largestFiles.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                      No uploaded files found in the workspace yet.
                    </div>
                  ) : (
                    largestFiles.map((file) => (
                      <div
                        key={file.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                              {file.fileName}
                            </span>
                            {file.pinnedAt && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                                <Pin className="h-2.5 w-2.5" />
                                Pinned
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {formatBytes(file.fileSize)} · By {file.senderName} ·{" "}
                            {new Date(file.createdAt).toLocaleDateString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteLargeFile(file.id, file.fileName)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Admin Audit Log Timeline */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <Activity className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  Admin Security & Activity Audit Log
                </div>
                {auditLogs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    No audit events recorded yet. Invites, role changes, cleanups, and deletions appear here.
                  </div>
                ) : (
                  <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                    {auditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                              {log.action}
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              {log.actorName}
                            </span>
                          </div>
                          {log.details && (
                            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                              {log.details}
                            </p>
                          )}
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-slate-400">
                          <Clock className="h-3 w-3" />
                          {new Date(log.createdAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
