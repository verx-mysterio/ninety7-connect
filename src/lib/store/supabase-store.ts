import crypto from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { PermissionKey } from "@/lib/permissions";
import { ALL_PERMISSION_KEYS, normalizePermissions } from "@/lib/permissions";
import type {
  CustomRole,
  Device,
  Invite,
  Item,
  ItemReactionSummary,
  ItemType,
  ItemWithSender,
  Role,
  Room,
  ScopeType,
  StaffWithDevices,
  StorageUsage,
  User,
  Workspace,
} from "@/lib/types";
import {
  STARTER_CUSTOM_ROLES,
  SYSTEM_ADMIN_ROLE_ID,
  getBuiltinRoles,
  resolveUserRoleMeta,
} from "./roles-helper";
import { generateSecureCode, generateShortCode, sha256 } from "@/lib/crypto";
import {
  sanitizeFileName,
  slugify,
} from "@/lib/utils";
import type {
  CreateInviteParams,
  CreateItemParams,
  DataStore,
  RedeemInviteParams,
} from "./interface";

const STARTER_ROOMS = [
  { name: "General Staff", description: "School-wide announcements, circulars, and shared files", isDefault: true },
  { name: "Principal Office", description: "Principal & administration transfers", isDefault: false },
  { name: "Accounts", description: "Invoices, fee sheets, and accounts documents", isDefault: false },
  { name: "Admissions", description: "Admission forms, student documents, and photos", isDefault: false },
  { name: "Exam Cell", description: "Question papers, schedules, and result sheets", isDefault: false },
];

export class SupabaseStore implements DataStore {
  readonly mode = "supabase" as const;
  private client: SupabaseClient;
  private bucket: string;

  constructor(url: string, serviceRoleKey: string, bucket = "ninety7-files") {
    this.client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    this.bucket = bucket;
  }

  private mapCustomRole(row: Record<string, unknown>): CustomRole {
    const baseRole = (row.base_role as Role) || "staff";
    return {
      id: String(row.id),
      name: String(row.name),
      description: String(row.description || ""),
      baseRole,
      permissions:
        baseRole === "admin" ? [...ALL_PERMISSION_KEYS] : normalizePermissions(row.permissions),
      isSystem: Boolean(row.is_system),
      createdAt: String(row.created_at),
    };
  }

  private async getRolesSafe(): Promise<CustomRole[]> {
    const builtins = getBuiltinRoles();
    try {
      const { data, error } = await this.client
        .from("custom_roles")
        .select("*")
        .order("is_system", { ascending: false })
        .order("created_at", { ascending: true });
      if (error) return builtins;
      const rows = (data || []).map((r) => this.mapCustomRole(r as Record<string, unknown>));
      const existingIds = new Set(rows.map((r) => r.id));
      const merged = [...rows];
      for (const b of builtins) {
        if (!existingIds.has(b.id)) merged.unshift(b);
      }
      return merged;
    } catch {
      return builtins;
    }
  }

  private mapUser(row: Record<string, unknown>, roles: CustomRole[]): User {
    const role = row.role as Role;
    const customRoleId = row.custom_role_id ? String(row.custom_role_id) : null;
    const meta = resolveUserRoleMeta(role, customRoleId, roles);
    return {
      id: String(row.id),
      name: String(row.name),
      role,
      customRoleId,
      roleName: meta.roleName,
      permissions: meta.permissions,
      title: String(row.title || "Office Staff"),
      status: row.status as User["status"],
      hasPin: Boolean(row.pin_hash),
      createdAt: String(row.created_at),
      revokedAt: row.revoked_at ? String(row.revoked_at) : null,
    };
  }

  private mapDevice(row: Record<string, unknown>): Device {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      label: String(row.label),
      platform: String(row.platform || "Web"),
      lastSeenAt: String(row.last_seen_at),
      createdAt: String(row.created_at),
      revokedAt: row.revoked_at ? String(row.revoked_at) : null,
    };
  }

  private mapRoom(row: Record<string, unknown>): Room {
    return {
      id: String(row.id),
      name: String(row.name),
      slug: String(row.slug),
      description: String(row.description || ""),
      isDefault: Boolean(row.is_default),
      createdBy: String(row.created_by),
      createdAt: String(row.created_at),
    };
  }

  private mapInvite(row: Record<string, unknown>): Invite {
    const rawRooms = row.room_ids;
    const roomIds = Array.isArray(rawRooms) ? rawRooms.map(String) : [];
    return {
      id: String(row.id),
      code: String(row.code),
      kind: row.kind as Invite["kind"],
      label: String(row.label),
      role: row.role as Role,
      customRoleId: row.custom_role_id ? String(row.custom_role_id) : null,
      targetUserId: row.target_user_id ? String(row.target_user_id) : null,
      roomIds,
      maxUses: row.max_uses === null || row.max_uses === undefined ? null : Number(row.max_uses),
      useCount: Number(row.use_count || 0),
      expiresAt: row.expires_at ? String(row.expires_at) : null,
      revokedAt: row.revoked_at ? String(row.revoked_at) : null,
      createdBy: String(row.created_by),
      createdAt: String(row.created_at),
    };
  }

  async getWorkspace(): Promise<Workspace | null> {
    const { data, error } = await this.client
      .from("workspaces")
      .select("id, school_name, created_at")
      .eq("id", "default")
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      id: String(data.id),
      schoolName: String(data.school_name),
      createdAt: String(data.created_at),
    };
  }

  async setupWorkspace(params: {
    schoolName: string;
    adminName: string;
    adminTitle: string;
    deviceLabel: string;
    platform: string;
  }): Promise<{
    workspace: Workspace;
    user: User;
    device: Device;
    rawToken: string;
    rooms: Room[];
  }> {
    const existing = await this.getWorkspace();
    if (existing) throw new Error("Workspace is already configured");

    const now = new Date().toISOString();
    const userId = crypto.randomUUID();
    const deviceId = crypto.randomUUID();
    const rawToken = generateSecureCode(32);
    const tokenHash = sha256(rawToken);

    const { error: wsErr } = await this.client.from("workspaces").insert({
      id: "default",
      school_name: params.schoolName.trim(),
      created_at: now,
    });
    if (wsErr) throw wsErr;

    for (const b of getBuiltinRoles(now)) {
      await this.client
        .from("custom_roles")
        .upsert({
          id: b.id,
          name: b.name,
          description: b.description,
          base_role: b.baseRole,
          permissions: b.permissions,
          is_system: true,
          created_at: b.createdAt,
        })
        .throwOnError()
        .then(undefined, () => {});
    }
    for (const s of STARTER_CUSTOM_ROLES) {
      await this.client
        .from("custom_roles")
        .upsert({
          id: s.id,
          name: s.name,
          description: s.description,
          base_role: s.baseRole,
          permissions: s.permissions,
          is_system: false,
          created_at: now,
        })
        .then(undefined, () => {});
    }

    const { error: userErr } = await this.client.from("users").insert({
      id: userId,
      name: params.adminName.trim(),
      role: "admin",
      custom_role_id: SYSTEM_ADMIN_ROLE_ID,
      title: params.adminTitle.trim() || "School Admin",
      status: "active",
      created_at: now,
    });
    if (userErr) throw userErr;

    const { error: devErr } = await this.client.from("devices").insert({
      id: deviceId,
      user_id: userId,
      label: params.deviceLabel.trim() || "Admin PC",
      platform: params.platform,
      token_hash: tokenHash,
      last_seen_at: now,
      created_at: now,
    });
    if (devErr) throw devErr;

    const rooms: Room[] = [];
    for (const template of STARTER_ROOMS) {
      const roomId = crypto.randomUUID();
      const slug = slugify(template.name);
      await this.client.from("rooms").insert({
        id: roomId,
        name: template.name,
        slug,
        description: template.description,
        is_default: template.isDefault,
        created_by: userId,
        created_at: now,
      });
      await this.client.from("room_members").insert({
        room_id: roomId,
        user_id: userId,
        added_at: now,
      });
      rooms.push({
        id: roomId,
        name: template.name,
        slug,
        description: template.description,
        isDefault: template.isDefault,
        createdBy: userId,
        createdAt: now,
      });
    }

    return {
      workspace: { id: "default", schoolName: params.schoolName.trim(), createdAt: now },
      user: {
        id: userId,
        name: params.adminName.trim(),
        role: "admin",
        customRoleId: SYSTEM_ADMIN_ROLE_ID,
        roleName: "School Admin",
        permissions: [...ALL_PERMISSION_KEYS],
        title: params.adminTitle.trim() || "School Admin",
        status: "active",
        createdAt: now,
        revokedAt: null,
      },
      device: {
        id: deviceId,
        userId,
        label: params.deviceLabel.trim() || "Admin PC",
        platform: params.platform,
        lastSeenAt: now,
        createdAt: now,
        revokedAt: null,
      },
      rawToken,
      rooms,
    };
  }

  async getSessionByTokenHash(
    tokenHash: string
  ): Promise<{ workspace: Workspace; user: User; device: Device } | { revoked: true } | null> {
    const { data: devRow, error } = await this.client
      .from("devices")
      .select("*, users(*)")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (error) throw error;
    if (!devRow) return null;

    const userRow = (devRow as Record<string, unknown>).users as Record<string, unknown> | null;
    if (!userRow) return null;

    if (devRow.revoked_at || userRow.status !== "active" || userRow.revoked_at) {
      return { revoked: true };
    }

    const [workspace, roles] = await Promise.all([this.getWorkspace(), this.getRolesSafe()]);
    if (!workspace) return null;

    return {
      workspace,
      user: this.mapUser(userRow, roles),
      device: this.mapDevice(devRow as Record<string, unknown>),
    };
  }

  async touchDeviceSeen(deviceId: string): Promise<void> {
    await this.client
      .from("devices")
      .update({ last_seen_at: new Date().toISOString() })
      .eq("id", deviceId)
      .is("revoked_at", null);
  }

  async listMyDevices(userId: string): Promise<Device[]> {
    const { data, error } = await this.client
      .from("devices")
      .select("*")
      .eq("user_id", userId)
      .is("revoked_at", null)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data || []).map((r) => this.mapDevice(r as Record<string, unknown>));
  }

  async revokeDevice(deviceId: string): Promise<{ userId: string } | null> {
    const { data } = await this.client.from("devices").select("user_id").eq("id", deviceId).maybeSingle();
    if (!data) return null;
    await this.client.from("devices").update({ revoked_at: new Date().toISOString() }).eq("id", deviceId);
    return { userId: String(data.user_id) };
  }

  async renameDevice(deviceId: string, userId: string, label: string): Promise<Device | null> {
    const clean = label.trim();
    if (!clean) return null;
    const { data } = await this.client
      .from("devices")
      .update({ label: clean })
      .eq("id", deviceId)
      .eq("user_id", userId)
      .is("revoked_at", null)
      .select("*")
      .maybeSingle();
    return data ? this.mapDevice(data as Record<string, unknown>) : null;
  }

  async getUserById(userId: string): Promise<User | null> {
    const [{ data }, roles] = await Promise.all([
      this.client.from("users").select("*").eq("id", userId).maybeSingle(),
      this.getRolesSafe(),
    ]);
    return data ? this.mapUser(data as Record<string, unknown>, roles) : null;
  }

  async listActiveStaff(): Promise<User[]> {
    const [{ data, error }, roles] = await Promise.all([
      this.client
        .from("users")
        .select("*")
        .eq("status", "active")
        .is("revoked_at", null)
        .order("name", { ascending: true }),
      this.getRolesSafe(),
    ]);
    if (error) throw error;
    return (data || []).map((r) => this.mapUser(r as Record<string, unknown>, roles));
  }

  async listAllStaffWithDevices(): Promise<StaffWithDevices[]> {
    const [usersRes, devicesRes, membersRes, roles] = await Promise.all([
      this.client.from("users").select("*").order("created_at", { ascending: true }),
      this.client.from("devices").select("*").order("created_at", { ascending: false }),
      this.client.from("room_members").select("room_id, user_id"),
      this.getRolesSafe(),
    ]);
    if (usersRes.error) throw usersRes.error;
    if (devicesRes.error) throw devicesRes.error;
    if (membersRes.error) throw membersRes.error;

    const users = usersRes.data || [];
    const devices = devicesRes.data || [];
    const memberships = membersRes.data || [];

    return users.map((u) => {
      const uid = String(u.id);
      return {
        ...this.mapUser(u as Record<string, unknown>, roles),
        devices: devices
          .filter((d) => String(d.user_id) === uid)
          .map((d) => this.mapDevice(d as Record<string, unknown>)),
        roomIds: memberships.filter((m) => String(m.user_id) === uid).map((m) => String(m.room_id)),
      };
    });
  }

  async revokeUser(userId: string): Promise<string[]> {
    const now = new Date().toISOString();
    const { data: activeDevices } = await this.client
      .from("devices")
      .select("id")
      .eq("user_id", userId)
      .is("revoked_at", null);

    await this.client
      .from("users")
      .update({ status: "revoked", revoked_at: now })
      .eq("id", userId);
    await this.client
      .from("devices")
      .update({ revoked_at: now })
      .eq("user_id", userId)
      .is("revoked_at", null);

    return (activeDevices || []).map((d) => String(d.id));
  }

  async setUserRole(
    userId: string,
    params: { role: Role; customRoleId: string | null }
  ): Promise<User | null> {
    let effectiveRole: Role = params.role;
    if (params.customRoleId) {
      const { data: roleRow } = await this.client
        .from("custom_roles")
        .select("base_role")
        .eq("id", params.customRoleId)
        .maybeSingle();
      if (roleRow) {
        effectiveRole = (roleRow.base_role as Role) || params.role;
      }
    }
    const { data, error } = await this.client
      .from("users")
      .update({ role: effectiveRole, custom_role_id: params.customRoleId })
      .eq("id", userId)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const roles = await this.getRolesSafe();
    return this.mapUser(data as Record<string, unknown>, roles);
  }

  async setUserPin(
    userId: string,
    pinHash: string | null
  ): Promise<{ persistedToDb: boolean }> {
    const { data, error } = await this.client
      .from("users")
      .update({ pin_hash: pinHash })
      .eq("id", userId)
      .select("id");
    if (error) {
      const msg = String(error.message || "");
      if (
        error.code === "PGRST204" ||
        error.code === "42703" ||
        msg.includes("pin_hash")
      ) {
        return { persistedToDb: false };
      }
      throw error;
    }
    return { persistedToDb: Boolean(data && data.length > 0) };
  }

  async verifyUserPin(
    userId: string,
    pinHash: string
  ): Promise<{ valid: boolean; persistedToDb: boolean }> {
    const { data, error } = await this.client
      .from("users")
      .select("pin_hash")
      .eq("id", userId)
      .eq("status", "active")
      .maybeSingle();
    if (error) {
      const msg = String(error.message || "");
      if (
        error.code === "PGRST204" ||
        error.code === "42703" ||
        msg.includes("pin_hash")
      ) {
        return { valid: false, persistedToDb: false };
      }
      return { valid: false, persistedToDb: true };
    }
    if (!data || !data.pin_hash) return { valid: false, persistedToDb: true };
    return { valid: String(data.pin_hash) === pinHash, persistedToDb: true };
  }

  async getStorageUsage(): Promise<StorageUsage> {
    let usedBytes = 0;
    try {
      const { data, error } = await this.client
        .from("items")
        .select("file_size")
        .not("file_size", "is", null);
      if (!error && data) {
        for (const row of data) {
          usedBytes += Number(row.file_size || 0);
        }
      }
    } catch {
      usedBytes = 0;
    }
    const quotaMb = Number(process.env.STORAGE_QUOTA_MB || "1024");
    const quotaBytes = Math.max(1, quotaMb * 1024 * 1024);
    const remainingBytes = Math.max(0, quotaBytes - usedBytes);
    const remainingPercent = Number(((remainingBytes / quotaBytes) * 100).toFixed(1));
    return {
      usedBytes,
      quotaBytes,
      remainingBytes,
      remainingPercent,
    };
  }

  async listRoles(): Promise<CustomRole[]> {
    const now = new Date().toISOString();
    for (const b of getBuiltinRoles(now)) {
      await this.client
        .from("custom_roles")
        .upsert(
          {
            id: b.id,
            name: b.name,
            description: b.description,
            base_role: b.baseRole,
            permissions: b.permissions,
            is_system: true,
            created_at: b.createdAt,
          },
          { onConflict: "id", ignoreDuplicates: true }
        )
        .then(undefined, () => {});
    }
    return this.getRolesSafe();
  }

  async createRole(params: {
    name: string;
    description: string;
    baseRole: Role;
    permissions: PermissionKey[];
  }): Promise<CustomRole> {
    const id = `role_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const cleanPerms =
      params.baseRole === "admin" ? [...ALL_PERMISSION_KEYS] : normalizePermissions(params.permissions);
    const { error } = await this.client.from("custom_roles").insert({
      id,
      name: params.name.trim(),
      description: params.description.trim(),
      base_role: params.baseRole,
      permissions: cleanPerms,
      is_system: false,
      created_at: now,
    });
    if (error) throw error;
    return {
      id,
      name: params.name.trim(),
      description: params.description.trim(),
      baseRole: params.baseRole,
      permissions: cleanPerms,
      isSystem: false,
      createdAt: now,
    };
  }

  async updateRole(
    roleId: string,
    params: {
      name?: string;
      description?: string;
      baseRole?: Role;
      permissions?: PermissionKey[];
    }
  ): Promise<CustomRole | null> {
    const { data: row } = await this.client
      .from("custom_roles")
      .select("*")
      .eq("id", roleId)
      .maybeSingle();
    if (!row) return null;
    const current = this.mapCustomRole(row as Record<string, unknown>);
    if (current.id === SYSTEM_ADMIN_ROLE_ID) return current;

    const nextName = current.isSystem ? current.name : params.name?.trim() || current.name;
    const nextDesc =
      params.description !== undefined ? params.description.trim() : current.description;
    const nextBaseRole = current.isSystem ? current.baseRole : params.baseRole || current.baseRole;
    const nextPerms =
      nextBaseRole === "admin"
        ? [...ALL_PERMISSION_KEYS]
        : params.permissions !== undefined
        ? normalizePermissions(params.permissions)
        : current.permissions;

    const { error } = await this.client
      .from("custom_roles")
      .update({
        name: nextName,
        description: nextDesc,
        base_role: nextBaseRole,
        permissions: nextPerms,
      })
      .eq("id", roleId);
    if (error) throw error;

    if (!current.isSystem && params.baseRole && params.baseRole !== current.baseRole) {
      await this.client
        .from("users")
        .update({ role: nextBaseRole })
        .eq("custom_role_id", roleId);
    }

    return {
      ...current,
      name: nextName,
      description: nextDesc,
      baseRole: nextBaseRole,
      permissions: nextPerms,
    };
  }

  async deleteRole(roleId: string): Promise<boolean> {
    const { data: row } = await this.client
      .from("custom_roles")
      .select("is_system")
      .eq("id", roleId)
      .maybeSingle();
    if (!row || row.is_system) return false;

    await this.client
      .from("users")
      .update({ role: "staff", custom_role_id: null })
      .eq("custom_role_id", roleId);
    await this.client
      .from("invites")
      .update({ role: "staff", custom_role_id: null })
      .eq("custom_role_id", roleId);
    const { data } = await this.client
      .from("custom_roles")
      .delete()
      .eq("id", roleId)
      .eq("is_system", false)
      .select("id");
    return Boolean(data && data.length > 0);
  }

  async listRoomsForUser(userId: string, role: Role): Promise<Room[]> {
    if (role === "admin") {
      const { data, error } = await this.client
        .from("rooms")
        .select("*")
        .order("is_default", { ascending: false })
        .order("name", { ascending: true });
      if (error) throw error;
      return (data || []).map((r) => this.mapRoom(r as Record<string, unknown>));
    }
    const { data: memberships, error: mErr } = await this.client
      .from("room_members")
      .select("room_id")
      .eq("user_id", userId);
    if (mErr) throw mErr;
    const roomIds = (memberships || []).map((m) => String(m.room_id));
    if (roomIds.length === 0) return [];
    const { data, error } = await this.client
      .from("rooms")
      .select("*")
      .in("id", roomIds)
      .order("is_default", { ascending: false })
      .order("name", { ascending: true });
    if (error) throw error;
    return (data || []).map((r) => this.mapRoom(r as Record<string, unknown>));
  }

  async listAllRooms(): Promise<Array<Room & { memberIds: string[] }>> {
    const [roomsRes, memRes] = await Promise.all([
      this.client
        .from("rooms")
        .select("*")
        .order("is_default", { ascending: false })
        .order("name", { ascending: true }),
      this.client.from("room_members").select("room_id, user_id"),
    ]);
    if (roomsRes.error) throw roomsRes.error;
    if (memRes.error) throw memRes.error;

    const memberships = memRes.data || [];
    return (roomsRes.data || []).map((r) => {
      const room = this.mapRoom(r as Record<string, unknown>);
      return {
        ...room,
        memberIds: memberships.filter((m) => String(m.room_id) === room.id).map((m) => String(m.user_id)),
      };
    });
  }

  async createRoom(params: {
    name: string;
    description: string;
    createdBy: string;
    memberIds?: string[];
  }): Promise<Room> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const baseSlug = slugify(params.name);
    let slug = baseSlug;
    let suffix = 2;
    while (true) {
      const { data } = await this.client.from("rooms").select("id").eq("slug", slug).maybeSingle();
      if (!data) break;
      slug = `${baseSlug}-${suffix++}`;
    }

    const { error } = await this.client.from("rooms").insert({
      id,
      name: params.name.trim(),
      slug,
      description: params.description.trim(),
      is_default: false,
      created_by: params.createdBy,
      created_at: now,
    });
    if (error) throw error;

    const uniqueMembers = Array.from(new Set([params.createdBy, ...(params.memberIds || [])]));
    await this.client
      .from("room_members")
      .upsert(uniqueMembers.map((uid) => ({ room_id: id, user_id: uid, added_at: now })));

    return {
      id,
      name: params.name.trim(),
      slug,
      description: params.description.trim(),
      isDefault: false,
      createdBy: params.createdBy,
      createdAt: now,
    };
  }

  async setRoomMembers(roomId: string, userIds: string[]): Promise<void> {
    const now = new Date().toISOString();
    await this.client.from("room_members").delete().eq("room_id", roomId);
    const unique = Array.from(new Set(userIds));
    if (unique.length > 0) {
      await this.client
        .from("room_members")
        .insert(unique.map((uid) => ({ room_id: roomId, user_id: uid, added_at: now })));
    }
  }

  async deleteRoom(roomId: string): Promise<boolean> {
    const { data: room } = await this.client.from("rooms").select("id").eq("id", roomId).maybeSingle();
    if (!room) return false;

    const { data: itemFiles } = await this.client
      .from("items")
      .select("storage_key")
      .eq("scope_type", "room")
      .eq("scope_id", roomId)
      .not("storage_key", "is", null);

    await this.client.from("items").delete().eq("scope_type", "room").eq("scope_id", roomId);
    await this.client.from("room_members").delete().eq("room_id", roomId);
    const { data: deleted } = await this.client.from("rooms").delete().eq("id", roomId).select("id");

    const keys = (itemFiles || [])
      .map((r) => (r.storage_key ? String(r.storage_key) : ""))
      .filter(Boolean);
    if (keys.length > 0) {
      await this.client.storage.from(this.bucket).remove(keys).catch(() => {});
    }
    return Boolean(deleted && deleted.length > 0);
  }

  async canAccessScope(
    userId: string,
    role: Role,
    scopeType: ScopeType,
    scopeId: string
  ): Promise<boolean> {
    if (scopeType === "personal") return scopeId === userId;
    if (scopeType === "room") {
      const { data: room } = await this.client.from("rooms").select("id").eq("id", scopeId).maybeSingle();
      if (!room) return false;
      if (role === "admin") return true;
      const { data: member } = await this.client
        .from("room_members")
        .select("room_id")
        .eq("room_id", scopeId)
        .eq("user_id", userId)
        .maybeSingle();
      return Boolean(member);
    }
    if (scopeType === "dm") {
      const parts = scopeId.split("__");
      if (parts.length !== 2 || !parts.includes(userId)) return false;
      const otherId = parts[0] === userId ? parts[1] : parts[0];
      const { data: other } = await this.client
        .from("users")
        .select("id")
        .eq("id", otherId)
        .eq("status", "active")
        .maybeSingle();
      return Boolean(other);
    }
    return false;
  }

  async createInvite(params: CreateInviteParams): Promise<Invite> {
    const id = crypto.randomUUID();
    const code = params.kind === "link_device" ? generateShortCode() : generateSecureCode(9);
    const now = new Date();
    const expiresAt =
      params.expiresInHours && params.expiresInHours > 0
        ? new Date(now.getTime() + params.expiresInHours * 3600 * 1000).toISOString()
        : null;

    const baseInsert = {
      id,
      code,
      kind: params.kind,
      label: params.label.trim(),
      role: params.role,
      target_user_id: params.targetUserId || null,
      room_ids: params.roomIds || [],
      max_uses: params.maxUses,
      use_count: 0,
      expires_at: expiresAt,
      created_by: params.createdBy,
      created_at: now.toISOString(),
    };

    let { error } = await this.client.from("invites").insert({
      ...baseInsert,
      ...(params.customRoleId ? { custom_role_id: params.customRoleId } : {}),
    });

    if (
      error &&
      (error.code === "PGRST204" ||
        error.code === "42703" ||
        error.code === "23503" ||
        String(error.message || "").includes("custom_role_id"))
    ) {
      const retry = await this.client.from("invites").insert(baseInsert);
      error = retry.error;
    }
    if (error) throw error;

    return {
      id,
      code,
      kind: params.kind,
      label: params.label.trim(),
      role: params.role,
      customRoleId: params.customRoleId || null,
      targetUserId: params.targetUserId || null,
      roomIds: params.roomIds || [],
      maxUses: params.maxUses,
      useCount: 0,
      expiresAt,
      revokedAt: null,
      createdBy: params.createdBy,
      createdAt: now.toISOString(),
    };
  }

  async listInvites(): Promise<Invite[]> {
    const { data, error } = await this.client
      .from("invites")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data || []).map((r) => this.mapInvite(r as Record<string, unknown>));
  }

  async revokeInvite(inviteId: string): Promise<boolean> {
    const { data } = await this.client
      .from("invites")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", inviteId)
      .is("revoked_at", null)
      .select("id");
    return Boolean(data && data.length > 0);
  }

  async getInvitePreview(code: string): Promise<{
    valid: boolean;
    reason?: string;
    invite?: Invite;
    targetUserName?: string;
    schoolName?: string;
    roomNames?: string[];
  }> {
    const { data: row } = await this.client.from("invites").select("*").eq("code", code.trim()).maybeSingle();
    const workspace = await this.getWorkspace();
    if (!row) return { valid: false, reason: "Invite code not found." };
    const invite = this.mapInvite(row as Record<string, unknown>);
    if (invite.revokedAt) return { valid: false, reason: "This invite link has been revoked by an admin." };
    if (invite.expiresAt && new Date(invite.expiresAt).getTime() < Date.now()) {
      return { valid: false, reason: "This invite link has expired." };
    }
    if (invite.maxUses !== null && invite.useCount >= invite.maxUses) {
      return { valid: false, reason: "This invite link has reached its usage limit." };
    }

    let targetUserName: string | undefined;
    if (invite.kind === "link_device" && invite.targetUserId) {
      const targetUser = await this.getUserById(invite.targetUserId);
      if (!targetUser || targetUser.status !== "active") {
        return { valid: false, reason: "This user account has been removed by an admin." };
      }
      targetUserName = targetUser.name;
    }

    const roomNames: string[] = [];
    if (invite.roomIds.length > 0) {
      const { data: rooms } = await this.client.from("rooms").select("id, name").in("id", invite.roomIds);
      for (const r of rooms || []) roomNames.push(String(r.name));
    }

    return {
      valid: true,
      invite,
      targetUserName,
      schoolName: workspace?.schoolName || "Ninety7 Connect",
      roomNames,
    };
  }

  async redeemInvite(
    params: RedeemInviteParams
  ): Promise<{ ok: true; user: User; device: Device; rawToken: string } | { ok: false; error: string }> {
    const preview = await this.getInvitePreview(params.code);
    if (!preview.valid || !preview.invite) {
      return { ok: false, error: preview.reason || "Invalid invite" };
    }
    const invite = preview.invite;
    const now = new Date().toISOString();

    let user: User;
    if (invite.kind === "link_device") {
      if (!invite.targetUserId) return { ok: false, error: "Invalid device pairing invite." };
      const existing = await this.getUserById(invite.targetUserId);
      if (!existing || existing.status !== "active") {
        return { ok: false, error: "Account is no longer active." };
      }
      user = existing;
    } else {
      const cleanName = (params.name || "").trim();
      if (!cleanName) return { ok: false, error: "Please enter your name." };
      const userId = crypto.randomUUID();
      const cleanTitle = (params.title || "").trim() || "Office Staff";
      const baseUserInsert = {
        id: userId,
        name: cleanName,
        role: invite.role,
        title: cleanTitle,
        status: "active",
        created_at: now,
      };
      let { error: uErr } = await this.client.from("users").insert({
        ...baseUserInsert,
        ...(invite.customRoleId ? { custom_role_id: invite.customRoleId } : {}),
      });
      if (
        uErr &&
        (uErr.code === "PGRST204" ||
          uErr.code === "42703" ||
          uErr.code === "23503" ||
          String(uErr.message || "").includes("custom_role_id"))
      ) {
        const retry = await this.client.from("users").insert(baseUserInsert);
        uErr = retry.error;
      }
      if (uErr) throw uErr;

      const { data: defaultRooms } = await this.client.from("rooms").select("id").eq("is_default", true);
      const roomIds = Array.from(new Set([...invite.roomIds, ...(defaultRooms || []).map((r) => String(r.id))]));
      if (roomIds.length > 0) {
        await this.client
          .from("room_members")
          .upsert(roomIds.map((rid) => ({ room_id: rid, user_id: userId, added_at: now })));
      }
      const roles = await this.getRolesSafe();
      const roleMeta = resolveUserRoleMeta(invite.role, invite.customRoleId, roles);
      user = {
        id: userId,
        name: cleanName,
        role: invite.role,
        customRoleId: invite.customRoleId,
        roleName: roleMeta.roleName,
        permissions: roleMeta.permissions,
        title: cleanTitle,
        status: "active",
        createdAt: now,
        revokedAt: null,
      };
    }

    const deviceId = crypto.randomUUID();
    const rawToken = generateSecureCode(32);
    const tokenHash = sha256(rawToken);
    const cleanDeviceLabel = params.deviceLabel.trim() || `${params.platform} Device`;

    const { error: dErr } = await this.client.from("devices").insert({
      id: deviceId,
      user_id: user.id,
      label: cleanDeviceLabel,
      platform: params.platform,
      token_hash: tokenHash,
      last_seen_at: now,
      created_at: now,
    });
    if (dErr) throw dErr;

    await this.client
      .from("invites")
      .update({ use_count: invite.useCount + 1 })
      .eq("id", invite.id);

    return {
      ok: true,
      user,
      device: {
        id: deviceId,
        userId: user.id,
        label: cleanDeviceLabel,
        platform: params.platform,
        lastSeenAt: now,
        createdAt: now,
        revokedAt: null,
      },
      rawToken,
    };
  }

  private async getReactionsMapSafe(itemIds: string[]): Promise<Map<string, ItemReactionSummary[]>> {
    const map = new Map<string, ItemReactionSummary[]>();
    if (itemIds.length === 0) return map;

    try {
      const { data, error } = await this.client
        .from("item_reactions")
        .select("item_id, user_id, reaction, user:users!user_id(name)")
        .in("item_id", itemIds)
        .order("created_at", { ascending: true });

      if (error || !data) return map;

      for (const row of data) {
        const r = row as Record<string, unknown>;
        const itemId = String(r.item_id);
        const reaction = String(r.reaction);
        const userId = String(r.user_id);
        const u = (r.user as Record<string, unknown> | null) || {};
        const userName = String(u.name || "Staff");

        let list = map.get(itemId);
        if (!list) {
          list = [];
          map.set(itemId, list);
        }
        let group = list.find((g) => g.reaction === reaction);
        if (!group) {
          group = { reaction, count: 0, userIds: [], userNames: [] };
          list.push(group);
        }
        group.count += 1;
        group.userIds.push(userId);
        group.userNames.push(userName);
      }
    } catch {
      // Gracefully ignore if item_reactions table is not yet migrated
    }

    return map;
  }

  async listItems(params: {
    scopeType: ScopeType;
    scopeId: string;
    itemType?: ItemType | "all";
    query?: string;
    limit?: number;
  }): Promise<ItemWithSender[]> {
    let q = this.client
      .from("items")
      .select("*, sender:users!sender_user_id(name, title), device:devices!sender_device_id(label)")
      .eq("scope_type", params.scopeType)
      .eq("scope_id", params.scopeId)
      .order("created_at", { ascending: false })
      .limit(Math.min(Math.max(params.limit || 100, 1), 300));

    if (params.itemType && params.itemType !== "all") {
      q = q.eq("item_type", params.itemType);
    }

    const { data, error } = await q;
    if (error) throw error;

    const itemIds = (data || []).map((r) => String((r as Record<string, unknown>).id));
    const reactionsMap = await this.getReactionsMapSafe(itemIds);

    const mapped: ItemWithSender[] = (data || []).map((row) => {
      const r = row as Record<string, unknown>;
      const sender = (r.sender as Record<string, unknown> | null) || {};
      const device = (r.device as Record<string, unknown> | null) || {};
      const id = String(r.id);
      return {
        id,
        scopeType: r.scope_type as ScopeType,
        scopeId: String(r.scope_id),
        senderUserId: String(r.sender_user_id),
        senderDeviceId: r.sender_device_id ? String(r.sender_device_id) : null,
        itemType: r.item_type as ItemType,
        textContent: r.text_content ? String(r.text_content) : null,
        fileName: r.file_name ? String(r.file_name) : null,
        fileSize: r.file_size === null || r.file_size === undefined ? null : Number(r.file_size),
        mimeType: r.mime_type ? String(r.mime_type) : null,
        storageKey: r.storage_key ? String(r.storage_key) : null,
        createdAt: String(r.created_at),
        senderName: String(sender.name || "Staff"),
        senderTitle: String(sender.title || "Office Staff"),
        senderDeviceLabel: device.label ? String(device.label) : null,
        reactions: reactionsMap.get(id) || [],
      };
    });

    if (params.query && params.query.trim()) {
      const needle = params.query.trim().toLowerCase();
      return mapped.filter(
        (item) =>
          (item.textContent && item.textContent.toLowerCase().includes(needle)) ||
          (item.fileName && item.fileName.toLowerCase().includes(needle)) ||
          item.senderName.toLowerCase().includes(needle)
      );
    }

    return mapped;
  }

  async getItemById(itemId: string): Promise<ItemWithSender | null> {
    const { data, error } = await this.client
      .from("items")
      .select("*, sender:users!sender_user_id(name, title), device:devices!sender_device_id(label)")
      .eq("id", itemId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const r = data as Record<string, unknown>;
    const sender = (r.sender as Record<string, unknown> | null) || {};
    const device = (r.device as Record<string, unknown> | null) || {};
    const reactionsMap = await this.getReactionsMapSafe([itemId]);
    return {
      id: String(r.id),
      scopeType: r.scope_type as ScopeType,
      scopeId: String(r.scope_id),
      senderUserId: String(r.sender_user_id),
      senderDeviceId: r.sender_device_id ? String(r.sender_device_id) : null,
      itemType: r.item_type as ItemType,
      textContent: r.text_content ? String(r.text_content) : null,
      fileName: r.file_name ? String(r.file_name) : null,
      fileSize: r.file_size === null || r.file_size === undefined ? null : Number(r.file_size),
      mimeType: r.mime_type ? String(r.mime_type) : null,
      storageKey: r.storage_key ? String(r.storage_key) : null,
      createdAt: String(r.created_at),
      senderName: String(sender.name || "Staff"),
      senderTitle: String(sender.title || "Office Staff"),
      senderDeviceLabel: device.label ? String(device.label) : null,
      reactions: reactionsMap.get(itemId) || [],
    };
  }

  async createItem(params: CreateItemParams): Promise<ItemWithSender> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const { error } = await this.client.from("items").insert({
      id,
      scope_type: params.scopeType,
      scope_id: params.scopeId,
      sender_user_id: params.senderUserId,
      sender_device_id: params.senderDeviceId,
      item_type: params.itemType,
      text_content: params.textContent || null,
      file_name: params.fileName || null,
      file_size: params.fileSize ?? null,
      mime_type: params.mimeType || null,
      storage_key: params.storageKey || null,
      created_at: now,
    });
    if (error) throw error;
    const created = await this.getItemById(id);
    if (!created) throw new Error("Failed to read created item");
    return created;
  }

  async deleteItem(itemId: string): Promise<Item | null> {
    const existing = await this.getItemById(itemId);
    if (!existing) return null;
    const { error } = await this.client.from("items").delete().eq("id", itemId);
    if (error) throw error;
    return existing;
  }

  async toggleReaction(params: {
    itemId: string;
    userId: string;
    reaction: string;
  }): Promise<ItemReactionSummary[]> {
    const { data: existing } = await this.client
      .from("item_reactions")
      .select("item_id")
      .eq("item_id", params.itemId)
      .eq("user_id", params.userId)
      .eq("reaction", params.reaction)
      .maybeSingle();

    if (existing) {
      await this.client
        .from("item_reactions")
        .delete()
        .eq("item_id", params.itemId)
        .eq("user_id", params.userId)
        .eq("reaction", params.reaction);
    } else {
      const { error } = await this.client.from("item_reactions").insert({
        item_id: params.itemId,
        user_id: params.userId,
        reaction: params.reaction,
        created_at: new Date().toISOString(),
      });
      if (error) throw error;
    }

    const reactionsMap = await this.getReactionsMapSafe([params.itemId]);
    return reactionsMap.get(params.itemId) || [];
  }

  async createUploadTarget(params: {
    fileName: string;
    mimeType: string;
    scopeType: ScopeType;
    scopeId: string;
  }): Promise<{ mode: "signed_supabase"; storageKey: string; uploadUrl: string }> {
    const safeName = sanitizeFileName(params.fileName);
    const storageKey = `${params.scopeType}/${params.scopeId}/${crypto.randomUUID()}-${safeName}`;
    const { data, error } = await this.client.storage.from(this.bucket).createSignedUploadUrl(storageKey);
    if (error || !data) throw error || new Error("Failed to create signed upload URL");
    return {
      mode: "signed_supabase",
      storageKey,
      uploadUrl: data.signedUrl,
    };
  }

  async writeFileBytes(storageKey: string, bytes: Buffer, mimeType: string): Promise<void> {
    const { error } = await this.client.storage.from(this.bucket).upload(storageKey, bytes, {
      contentType: mimeType || "application/octet-stream",
      upsert: false,
    });
    if (error) throw error;
  }

  async getFileReadTarget(
    storageKey: string
  ): Promise<{ mode: "signed_url"; url: string }> {
    const { data, error } = await this.client.storage.from(this.bucket).createSignedUrl(storageKey, 3600);
    if (error || !data) throw error || new Error("Failed to create signed URL");
    return {
      mode: "signed_url",
      url: data.signedUrl,
    };
  }

  async deleteStoredFile(storageKey: string): Promise<void> {
    await this.client.storage.from(this.bucket).remove([storageKey]).catch(() => {});
  }
}
