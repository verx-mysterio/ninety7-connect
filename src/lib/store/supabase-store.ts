import crypto from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { PermissionKey } from "@/lib/permissions";
import { ALL_PERMISSION_KEYS, normalizePermissions } from "@/lib/permissions";
import type {
  ActionFormStatus,
  ActionFormType,
  AuditLogEntry,
  CustomRole,
  Device,
  Invite,
  Item,
  ItemAck,
  ItemReactionSummary,
  ItemReceipt,
  ItemType,
  ItemWithSender,
  PollData,
  PushSubscriptionRecord,
  ReplyPreview,
  Role,
  Room,
  ScopeType,
  ShareLinkRecord,
  StaffWithDevices,
  StorageUsage,
  TaskStatus,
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
  canonicalDmScopeId,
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
  private rolesCache: { value: CustomRole[]; expiresAt: number } | null = null;
  private workspaceCache: { value: Workspace | null; expiresAt: number } | null = null;
  private storageCache: { value: StorageUsage; expiresAt: number } | null = null;

  constructor(url: string, serviceRoleKey: string, bucket = "ninety7-files") {
    this.client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    this.bucket = bucket;
  }

  private invalidateRolesCache() {
    this.rolesCache = null;
  }

  private invalidateStorageCache() {
    this.storageCache = null;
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
    if (this.rolesCache && this.rolesCache.expiresAt > Date.now()) {
      return this.rolesCache.value;
    }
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
      this.rolesCache = { value: merged, expiresAt: Date.now() + 30_000 };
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
      autoExpireDays:
        row.auto_expire_days === null || row.auto_expire_days === undefined
          ? null
          : Number(row.auto_expire_days),
      announcementOnly: Boolean(row.announcement_only),
      encrypted: Boolean(row.encrypted),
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
    if (this.workspaceCache && this.workspaceCache.expiresAt > Date.now()) {
      return this.workspaceCache.value;
    }
    const { data, error } = await this.client
      .from("workspaces")
      .select("id, school_name, created_at")
      .eq("id", "default")
      .maybeSingle();
    if (error) throw error;
    const val = data
      ? {
          id: String(data.id),
          schoolName: String(data.school_name),
          createdAt: String(data.created_at),
        }
      : null;
    if (val) {
      this.workspaceCache = { value: val, expiresAt: Date.now() + 30_000 };
    }
    return val;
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
        autoExpireDays: null,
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

  async listActiveStaff(): Promise<Array<User & { lastSeenAt?: string | null }>> {
    const [{ data, error }, { data: devs }, roles] = await Promise.all([
      this.client
        .from("users")
        .select("*")
        .eq("status", "active")
        .is("revoked_at", null)
        .order("name", { ascending: true }),
      this.client
        .from("devices")
        .select("user_id, last_seen_at")
        .is("revoked_at", null)
        .order("last_seen_at", { ascending: false }),
      this.getRolesSafe(),
    ]);
    if (error) throw error;
    const lastSeenByUser = new Map<string, string>();
    for (const d of devs || []) {
      const uid = String(d.user_id);
      if (!lastSeenByUser.has(uid) && d.last_seen_at) {
        lastSeenByUser.set(uid, String(d.last_seen_at));
      }
    }
    return (data || []).map((r) => {
      const user = this.mapUser(r as Record<string, unknown>, roles);
      return {
        ...user,
        lastSeenAt: lastSeenByUser.get(user.id) || null,
      };
    });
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
    if (this.storageCache && this.storageCache.expiresAt > Date.now()) {
      return this.storageCache.value;
    }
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
    const usage = {
      usedBytes,
      quotaBytes,
      remainingBytes,
      remainingPercent,
    };
    this.storageCache = { value: usage, expiresAt: Date.now() + 15_000 };
    return usage;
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
    this.invalidateRolesCache();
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

  async getRoomById(roomId: string): Promise<Room | null> {
    const { data, error } = await this.client
      .from("rooms")
      .select("*")
      .eq("id", roomId)
      .maybeSingle();
    if (error || !data) return null;
    return this.mapRoom(data as Record<string, unknown>);
  }

  async createRoom(params: {
    name: string;
    description: string;
    createdBy: string;
    memberIds?: string[];
    autoExpireDays?: number | null;
    announcementOnly?: boolean;
    encrypted?: boolean;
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

    const autoExpireDays =
      params.autoExpireDays && params.autoExpireDays > 0 ? Math.floor(params.autoExpireDays) : null;
    const announcementOnly = Boolean(params.announcementOnly);
    const encrypted = Boolean(params.encrypted);

    const baseRoom = {
      id,
      name: params.name.trim(),
      slug,
      description: params.description.trim(),
      is_default: false,
      created_by: params.createdBy,
      created_at: now,
    };

    let { error } = await this.client.from("rooms").insert({
      ...baseRoom,
      ...(autoExpireDays ? { auto_expire_days: autoExpireDays } : {}),
      ...(announcementOnly ? { announcement_only: true } : {}),
      ...(encrypted ? { encrypted: true } : {}),
    });
    if (
      error &&
      (String(error.message || "").includes("auto_expire_days") ||
        String(error.message || "").includes("announcement_only") ||
        String(error.message || "").includes("encrypted"))
    ) {
      const retry = await this.client.from("rooms").insert(baseRoom);
      error = retry.error;
    }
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
      autoExpireDays,
      announcementOnly,
      encrypted,
      createdBy: params.createdBy,
      createdAt: now,
    };
  }

  async setRoomAutoExpire(roomId: string, autoExpireDays: number | null): Promise<void> {
    const days = autoExpireDays && autoExpireDays > 0 ? Math.floor(autoExpireDays) : null;
    await this.client
      .from("rooms")
      .update({ auto_expire_days: days })
      .eq("id", roomId)
      .then(undefined, () => {});
  }

  async setRoomAnnouncementOnly(roomId: string, announcementOnly: boolean): Promise<void> {
    await this.client
      .from("rooms")
      .update({ announcement_only: announcementOnly })
      .eq("id", roomId)
      .then(undefined, () => {});
  }

  async setRoomEncrypted(roomId: string, encrypted: boolean): Promise<void> {
    await this.client
      .from("rooms")
      .update({ encrypted })
      .eq("id", roomId)
      .then(undefined, () => {});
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

  private async getReceiptsMapSafe(itemIds: string[]): Promise<Map<string, ItemReceipt[]>> {
    const map = new Map<string, ItemReceipt[]>();
    if (itemIds.length === 0) return map;
    try {
      const { data, error } = await this.client
        .from("item_receipts")
        .select("item_id, user_id, seen_at, downloaded_at, user:users!user_id(name)")
        .in("item_id", itemIds)
        .order("seen_at", { ascending: true });
      if (error || !data) return map;
      for (const row of data) {
        const r = row as Record<string, unknown>;
        const itemId = String(r.item_id);
        const u = (r.user as Record<string, unknown> | null) || {};
        let list = map.get(itemId);
        if (!list) {
          list = [];
          map.set(itemId, list);
        }
        list.push({
          userId: String(r.user_id),
          userName: String(u.name || "Staff"),
          seenAt: String(r.seen_at),
          downloadedAt: r.downloaded_at ? String(r.downloaded_at) : null,
        });
      }
    } catch {
      // Ignore if not migrated yet
    }
    return map;
  }

  private async getReplyPreviewsMapSafe(replyIds: string[]): Promise<Map<string, ReplyPreview>> {
    const map = new Map<string, ReplyPreview>();
    const cleanIds = Array.from(new Set(replyIds.filter(Boolean)));
    if (cleanIds.length === 0) return map;
    try {
      const { data, error } = await this.client
        .from("items")
        .select("id, item_type, text_content, file_name, sender:users!sender_user_id(name)")
        .in("id", cleanIds);
      if (error || !data) return map;
      for (const row of data) {
        const r = row as Record<string, unknown>;
        const sender = (r.sender as Record<string, unknown> | null) || {};
        const preview = r.text_content
          ? String(r.text_content).slice(0, 90)
          : r.file_name
          ? String(r.file_name)
          : String(r.item_type);
        map.set(String(r.id), {
          id: String(r.id),
          senderName: String(sender.name || "Staff"),
          itemType: r.item_type as ItemType,
          preview,
        });
      }
    } catch {
      // Ignore
    }
    return map;
  }

  private async getAcksMapSafe(itemIds: string[]): Promise<Map<string, ItemAck[]>> {
    const map = new Map<string, ItemAck[]>();
    if (itemIds.length === 0) return map;
    try {
      const { data, error } = await this.client
        .from("item_acks")
        .select("item_id, user_id, acked_at, user:users!user_id(name)")
        .in("item_id", itemIds)
        .order("acked_at", { ascending: true });
      if (error || !data) return map;
      for (const row of data) {
        const r = row as Record<string, unknown>;
        const itemId = String(r.item_id);
        const u = (r.user as Record<string, unknown> | null) || {};
        let list = map.get(itemId);
        if (!list) {
          list = [];
          map.set(itemId, list);
        }
        list.push({
          userId: String(r.user_id),
          userName: String(u.name || "Staff"),
          ackedAt: String(r.acked_at),
        });
      }
    } catch {
      // Gracefully ignore before migration
    }
    return map;
  }

  private async getPollVotesMapSafe(
    itemIds: string[]
  ): Promise<Map<string, Map<string, Array<{ userId: string; userName: string }>>>> {
    const map = new Map<string, Map<string, Array<{ userId: string; userName: string }>>>();
    if (itemIds.length === 0) return map;
    try {
      const { data, error } = await this.client
        .from("poll_votes")
        .select("item_id, option_id, user_id, user:users!user_id(name)")
        .in("item_id", itemIds)
        .order("created_at", { ascending: true });
      if (error || !data) return map;
      for (const row of data) {
        const r = row as Record<string, unknown>;
        const itemId = String(r.item_id);
        const optId = String(r.option_id);
        const u = (r.user as Record<string, unknown> | null) || {};
        let optMap = map.get(itemId);
        if (!optMap) {
          optMap = new Map();
          map.set(itemId, optMap);
        }
        let voters = optMap.get(optId);
        if (!voters) {
          voters = [];
          optMap.set(optId, voters);
        }
        voters.push({ userId: String(r.user_id), userName: String(u.name || "Staff") });
      }
    } catch {
      // Gracefully ignore before migration
    }
    return map;
  }

  private async getStarredSetSafe(itemIds: string[], requesterUserId?: string): Promise<Set<string>> {
    const set = new Set<string>();
    if (!requesterUserId || itemIds.length === 0) return set;
    try {
      const { data, error } = await this.client
        .from("item_stars")
        .select("item_id")
        .eq("user_id", requesterUserId)
        .in("item_id", itemIds);
      if (!error && data) {
        for (const r of data) {
          set.add(String(r.item_id));
        }
      }
    } catch {
      // Ignore
    }
    return set;
  }

  private async getHiddenSetSafe(itemIds: string[], requesterUserId?: string): Promise<Set<string>> {
    const set = new Set<string>();
    if (!requesterUserId || itemIds.length === 0) return set;
    try {
      const { data, error } = await this.client
        .from("item_hides")
        .select("item_id")
        .eq("user_id", requesterUserId)
        .in("item_id", itemIds);
      if (!error && data) {
        for (const r of data) {
          set.add(String(r.item_id));
        }
      }
    } catch {
      // Gracefully ignore before migration
    }
    return set;
  }

  private async getUserNamesMapSafe(userIds: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) return map;
    try {
      const { data, error } = await this.client
        .from("users")
        .select("id, name")
        .in("id", unique);
      if (!error && data) {
        for (const row of data) {
          map.set(String(row.id), String(row.name || "Staff"));
        }
      }
    } catch {
      // Ignore
    }
    return map;
  }

  private mapSupabaseItemRow(
    r: Record<string, unknown>,
    roles: CustomRole[],
    reactionsMap: Map<string, ItemReactionSummary[]>,
    receiptsMap: Map<string, ItemReceipt[]>,
    replyMap: Map<string, ReplyPreview>,
    acksMap?: Map<string, ItemAck[]>,
    pollVotesMap?: Map<string, Map<string, Array<{ userId: string; userName: string }>>>,
    starredSet?: Set<string>,
    userNamesMap?: Map<string, string>
  ): ItemWithSender {
    const sender = (r.sender as Record<string, unknown> | null) || {};
    const device = (r.device as Record<string, unknown> | null) || {};
    const id = String(r.id);
    const senderRole = (sender.role as Role) || "staff";
    const senderCustomRoleId = sender.custom_role_id ? String(sender.custom_role_id) : null;
    const roleMeta = resolveUserRoleMeta(senderRole, senderCustomRoleId, roles);
    const replyId = r.reply_to_item_id ? String(r.reply_to_item_id) : null;

    let poll: PollData | null = null;
    if (r.poll_data) {
      try {
        const parsed =
          typeof r.poll_data === "string"
            ? (JSON.parse(r.poll_data) as {
                question: string;
                options: Array<{ id: string; text: string }>;
              })
            : (r.poll_data as { question: string; options: Array<{ id: string; text: string }> });
        if (parsed && Array.isArray(parsed.options)) {
          const votesForItem = pollVotesMap?.get(id);
          poll = {
            question: String(parsed.question),
            options: parsed.options.map((opt) => {
              const voters = votesForItem?.get(opt.id) || [];
              return {
                id: String(opt.id),
                text: String(opt.text),
                voterIds: voters.map((v) => v.userId),
                voterNames: voters.map((v) => v.userName),
              };
            }),
          };
        }
      } catch {
        poll = null;
      }
    }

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
      fileHash: r.file_hash ? String(r.file_hash) : null,
      pinnedAt: r.pinned_at ? String(r.pinned_at) : null,
      pinnedBy: r.pinned_by ? String(r.pinned_by) : null,
      replyToItemId: replyId,
      forwardedFromName: r.forwarded_from_name ? String(r.forwarded_from_name) : null,
      allowAck: Boolean(r.allow_ack),
      poll,
      editedAt: r.edited_at ? String(r.edited_at) : null,
      scheduledFor: r.scheduled_for ? String(r.scheduled_for) : null,
      taskAssigneeId: r.task_assignee_id ? String(r.task_assignee_id) : null,
      taskAssigneeName: r.task_assignee_id
        ? userNamesMap?.get(String(r.task_assignee_id)) || null
        : null,
      taskStatus: (r.task_status as TaskStatus) || null,
      taskDueAt: r.task_due_at ? String(r.task_due_at) : null,
      approvedBy: r.approved_by ? String(r.approved_by) : null,
      approvedByName: r.approved_by
        ? userNamesMap?.get(String(r.approved_by)) || null
        : null,
      approvedAt: r.approved_at ? String(r.approved_at) : null,
      extractedText: r.extracted_text ? String(r.extracted_text) : null,
      viewOnce: Boolean(r.view_once),
      viewOnceOpenedBy: Array.isArray(r.view_once_opened_by)
        ? r.view_once_opened_by.map(String)
        : [],
      formType: (r.form_type as ActionFormType | null) || null,
      formStatus: (r.form_status as ActionFormStatus | null) || null,
      formData:
        r.form_data && typeof r.form_data === "object"
          ? (r.form_data as Record<string, string>)
          : null,
      formDecidedBy: r.form_decided_by ? String(r.form_decided_by) : null,
      formDecidedByName: r.form_decided_by
        ? userNamesMap?.get(String(r.form_decided_by)) || null
        : null,
      isEncrypted: Boolean(r.is_encrypted),
      createdAt: String(r.created_at),
      senderName: String(sender.name || "Staff"),
      senderTitle: String(sender.title || "Office Staff"),
      senderRole,
      senderRoleName: roleMeta.roleName,
      senderDeviceLabel: device.label ? String(device.label) : null,
      reactions: reactionsMap.get(id) || [],
      receipts: receiptsMap.get(id) || [],
      replyTo: replyId ? replyMap.get(replyId) || null : null,
      acks: acksMap?.get(id) || [],
      starredByMe: starredSet?.has(id) || false,
    };
  }

  private async hydrateSupabaseRows(
    rows: Array<Record<string, unknown>>,
    requesterUserId?: string,
    filterVisibility = false
  ): Promise<ItemWithSender[]> {
    if (rows.length === 0) return [];
    const nowMs = Date.now();
    let visibleRows = rows;
    if (filterVisibility) {
      const hiddenSet = await this.getHiddenSetSafe(
        rows.map((r) => String(r.id)),
        requesterUserId
      );
      visibleRows = rows.filter((r) => {
        if (hiddenSet.has(String(r.id))) return false;
        if (r.scheduled_for) {
          const schedMs = new Date(String(r.scheduled_for)).getTime();
          if (Number.isFinite(schedMs) && schedMs > nowMs) {
            if (!requesterUserId || String(r.sender_user_id) !== requesterUserId) {
              return false;
            }
          }
        }
        return true;
      });
    }
    if (visibleRows.length === 0) return [];

    const itemIds = visibleRows.map((r) => String(r.id));
    const replyIds = visibleRows.map((r) => (r.reply_to_item_id ? String(r.reply_to_item_id) : ""));
    const extraUserIds = visibleRows.flatMap((r) => [
      r.task_assignee_id ? String(r.task_assignee_id) : "",
      r.approved_by ? String(r.approved_by) : "",
      r.form_decided_by ? String(r.form_decided_by) : "",
    ]);

    const [
      reactionsMap,
      receiptsMap,
      replyMap,
      roles,
      acksMap,
      pollVotesMap,
      starredSet,
      userNamesMap,
    ] = await Promise.all([
      this.getReactionsMapSafe(itemIds),
      this.getReceiptsMapSafe(itemIds),
      this.getReplyPreviewsMapSafe(replyIds),
      this.getRolesSafe(),
      this.getAcksMapSafe(itemIds),
      this.getPollVotesMapSafe(itemIds),
      this.getStarredSetSafe(itemIds, requesterUserId),
      this.getUserNamesMapSafe(extraUserIds),
    ]);

    return visibleRows.map((r) =>
      this.mapSupabaseItemRow(
        r,
        roles,
        reactionsMap,
        receiptsMap,
        replyMap,
        acksMap,
        pollVotesMap,
        starredSet,
        userNamesMap
      )
    );
  }

  async listItems(params: {
    scopeType: ScopeType;
    scopeId: string;
    itemType?: ItemType | "all";
    query?: string;
    before?: string;
    since?: string;
    limit?: number;
    requesterUserId?: string;
  }): Promise<ItemWithSender[]> {
    const buildSelect = (withCustomRole: boolean) =>
      withCustomRole
        ? "*, sender:users!sender_user_id(name, title, role, custom_role_id), device:devices!sender_device_id(label)"
        : "*, sender:users!sender_user_id(name, title, role), device:devices!sender_device_id(label)";

    const trimmedQuery = params.query?.trim() || "";
    const safePattern = trimmedQuery
      .replace(/[\s%_,\\"'()]+/g, "%")
      .replace(/^%+|%+$/g, "");

    const runQuery = async (withCustomRole: boolean) => {
      let q = this.client
        .from("items")
        .select(buildSelect(withCustomRole))
        .eq("scope_type", params.scopeType)
        .eq("scope_id", params.scopeId)
        .order("created_at", { ascending: false })
        .limit(Math.min(Math.max(params.limit || 50, 1), 300));

      if (params.before) {
        q = q.lt("created_at", params.before);
      }
      if (params.since) {
        q = q.gt("created_at", params.since);
      }
      if (params.itemType && params.itemType !== "all") {
        q = q.eq("item_type", params.itemType);
      }
      if (safePattern) {
        q = q.or(
          `text_content.ilike.%${safePattern}%,file_name.ilike.%${safePattern}%,extracted_text.ilike.%${safePattern}%`
        );
      }
      return q;
    };

    let { data, error } = await runQuery(true);
    if (error && String(error.message || "").includes("extracted_text")) {
      const retryNoExtract = async (withCustomRole: boolean) => {
        let q = this.client
          .from("items")
          .select(buildSelect(withCustomRole))
          .eq("scope_type", params.scopeType)
          .eq("scope_id", params.scopeId)
          .order("created_at", { ascending: false })
          .limit(Math.min(Math.max(params.limit || 50, 1), 300));
        if (params.before) q = q.lt("created_at", params.before);
        if (params.since) q = q.gt("created_at", params.since);
        if (params.itemType && params.itemType !== "all") q = q.eq("item_type", params.itemType);
        if (safePattern) q = q.or(`text_content.ilike.%${safePattern}%,file_name.ilike.%${safePattern}%`);
        return q;
      };
      const retry = await retryNoExtract(true);
      data = retry.data;
      error = retry.error;
    }
    if (error && String(error.message || "").includes("custom_role_id")) {
      const retry = await runQuery(false);
      data = retry.data;
      error = retry.error;
    }
    if (error) throw error;

    const rows = (data || []) as unknown as Array<Record<string, unknown>>;
    return this.hydrateSupabaseRows(rows, params.requesterUserId, true);
  }

  async getItemById(itemId: string): Promise<ItemWithSender | null> {
    let { data, error } = await this.client
      .from("items")
      .select(
        "*, sender:users!sender_user_id(name, title, role, custom_role_id), device:devices!sender_device_id(label)"
      )
      .eq("id", itemId)
      .maybeSingle();

    if (error && String(error.message || "").includes("custom_role_id")) {
      const retry = await this.client
        .from("items")
        .select("*, sender:users!sender_user_id(name, title, role), device:devices!sender_device_id(label)")
        .eq("id", itemId)
        .maybeSingle();
      data = retry.data;
      error = retry.error;
    }
    if (error) throw error;
    if (!data) return null;

    const hydrated = await this.hydrateSupabaseRows([data as unknown as Record<string, unknown>]);
    return hydrated[0] || null;
  }

  async createItem(params: CreateItemParams): Promise<ItemWithSender> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const pollData =
      params.pollQuestion && params.pollOptions && params.pollOptions.length >= 2
        ? {
            question: params.pollQuestion.trim(),
            options: params.pollOptions.map((opt, idx) => ({
              id: `opt_${idx + 1}`,
              text: opt.trim(),
            })),
          }
        : null;

    const baseInsert = {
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
    };

    let { error } = await this.client.from("items").insert({
      ...baseInsert,
      ...(params.fileHash ? { file_hash: params.fileHash } : {}),
      ...(params.replyToItemId ? { reply_to_item_id: params.replyToItemId } : {}),
      ...(params.forwardedFromName ? { forwarded_from_name: params.forwardedFromName } : {}),
      ...(params.allowAck ? { allow_ack: true } : {}),
      ...(pollData ? { poll_data: pollData } : {}),
      ...(params.scheduledFor ? { scheduled_for: params.scheduledFor } : {}),
      ...(params.taskAssigneeId ? { task_assignee_id: params.taskAssigneeId } : {}),
      ...(params.taskAssigneeId || params.taskStatus
        ? { task_status: params.taskStatus || "pending" }
        : {}),
      ...(params.taskDueAt ? { task_due_at: params.taskDueAt } : {}),
      ...(params.extractedText ? { extracted_text: params.extractedText } : {}),
      ...(params.viewOnce ? { view_once: true, view_once_opened_by: [] } : {}),
      ...(params.formType ? { form_type: params.formType, form_status: "pending" } : {}),
      ...(params.formData ? { form_data: params.formData } : {}),
      ...(params.isEncrypted ? { is_encrypted: true } : {}),
    });

    if (
      error &&
      (String(error.message || "").includes("reply_to_item_id") ||
        String(error.message || "").includes("forwarded_from_name") ||
        String(error.message || "").includes("allow_ack") ||
        String(error.message || "").includes("poll_data") ||
        String(error.message || "").includes("file_hash") ||
        String(error.message || "").includes("scheduled_for") ||
        String(error.message || "").includes("task_assignee_id") ||
        String(error.message || "").includes("task_status") ||
        String(error.message || "").includes("task_due_at") ||
        String(error.message || "").includes("extracted_text") ||
        String(error.message || "").includes("view_once") ||
        String(error.message || "").includes("form_type") ||
        String(error.message || "").includes("is_encrypted"))
    ) {
      const retry = await this.client.from("items").insert(baseInsert);
      error = retry.error;
    }
    if (error) throw error;
    this.invalidateStorageCache();
    const created = await this.getItemById(id);
    if (!created) throw new Error("Failed to read created item");
    return created;
  }

  async findStorageKeyByHash(fileHash: string): Promise<string | null> {
    if (!fileHash) return null;
    try {
      const { data, error } = await this.client
        .from("items")
        .select("storage_key")
        .eq("file_hash", fileHash)
        .not("storage_key", "is", null)
        .limit(1)
        .maybeSingle();
      if (error || !data || !data.storage_key) return null;
      return String(data.storage_key);
    } catch {
      return null;
    }
  }

  async editItemText(params: {
    itemId: string;
    userId: string;
    textContent: string;
  }): Promise<ItemWithSender | null> {
    const editedAt = new Date().toISOString();
    const { error } = await this.client
      .from("items")
      .update({ text_content: params.textContent, edited_at: editedAt })
      .eq("id", params.itemId);
    if (error && String(error.message || "").includes("edited_at")) {
      const retry = await this.client
        .from("items")
        .update({ text_content: params.textContent })
        .eq("id", params.itemId);
      if (retry.error) throw retry.error;
    } else if (error) {
      throw error;
    }
    return this.getItemById(params.itemId);
  }

  async hideItemForUser(itemId: string, userId: string): Promise<boolean> {
    try {
      await this.client.from("item_hides").upsert(
        {
          item_id: itemId,
          user_id: userId,
          created_at: new Date().toISOString(),
        },
        { onConflict: "item_id,user_id" }
      );
      return true;
    } catch {
      return false;
    }
  }

  async setItemTask(params: {
    itemId: string;
    taskAssigneeId?: string | null;
    taskStatus?: TaskStatus | null;
    taskDueAt?: string | null;
  }): Promise<ItemWithSender | null> {
    const { error } = await this.client
      .from("items")
      .update({
        task_assignee_id: params.taskAssigneeId ?? null,
        task_status: params.taskStatus ?? "pending",
        task_due_at: params.taskDueAt ?? null,
      })
      .eq("id", params.itemId);
    if (error) {
      if (String(error.message || "").includes("task_status")) {
        throw new Error("Task columns require running the latest supabase/schema.sql migration.");
      }
      throw error;
    }
    return this.getItemById(params.itemId);
  }

  async listTasksForUser(userId: string, role: Role): Promise<ItemWithSender[]> {
    try {
      const [rooms, staff] = await Promise.all([
        this.listRoomsForUser(userId, role),
        this.listActiveStaff(),
      ]);
      const allowedScopes = new Set<string>([
        `personal:${userId}`,
        ...rooms.map((r) => `room:${r.id}`),
        ...staff
          .filter((s) => s.id !== userId)
          .map((s) => `dm:${canonicalDmScopeId(userId, s.id)}`),
      ]);
      const { data, error } = await this.client
        .from("items")
        .select(
          "*, sender:users!sender_user_id(name, title, role, custom_role_id), device:devices!sender_device_id(label)"
        )
        .not("task_status", "is", null)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error || !data) return [];
      const filtered = (data as unknown as Array<Record<string, unknown>>).filter((r) =>
        allowedScopes.has(`${r.scope_type}:${r.scope_id}`)
      );
      return this.hydrateSupabaseRows(filtered, userId, true);
    } catch {
      return [];
    }
  }

  async markItemApproved(
    itemId: string,
    approverUserId: string,
    opts?: { newStorageKey?: string | null; newFileSize?: number | null }
  ): Promise<ItemWithSender | null> {
    const approvedAt = new Date().toISOString();
    const patch: Record<string, unknown> = {
      approved_by: approverUserId,
      approved_at: approvedAt,
    };
    if (opts?.newStorageKey) {
      patch.storage_key = opts.newStorageKey;
    }
    if (opts?.newFileSize !== undefined && opts?.newFileSize !== null) {
      patch.file_size = opts.newFileSize;
    }
    const { error } = await this.client.from("items").update(patch).eq("id", itemId);
    if (error) {
      if (String(error.message || "").includes("approved_at")) {
        throw new Error("Approval columns require running the latest supabase/schema.sql migration.");
      }
      throw error;
    }
    this.invalidateStorageCache();
    return this.getItemById(itemId);
  }

  async deleteItem(itemId: string): Promise<Item | null> {
    const existing = await this.getItemById(itemId);
    if (!existing) return null;
    const { error } = await this.client.from("items").delete().eq("id", itemId);
    if (error) throw error;
    this.invalidateStorageCache();
    return existing;
  }

  async countStorageKeyRefs(storageKey: string): Promise<number> {
    const { count } = await this.client
      .from("items")
      .select("id", { count: "exact", head: true })
      .eq("storage_key", storageKey);
    return Number(count || 0);
  }

  async toggleItemPin(
    itemId: string,
    userId: string
  ): Promise<{ pinnedAt: string | null; pinnedBy: string | null } | null> {
    const { data: row } = await this.client
      .from("items")
      .select("pinned_at")
      .eq("id", itemId)
      .maybeSingle();
    if (!row) return null;
    const pinnedAt = row.pinned_at ? null : new Date().toISOString();
    const pinnedBy = pinnedAt ? userId : null;
    const { error } = await this.client
      .from("items")
      .update({ pinned_at: pinnedAt, pinned_by: pinnedBy })
      .eq("id", itemId);
    if (error) throw error;
    return { pinnedAt, pinnedBy };
  }

  async forwardItem(params: {
    itemId: string;
    targetScopeType: ScopeType;
    targetScopeId: string;
    senderUserId: string;
    senderDeviceId: string;
  }): Promise<ItemWithSender | null> {
    const original = await this.getItemById(params.itemId);
    if (!original) return null;
    return this.createItem({
      scopeType: params.targetScopeType,
      scopeId: params.targetScopeId,
      senderUserId: params.senderUserId,
      senderDeviceId: params.senderDeviceId,
      itemType: original.itemType,
      textContent: original.textContent,
      fileName: original.fileName,
      fileSize: original.fileSize,
      mimeType: original.mimeType,
      storageKey: original.storageKey,
      forwardedFromName: original.forwardedFromName || original.senderName,
    });
  }

  async markItemsSeen(itemIds: string[], userId: string): Promise<void> {
    if (itemIds.length === 0) return;
    const now = new Date().toISOString();
    await this.client
      .from("item_receipts")
      .upsert(
        itemIds.map((id) => ({ item_id: id, user_id: userId, seen_at: now })),
        { onConflict: "item_id,user_id", ignoreDuplicates: true }
      )
      .then(undefined, () => {});
  }

  async markItemDownloaded(itemId: string, userId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.client
      .from("item_receipts")
      .upsert(
        { item_id: itemId, user_id: userId, seen_at: now, downloaded_at: now },
        { onConflict: "item_id,user_id" }
      )
      .then(undefined, () => {});
  }

  async markChannelRead(userId: string, scopeType: ScopeType, scopeId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.client
      .from("channel_reads")
      .upsert(
        { user_id: userId, scope_type: scopeType, scope_id: scopeId, last_read_at: now },
        { onConflict: "user_id,scope_type,scope_id" }
      )
      .then(undefined, () => {});
  }

  async getUnreadCounts(userId: string, role: Role): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    try {
      const [{ data: reads }, rooms, staff] = await Promise.all([
        this.client
          .from("channel_reads")
          .select("scope_type, scope_id, last_read_at")
          .eq("user_id", userId),
        this.listRoomsForUser(userId, role),
        this.listActiveStaff(),
      ]);

      const readMap = new Map<string, string>();
      for (const r of reads || []) {
        readMap.set(`${r.scope_type}:${r.scope_id}`, String(r.last_read_at));
      }

      const roomIds = rooms.map((r) => r.id);
      const dmIds = staff
        .filter((m) => m.id !== userId)
        .map((m) => canonicalDmScopeId(userId, m.id));

      const targetScopeIds = [...roomIds, ...dmIds];
      if (targetScopeIds.length === 0) return counts;

      // Single batched query of recent items from other staff across accessible scopes
      const recentWindow = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const { data: recentItems } = await this.client
        .from("items")
        .select("scope_type, scope_id, created_at")
        .in("scope_id", targetScopeIds)
        .neq("sender_user_id", userId)
        .gt("created_at", recentWindow)
        .order("created_at", { ascending: false })
        .limit(1000);

      for (const row of recentItems || []) {
        const key = `${row.scope_type}:${row.scope_id}`;
        const since = readMap.get(key) || "1970-01-01T00:00:00.000Z";
        if (String(row.created_at) > since) {
          counts[key] = (counts[key] || 0) + 1;
        }
      }
    } catch {
      // Ignore if not migrated yet
    }
    return counts;
  }

  async listLargestFiles(limit = 30): Promise<
    Array<{
      id: string;
      fileName: string;
      fileSize: number;
      scopeType: ScopeType;
      scopeId: string;
      senderName: string;
      createdAt: string;
      pinnedAt: string | null;
    }>
  > {
    const { data, error } = await this.client
      .from("items")
      .select("id, file_name, file_size, scope_type, scope_id, created_at, pinned_at, sender:users!sender_user_id(name)")
      .not("storage_key", "is", null)
      .not("file_size", "is", null)
      .order("file_size", { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return data.map((row) => {
      const r = row as Record<string, unknown>;
      const sender = (r.sender as Record<string, unknown> | null) || {};
      return {
        id: String(r.id),
        fileName: String(r.file_name || "file"),
        fileSize: Number(r.file_size || 0),
        scopeType: r.scope_type as ScopeType,
        scopeId: String(r.scope_id),
        senderName: String(sender.name || "Staff"),
        createdAt: String(r.created_at),
        pinnedAt: r.pinned_at ? String(r.pinned_at) : null,
      };
    });
  }

  async runAutoExpireCleanup(): Promise<number> {
    let removed = 0;
    try {
      const { data: rooms } = await this.client
        .from("rooms")
        .select("id, auto_expire_days")
        .not("auto_expire_days", "is", null)
        .gt("auto_expire_days", 0);

      for (const room of rooms || []) {
        const days = Number(room.auto_expire_days);
        const cutoff = new Date(Date.now() - days * 86400 * 1000).toISOString();
        const { data: expired } = await this.client
          .from("items")
          .select("id, storage_key")
          .eq("scope_type", "room")
          .eq("scope_id", String(room.id))
          .is("pinned_at", null)
          .lt("created_at", cutoff);

        for (const item of expired || []) {
          await this.client.from("items").delete().eq("id", String(item.id));
          removed++;
          if (item.storage_key) {
            const refs = await this.countStorageKeyRefs(String(item.storage_key));
            if (refs === 0) {
              await this.deleteStoredFile(String(item.storage_key));
            }
          }
        }
      }
    } catch {
      // Ignore if not migrated yet
    }
    return removed;
  }

  async listPendingReaders(
    itemId: string
  ): Promise<Array<{ userId: string; name: string; title: string }>> {
    const item = await this.getItemById(itemId);
    if (!item || item.scopeType === "personal") return [];

    let candidates: Array<{ userId: string; name: string; title: string }> = [];
    if (item.scopeType === "dm") {
      const peerIds = item.scopeId.split("__").filter((u) => u && u !== item.senderUserId);
      if (peerIds.length > 0) {
        const { data } = await this.client
          .from("users")
          .select("id, name, title")
          .eq("status", "active")
          .in("id", peerIds);
        candidates = (data || []).map((u) => ({
          userId: String(u.id),
          name: String(u.name),
          title: String(u.title || "Staff"),
        }));
      }
    } else {
      const [staffList, memRes] = await Promise.all([
        this.listActiveStaff(),
        this.client.from("room_members").select("user_id").eq("room_id", item.scopeId),
      ]);
      const memIds = new Set((memRes.data || []).map((m) => String(m.user_id)));
      candidates = staffList
        .filter((s) => s.id !== item.senderUserId && (s.role === "admin" || memIds.has(s.id)))
        .map((s) => ({ userId: s.id, name: s.name, title: s.title }));
    }

    const doneIds = new Set(item.receipts.map((r) => r.userId));
    if (item.allowAck) {
      const ackSet = new Set(item.acks.map((a) => a.userId));
      return candidates.filter((c) => !ackSet.has(c.userId));
    }
    return candidates.filter((c) => !doneIds.has(c.userId));
  }

  async markViewOnceOpened(
    itemId: string,
    userId: string
  ): Promise<{ openedNow: boolean; item: ItemWithSender | null }> {
    const existing = await this.getItemById(itemId);
    if (!existing) return { openedNow: false, item: null };
    if (!existing.viewOnce || existing.senderUserId === userId) {
      return { openedNow: true, item: existing };
    }
    const opened = existing.viewOnceOpenedBy || [];
    if (opened.includes(userId)) {
      return { openedNow: false, item: existing };
    }
    const nextOpened = [...opened, userId];
    await this.client
      .from("items")
      .update({ view_once_opened_by: nextOpened })
      .eq("id", itemId)
      .then(undefined, () => {});
    const updated = await this.getItemById(itemId);
    return { openedNow: true, item: updated };
  }

  async setItemFormDecision(params: {
    itemId: string;
    formStatus: Extract<ActionFormStatus, "approved" | "rejected">;
    decidedBy: string;
  }): Promise<ItemWithSender | null> {
    const { error } = await this.client
      .from("items")
      .update({ form_status: params.formStatus, form_decided_by: params.decidedBy })
      .eq("id", params.itemId);
    if (error) throw error;
    return this.getItemById(params.itemId);
  }

  async pruneOldItems(params: {
    olderThanDays: number;
    roomId?: string | null;
  }): Promise<{ deletedCount: number; freedBytes: number }> {
    const cutoff = new Date(
      Date.now() - Math.max(1, params.olderThanDays) * 86_400_000
    ).toISOString();
    let q = this.client
      .from("items")
      .select("id, storage_key, file_size")
      .is("pinned_at", null)
      .lt("created_at", cutoff)
      .limit(400);
    if (params.roomId) {
      q = q.eq("scope_type", "room").eq("scope_id", params.roomId);
    }
    const { data: candidates } = await q;
    const rows = candidates || [];
    if (rows.length === 0) return { deletedCount: 0, freedBytes: 0 };

    const ids = rows.map((r) => String(r.id));
    const { data: starredRows } = await this.client
      .from("item_stars")
      .select("item_id")
      .in("item_id", ids);
    const starredSet = new Set((starredRows || []).map((s) => String(s.item_id)));

    let deletedCount = 0;
    let freedBytes = 0;
    for (const r of rows) {
      const id = String(r.id);
      if (starredSet.has(id)) continue;
      await this.client.from("items").delete().eq("id", id);
      deletedCount++;
      freedBytes += Number(r.file_size || 0);
      if (r.storage_key) {
        const refs = await this.countStorageKeyRefs(String(r.storage_key));
        if (refs === 0) {
          await this.deleteStoredFile(String(r.storage_key));
        }
      }
    }
    this.invalidateStorageCache();
    return { deletedCount, freedBytes };
  }

  async savePushSubscription(params: {
    userId: string;
    deviceId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }): Promise<void> {
    await this.client
      .from("push_subscriptions")
      .upsert(
        {
          id: crypto.randomUUID(),
          user_id: params.userId,
          device_id: params.deviceId,
          endpoint: params.endpoint,
          p256dh: params.p256dh,
          auth: params.auth,
          created_at: new Date().toISOString(),
        },
        { onConflict: "endpoint" }
      )
      .then(undefined, () => {});
  }

  async listPushSubscriptionsForScope(
    scopeType: ScopeType,
    scopeId: string,
    excludeUserId?: string
  ): Promise<PushSubscriptionRecord[]> {
    try {
      let userIds: string[] = [];
      if (scopeType === "personal") {
        userIds = [scopeId];
      } else if (scopeType === "dm") {
        userIds = scopeId.split("__").filter((u) => u && u !== excludeUserId);
      } else if (scopeType === "room") {
        const [memRes, admRes] = await Promise.all([
          this.client.from("room_members").select("user_id").eq("room_id", scopeId),
          this.client.from("users").select("id").eq("role", "admin").eq("status", "active"),
        ]);
        userIds = Array.from(
          new Set([
            ...(memRes.data || []).map((m) => String(m.user_id)),
            ...(admRes.data || []).map((a) => String(a.id)),
          ])
        ).filter((u) => u !== excludeUserId);
      }
      if (userIds.length === 0) return [];
      const { data } = await this.client
        .from("push_subscriptions")
        .select("*, device:devices!device_id(revoked_at)")
        .in("user_id", userIds);

      return (data || [])
        .filter((r) => {
          const dev = (r as Record<string, unknown>).device as Record<string, unknown> | null;
          return !dev?.revoked_at;
        })
        .map((r) => ({
          id: String(r.id),
          userId: String(r.user_id),
          deviceId: String(r.device_id),
          endpoint: String(r.endpoint),
          p256dh: String(r.p256dh),
          auth: String(r.auth),
          createdAt: String(r.created_at),
        }));
    } catch {
      return [];
    }
  }

  async deletePushSubscription(endpoint: string): Promise<void> {
    await this.client
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", endpoint)
      .then(undefined, () => {});
  }

  async addAuditLog(params: {
    actorUserId: string | null;
    actorName: string;
    action: string;
    targetLabel: string;
    details?: string;
  }): Promise<void> {
    await this.client
      .from("audit_logs")
      .insert({
        id: crypto.randomUUID(),
        actor_user_id: params.actorUserId,
        actor_name: params.actorName,
        action: params.action,
        target_label: params.targetLabel,
        details: params.details || "",
        created_at: new Date().toISOString(),
      })
      .then(undefined, () => {});
  }

  async listAuditLogs(limit = 60): Promise<AuditLogEntry[]> {
    try {
      const { data, error } = await this.client
        .from("audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error || !data) return [];
      return data.map((r) => ({
        id: String(r.id),
        actorUserId: r.actor_user_id ? String(r.actor_user_id) : null,
        actorName: String(r.actor_name),
        action: String(r.action),
        targetLabel: String(r.target_label),
        details: String(r.details || ""),
        createdAt: String(r.created_at),
      }));
    } catch {
      return [];
    }
  }

  async toggleItemAck(itemId: string, userId: string): Promise<ItemAck[] | null> {
    const { data: item } = await this.client.from("items").select("id").eq("id", itemId).maybeSingle();
    if (!item) return null;
    const { data: existing } = await this.client
      .from("item_acks")
      .select("item_id")
      .eq("item_id", itemId)
      .eq("user_id", userId)
      .maybeSingle();
    if (existing) {
      await this.client
        .from("item_acks")
        .delete()
        .eq("item_id", itemId)
        .eq("user_id", userId);
    } else {
      await this.client.from("item_acks").insert({
        item_id: itemId,
        user_id: userId,
        acked_at: new Date().toISOString(),
      });
    }
    const acksMap = await this.getAcksMapSafe([itemId]);
    return acksMap.get(itemId) || [];
  }

  async votePoll(itemId: string, userId: string, optionId: string): Promise<PollData | null> {
    await this.client.from("poll_votes").upsert(
      {
        item_id: itemId,
        user_id: userId,
        option_id: optionId,
        created_at: new Date().toISOString(),
      },
      { onConflict: "item_id,user_id" }
    );
    const item = await this.getItemById(itemId);
    return item?.poll || null;
  }

  async toggleItemStar(itemId: string, userId: string): Promise<boolean> {
    const { data: existing } = await this.client
      .from("item_stars")
      .select("item_id")
      .eq("item_id", itemId)
      .eq("user_id", userId)
      .maybeSingle();
    if (existing) {
      await this.client
        .from("item_stars")
        .delete()
        .eq("item_id", itemId)
        .eq("user_id", userId);
      return false;
    }
    await this.client.from("item_stars").insert({
      item_id: itemId,
      user_id: userId,
      created_at: new Date().toISOString(),
    });
    return true;
  }

  async listStarredItems(userId: string): Promise<ItemWithSender[]> {
    try {
      const { data: starRows } = await this.client
        .from("item_stars")
        .select("item_id")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(100);
      const itemIds = (starRows || []).map((r) => String(r.item_id));
      if (itemIds.length === 0) return [];
      const { data: itemRows } = await this.client
        .from("items")
        .select(
          "*, sender:users!sender_user_id(name, title, role, custom_role_id), device:devices!sender_device_id(label)"
        )
        .in("id", itemIds);
      const hydrated = await this.hydrateSupabaseRows(
        (itemRows || []) as unknown as Array<Record<string, unknown>>,
        userId
      );
      const orderMap = new Map(itemIds.map((id, idx) => [id, idx]));
      return hydrated.sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0));
    } catch {
      return [];
    }
  }

  async createShareLink(params: {
    itemId: string;
    createdBy: string;
    expiresInHours: number;
    passcodeHash?: string | null;
  }): Promise<ShareLinkRecord> {
    const id = crypto.randomUUID();
    const token = generateSecureCode(16);
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + Math.max(1, params.expiresInHours) * 3_600_000
    ).toISOString();
    const createdAt = now.toISOString();
    let { error } = await this.client.from("share_links").insert({
      id,
      token,
      item_id: params.itemId,
      created_by: params.createdBy,
      expires_at: expiresAt,
      created_at: createdAt,
      ...(params.passcodeHash ? { passcode_hash: params.passcodeHash } : {}),
    });
    if (error && String(error.message || "").includes("passcode_hash")) {
      const retry = await this.client.from("share_links").insert({
        id,
        token,
        item_id: params.itemId,
        created_by: params.createdBy,
        expires_at: expiresAt,
        created_at: createdAt,
      });
      error = retry.error;
    }
    if (error) throw error;
    return {
      id,
      token,
      itemId: params.itemId,
      createdBy: params.createdBy,
      expiresAt,
      createdAt,
      hasPasscode: Boolean(params.passcodeHash),
    };
  }

  async getShareLinkByToken(token: string): Promise<{
    link: ShareLinkRecord;
    item: ItemWithSender;
    schoolName: string;
    passcodeHash: string | null;
  } | null> {
    try {
      const { data: row } = await this.client
        .from("share_links")
        .select("*")
        .eq("token", token)
        .maybeSingle();
      if (!row) return null;
      if (new Date(String(row.expires_at)).getTime() < Date.now()) {
        return null;
      }
      const item = await this.getItemById(String(row.item_id));
      if (!item) return null;
      const ws = await this.getWorkspace();
      const passcodeHash = row.passcode_hash ? String(row.passcode_hash) : null;
      return {
        link: {
          id: String(row.id),
          token: String(row.token),
          itemId: String(row.item_id),
          createdBy: String(row.created_by),
          expiresAt: String(row.expires_at),
          createdAt: String(row.created_at),
          hasPasscode: Boolean(passcodeHash),
        },
        item,
        schoolName: ws?.schoolName || "Ninety7 Connect",
        passcodeHash,
      };
    } catch {
      return null;
    }
  }

  async searchAllScopes(params: {
    userId: string;
    role: Role;
    query: string;
    limit?: number;
  }): Promise<ItemWithSender[]> {
    const clean = params.query.trim();
    if (!clean) return [];
    const [rooms, staff] = await Promise.all([
      this.listRoomsForUser(params.userId, params.role),
      this.listActiveStaff(),
    ]);
    const allowedScopes = new Set<string>([
      `personal:${params.userId}`,
      ...rooms.map((r) => `room:${r.id}`),
      ...staff
        .filter((s) => s.id !== params.userId)
        .map((s) => `dm:${canonicalDmScopeId(params.userId, s.id)}`),
    ]);

    const scopeIds = Array.from(allowedScopes).map((k) => k.split(":")[1]);
    const safePattern = clean
      .replace(/[\s%_,\\"'()]+/g, "%")
      .replace(/^%+|%+$/g, "");
    if (!safePattern || scopeIds.length === 0) return [];

    const runSearch = async (withCustomRole: boolean, withExtractedText: boolean) =>
      this.client
        .from("items")
        .select(
          withCustomRole
            ? "*, sender:users!sender_user_id(name, title, role, custom_role_id), device:devices!sender_device_id(label)"
            : "*, sender:users!sender_user_id(name, title, role), device:devices!sender_device_id(label)"
        )
        .in("scope_id", scopeIds)
        .or(
          withExtractedText
            ? `text_content.ilike.%${safePattern}%,file_name.ilike.%${safePattern}%,extracted_text.ilike.%${safePattern}%`
            : `text_content.ilike.%${safePattern}%,file_name.ilike.%${safePattern}%`
        )
        .order("created_at", { ascending: false })
        .limit(Math.min(Math.max(params.limit || 40, 1), 100));

    let { data, error } = await runSearch(true, true);
    if (error && String(error.message || "").includes("extracted_text")) {
      const retry = await runSearch(true, false);
      data = retry.data;
      error = retry.error;
    }
    if (error && String(error.message || "").includes("custom_role_id")) {
      const retry = await runSearch(false, false);
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) return [];
    const filtered = (data as unknown as Array<Record<string, unknown>>).filter((r) =>
      allowedScopes.has(`${r.scope_type}:${r.scope_id}`)
    );
    return this.hydrateSupabaseRows(filtered, params.userId, true);
  }

  async listRoomItemsForExport(roomId: string): Promise<ItemWithSender[]> {
    const { data, error } = await this.client
      .from("items")
      .select(
        "*, sender:users!sender_user_id(name, title, role, custom_role_id), device:devices!sender_device_id(label)"
      )
      .eq("scope_type", "room")
      .eq("scope_id", roomId)
      .order("created_at", { ascending: true })
      .limit(1000);
    if (error || !data) return [];
    return this.hydrateSupabaseRows(data as unknown as Array<Record<string, unknown>>);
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
