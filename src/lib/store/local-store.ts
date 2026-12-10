import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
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

export class LocalStore implements DataStore {
  readonly mode = "local" as const;
  private db: DatabaseSync;
  private uploadsDir: string;

  constructor(baseDir?: string) {
    const dataDir = baseDir || process.env.NINETY7_DATA_DIR || path.join(process.cwd(), "data");
    this.uploadsDir = path.join(dataDir, "uploads");
    fs.mkdirSync(this.uploadsDir, { recursive: true });

    const dbPath = path.join(dataDir, "ninety7.db");
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      create table if not exists workspaces (
        id text primary key,
        school_name text not null,
        created_at text not null
      );

      create table if not exists custom_roles (
        id text primary key,
        name text not null unique,
        description text not null default '',
        base_role text not null default 'staff' check (base_role in ('admin', 'staff')),
        permissions text not null default '[]',
        is_system integer not null default 0,
        created_at text not null
      );

      create table if not exists users (
        id text primary key,
        name text not null,
        role text not null check (role in ('admin', 'staff')),
        custom_role_id text references custom_roles(id) on delete set null,
        title text not null default 'Office Staff',
        status text not null default 'active' check (status in ('active', 'revoked')),
        created_at text not null,
        revoked_at text
      );

      create table if not exists devices (
        id text primary key,
        user_id text not null references users(id) on delete cascade,
        label text not null,
        platform text not null default 'Web',
        token_hash text not null unique,
        last_seen_at text not null,
        created_at text not null,
        revoked_at text
      );

      create index if not exists idx_devices_user_id on devices(user_id);
      create index if not exists idx_devices_token_hash on devices(token_hash);

      create table if not exists rooms (
        id text primary key,
        name text not null,
        slug text not null unique,
        description text not null default '',
        is_default integer not null default 0,
        created_by text not null references users(id),
        created_at text not null
      );

      create table if not exists room_members (
        room_id text not null references rooms(id) on delete cascade,
        user_id text not null references users(id) on delete cascade,
        added_at text not null,
        primary key (room_id, user_id)
      );

      create table if not exists invites (
        id text primary key,
        code text not null unique,
        kind text not null check (kind in ('join_user', 'link_device')),
        label text not null,
        role text not null default 'staff' check (role in ('admin', 'staff')),
        custom_role_id text references custom_roles(id) on delete set null,
        target_user_id text references users(id) on delete cascade,
        room_ids text not null default '[]',
        max_uses integer,
        use_count integer not null default 0,
        expires_at text,
        revoked_at text,
        created_by text not null references users(id),
        created_at text not null
      );

      create index if not exists idx_invites_code on invites(code);

      create table if not exists items (
        id text primary key,
        scope_type text not null check (scope_type in ('personal', 'room', 'dm')),
        scope_id text not null,
        sender_user_id text not null references users(id) on delete cascade,
        sender_device_id text references devices(id) on delete set null,
        item_type text not null check (item_type in ('text', 'image', 'video', 'pdf', 'file')),
        text_content text,
        file_name text,
        file_size integer,
        mime_type text,
        storage_key text,
        created_at text not null
      );

      create index if not exists idx_items_scope_created on items(scope_type, scope_id, created_at desc);

      create table if not exists item_reactions (
        item_id text not null references items(id) on delete cascade,
        user_id text not null references users(id) on delete cascade,
        reaction text not null,
        created_at text not null,
        primary key (item_id, user_id, reaction)
      );

      create index if not exists idx_item_reactions_item_id on item_reactions(item_id);
    `);

    this.ensureColumn("users", "custom_role_id", "text references custom_roles(id) on delete set null");
    this.ensureColumn("users", "pin_hash", "text");
    this.ensureColumn("invites", "custom_role_id", "text references custom_roles(id) on delete set null");
    this.seedBuiltinRoles();
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.db.prepare(`pragma table_info(${table})`).all() as Array<Record<string, unknown>>;
    if (!cols.some((c) => String(c.name) === column)) {
      this.db.exec(`alter table ${table} add column ${column} ${definition}`);
    }
  }

  private seedBuiltinRoles(): void {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      "insert or ignore into custom_roles (id, name, description, base_role, permissions, is_system, created_at) values (?, ?, ?, ?, ?, ?, ?)"
    );
    for (const r of getBuiltinRoles(now)) {
      stmt.run(r.id, r.name, r.description, r.baseRole, JSON.stringify(r.permissions), 1, r.createdAt);
    }
  }

  private mapCustomRole(row: Record<string, unknown>): CustomRole {
    let perms: unknown = [];
    try {
      perms = JSON.parse(String(row.permissions || "[]"));
    } catch {
      perms = [];
    }
    const baseRole = (row.base_role as Role) || "staff";
    return {
      id: String(row.id),
      name: String(row.name),
      description: String(row.description || ""),
      baseRole,
      permissions: baseRole === "admin" ? [...ALL_PERMISSION_KEYS] : normalizePermissions(perms),
      isSystem: Boolean(row.is_system),
      createdAt: String(row.created_at),
    };
  }

  private getRolesSync(): CustomRole[] {
    const rows = this.db
      .prepare("select * from custom_roles order by is_system desc, created_at asc")
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapCustomRole(r));
  }

  private mapUser(row: Record<string, unknown>, roles?: CustomRole[]): User {
    const allRoles = roles || this.getRolesSync();
    const role = row.role as Role;
    const customRoleId = row.custom_role_id ? String(row.custom_role_id) : null;
    const meta = resolveUserRoleMeta(role, customRoleId, allRoles);
    return {
      id: String(row.id),
      name: String(row.name),
      role,
      customRoleId,
      roleName: meta.roleName,
      permissions: meta.permissions,
      title: String(row.title),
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
      platform: String(row.platform),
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
    let roomIds: string[] = [];
    try {
      roomIds = JSON.parse(String(row.room_ids || "[]"));
    } catch {
      roomIds = [];
    }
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

  private getReactionsMapSync(itemIds: string[]): Map<string, ItemReactionSummary[]> {
    const map = new Map<string, ItemReactionSummary[]>();
    if (itemIds.length === 0) return map;

    const placeholders = itemIds.map(() => "?").join(",");
    const rows = this.db
      .prepare(
        `select ir.item_id, ir.user_id, ir.reaction, u.name as user_name
         from item_reactions ir
         join users u on u.id = ir.user_id
         where ir.item_id in (${placeholders})
         order by ir.created_at asc`
      )
      .all(...itemIds) as Array<Record<string, unknown>>;

    for (const row of rows) {
      const itemId = String(row.item_id);
      const reaction = String(row.reaction);
      const userId = String(row.user_id);
      const userName = String(row.user_name || "Staff");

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

    return map;
  }

  private mapItemWithSender(
    row: Record<string, unknown>,
    reactionsMap?: Map<string, ItemReactionSummary[]>
  ): ItemWithSender {
    const id = String(row.id);
    return {
      id,
      scopeType: row.scope_type as ScopeType,
      scopeId: String(row.scope_id),
      senderUserId: String(row.sender_user_id),
      senderDeviceId: row.sender_device_id ? String(row.sender_device_id) : null,
      itemType: row.item_type as ItemType,
      textContent: row.text_content ? String(row.text_content) : null,
      fileName: row.file_name ? String(row.file_name) : null,
      fileSize: row.file_size === null || row.file_size === undefined ? null : Number(row.file_size),
      mimeType: row.mime_type ? String(row.mime_type) : null,
      storageKey: row.storage_key ? String(row.storage_key) : null,
      createdAt: String(row.created_at),
      senderName: String(row.sender_name || "Staff"),
      senderTitle: String(row.sender_title || "Office Staff"),
      senderDeviceLabel: row.sender_device_label ? String(row.sender_device_label) : null,
      reactions: reactionsMap?.get(id) || [],
    };
  }

  async getWorkspace(): Promise<Workspace | null> {
    const row = this.db.prepare("select id, school_name, created_at from workspaces where id = 'default'").get() as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      schoolName: String(row.school_name),
      createdAt: String(row.created_at),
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
    if (existing) {
      throw new Error("Workspace is already configured");
    }

    const now = new Date().toISOString();
    const userId = crypto.randomUUID();
    const deviceId = crypto.randomUUID();
    const rawToken = generateSecureCode(32);
    const tokenHash = sha256(rawToken);

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare("insert into workspaces (id, school_name, created_at) values ('default', ?, ?)")
        .run(params.schoolName.trim(), now);

      this.db
        .prepare(
          "insert into users (id, name, role, custom_role_id, title, status, created_at) values (?, ?, 'admin', ?, ?, 'active', ?)"
        )
        .run(userId, params.adminName.trim(), SYSTEM_ADMIN_ROLE_ID, params.adminTitle.trim() || "School Admin", now);

      const roleStmt = this.db.prepare(
        "insert or ignore into custom_roles (id, name, description, base_role, permissions, is_system, created_at) values (?, ?, ?, ?, ?, 0, ?)"
      );
      for (const starter of STARTER_CUSTOM_ROLES) {
        roleStmt.run(
          starter.id,
          starter.name,
          starter.description,
          starter.baseRole,
          JSON.stringify(starter.permissions),
          now
        );
      }

      this.db
        .prepare(
          "insert into devices (id, user_id, label, platform, token_hash, last_seen_at, created_at) values (?, ?, ?, ?, ?, ?, ?)"
        )
        .run(deviceId, userId, params.deviceLabel.trim() || "Admin PC", params.platform, tokenHash, now, now);

      const rooms: Room[] = [];
      for (const template of STARTER_ROOMS) {
        const roomId = crypto.randomUUID();
        const slug = slugify(template.name);
        this.db
          .prepare(
            "insert into rooms (id, name, slug, description, is_default, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?)"
          )
          .run(roomId, template.name, slug, template.description, template.isDefault ? 1 : 0, userId, now);
        this.db
          .prepare("insert into room_members (room_id, user_id, added_at) values (?, ?, ?)")
          .run(roomId, userId, now);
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

      this.db.exec("COMMIT");

      const workspace: Workspace = {
        id: "default",
        schoolName: params.schoolName.trim(),
        createdAt: now,
      };
      const user: User = {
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
      };
      const device: Device = {
        id: deviceId,
        userId,
        label: params.deviceLabel.trim() || "Admin PC",
        platform: params.platform,
        lastSeenAt: now,
        createdAt: now,
        revokedAt: null,
      };

      return { workspace, user, device, rawToken, rooms };
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  async getSessionByTokenHash(
    tokenHash: string
  ): Promise<{ workspace: Workspace; user: User; device: Device } | { revoked: true } | null> {
    const row = this.db
      .prepare(
        `select
          d.id as d_id, d.user_id as d_user_id, d.label as d_label, d.platform as d_platform,
          d.last_seen_at as d_last_seen_at, d.created_at as d_created_at, d.revoked_at as d_revoked_at,
          u.id as u_id, u.name as u_name, u.role as u_role, u.custom_role_id as u_custom_role_id, u.pin_hash as u_pin_hash, u.title as u_title,
          u.status as u_status, u.created_at as u_created_at, u.revoked_at as u_revoked_at
        from devices d
        join users u on u.id = d.user_id
        where d.token_hash = ?`
      )
      .get(tokenHash) as Record<string, unknown> | undefined;

    if (!row) return null;
    if (row.d_revoked_at || row.u_status !== "active" || row.u_revoked_at) {
      return { revoked: true };
    }

    const workspace = await this.getWorkspace();
    if (!workspace) return null;

    const userRole = row.u_role as Role;
    const customRoleId = row.u_custom_role_id ? String(row.u_custom_role_id) : null;
    const meta = resolveUserRoleMeta(userRole, customRoleId, this.getRolesSync());

    return {
      workspace,
      user: {
        id: String(row.u_id),
        name: String(row.u_name),
        role: userRole,
        customRoleId,
        roleName: meta.roleName,
        permissions: meta.permissions,
        title: String(row.u_title),
        status: row.u_status as User["status"],
        hasPin: Boolean(row.u_pin_hash),
        createdAt: String(row.u_created_at),
        revokedAt: null,
      },
      device: {
        id: String(row.d_id),
        userId: String(row.d_user_id),
        label: String(row.d_label),
        platform: String(row.d_platform),
        lastSeenAt: String(row.d_last_seen_at),
        createdAt: String(row.d_created_at),
        revokedAt: null,
      },
    };
  }

  async touchDeviceSeen(deviceId: string): Promise<void> {
    this.db
      .prepare("update devices set last_seen_at = ? where id = ? and revoked_at is null")
      .run(new Date().toISOString(), deviceId);
  }

  async listMyDevices(userId: string): Promise<Device[]> {
    const rows = this.db
      .prepare("select * from devices where user_id = ? and revoked_at is null order by created_at desc")
      .all(userId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapDevice(r));
  }

  async revokeDevice(deviceId: string): Promise<{ userId: string } | null> {
    const row = this.db.prepare("select user_id from devices where id = ?").get(deviceId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    const now = new Date().toISOString();
    this.db.prepare("update devices set revoked_at = ? where id = ?").run(now, deviceId);
    return { userId: String(row.user_id) };
  }

  async renameDevice(deviceId: string, userId: string, label: string): Promise<Device | null> {
    const clean = label.trim();
    if (!clean) return null;
    this.db
      .prepare("update devices set label = ? where id = ? and user_id = ? and revoked_at is null")
      .run(clean, deviceId, userId);
    const row = this.db.prepare("select * from devices where id = ? and user_id = ?").get(deviceId, userId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapDevice(row) : null;
  }

  async getUserById(userId: string): Promise<User | null> {
    const row = this.db.prepare("select * from users where id = ?").get(userId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapUser(row) : null;
  }

  async listActiveStaff(): Promise<User[]> {
    const rows = this.db
      .prepare("select * from users where status = 'active' and revoked_at is null order by name asc")
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapUser(r));
  }

  async listAllStaffWithDevices(): Promise<StaffWithDevices[]> {
    const users = this.db
      .prepare("select * from users order by case when status = 'active' then 0 else 1 end, created_at asc")
      .all() as Array<Record<string, unknown>>;
    const devices = this.db.prepare("select * from devices order by created_at desc").all() as Array<
      Record<string, unknown>
    >;
    const memberships = this.db.prepare("select room_id, user_id from room_members").all() as Array<
      Record<string, unknown>
    >;

    return users.map((u) => {
      const uid = String(u.id);
      return {
        ...this.mapUser(u),
        devices: devices.filter((d) => String(d.user_id) === uid).map((d) => this.mapDevice(d)),
        roomIds: memberships.filter((m) => String(m.user_id) === uid).map((m) => String(m.room_id)),
      };
    });
  }

  async revokeUser(userId: string): Promise<string[]> {
    const now = new Date().toISOString();
    const deviceRows = this.db
      .prepare("select id from devices where user_id = ? and revoked_at is null")
      .all(userId) as Array<Record<string, unknown>>;

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare("update users set status = 'revoked', revoked_at = ? where id = ?")
        .run(now, userId);
      this.db
        .prepare("update devices set revoked_at = ? where user_id = ? and revoked_at is null")
        .run(now, userId);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    return deviceRows.map((d) => String(d.id));
  }

  async setUserRole(
    userId: string,
    params: { role: Role; customRoleId: string | null }
  ): Promise<User | null> {
    let effectiveRole: Role = params.role;
    if (params.customRoleId) {
      const roleRow = this.db
        .prepare("select base_role from custom_roles where id = ?")
        .get(params.customRoleId) as Record<string, unknown> | undefined;
      if (!roleRow) return null;
      effectiveRole = (roleRow.base_role as Role) || params.role;
    }

    const res = this.db
      .prepare("update users set role = ?, custom_role_id = ? where id = ?")
      .run(effectiveRole, params.customRoleId, userId);
    if (res.changes === 0) return null;
    return this.getUserById(userId);
  }

  async setUserPin(userId: string, pinHash: string | null): Promise<{ persistedToDb: boolean }> {
    const res = this.db
      .prepare("update users set pin_hash = ? where id = ?")
      .run(pinHash, userId);
    return { persistedToDb: res.changes > 0 };
  }

  async verifyUserPin(
    userId: string,
    pinHash: string
  ): Promise<{ valid: boolean; persistedToDb: boolean }> {
    const row = this.db
      .prepare("select pin_hash from users where id = ? and status = 'active'")
      .get(userId) as Record<string, unknown> | undefined;
    if (!row || !row.pin_hash) return { valid: false, persistedToDb: true };
    return { valid: String(row.pin_hash) === pinHash, persistedToDb: true };
  }

  async getStorageUsage(): Promise<StorageUsage> {
    const row = this.db
      .prepare("select coalesce(sum(file_size), 0) as total_bytes from items")
      .get() as Record<string, unknown> | undefined;
    const usedBytes = Number(row?.total_bytes || 0);
    const quotaMb = Number(process.env.STORAGE_QUOTA_MB || "5120");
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
    return this.getRolesSync();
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
    this.db
      .prepare(
        "insert into custom_roles (id, name, description, base_role, permissions, is_system, created_at) values (?, ?, ?, ?, ?, 0, ?)"
      )
      .run(
        id,
        params.name.trim(),
        params.description.trim(),
        params.baseRole,
        JSON.stringify(cleanPerms),
        now
      );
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
    const row = this.db.prepare("select * from custom_roles where id = ?").get(roleId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    const current = this.mapCustomRole(row);
    if (current.id === SYSTEM_ADMIN_ROLE_ID) {
      return current;
    }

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

    this.db
      .prepare(
        "update custom_roles set name = ?, description = ?, base_role = ?, permissions = ? where id = ?"
      )
      .run(nextName, nextDesc, nextBaseRole, JSON.stringify(nextPerms), roleId);

    if (!current.isSystem && params.baseRole && params.baseRole !== current.baseRole) {
      this.db
        .prepare("update users set role = ? where custom_role_id = ?")
        .run(nextBaseRole, roleId);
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
    const row = this.db.prepare("select is_system from custom_roles where id = ?").get(roleId) as
      | Record<string, unknown>
      | undefined;
    if (!row || Boolean(row.is_system)) return false;

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare("update users set role = 'staff', custom_role_id = null where custom_role_id = ?")
        .run(roleId);
      this.db
        .prepare("update invites set role = 'staff', custom_role_id = null where custom_role_id = ?")
        .run(roleId);
      const res = this.db.prepare("delete from custom_roles where id = ? and is_system = 0").run(roleId);
      this.db.exec("COMMIT");
      return res.changes > 0;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  async listRoomsForUser(userId: string, role: Role): Promise<Room[]> {
    if (role === "admin") {
      const rows = this.db.prepare("select * from rooms order by is_default desc, name asc").all() as Array<
        Record<string, unknown>
      >;
      return rows.map((r) => this.mapRoom(r));
    }
    const rows = this.db
      .prepare(
        `select r.* from rooms r
         join room_members rm on rm.room_id = r.id
         where rm.user_id = ?
         order by r.is_default desc, r.name asc`
      )
      .all(userId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapRoom(r));
  }

  async listAllRooms(): Promise<Array<Room & { memberIds: string[] }>> {
    const rooms = this.db.prepare("select * from rooms order by is_default desc, name asc").all() as Array<
      Record<string, unknown>
    >;
    const memberships = this.db.prepare("select room_id, user_id from room_members").all() as Array<
      Record<string, unknown>
    >;
    return rooms.map((r) => {
      const room = this.mapRoom(r);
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
    while (this.db.prepare("select 1 from rooms where slug = ?").get(slug)) {
      slug = `${baseSlug}-${suffix++}`;
    }

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          "insert into rooms (id, name, slug, description, is_default, created_by, created_at) values (?, ?, ?, ?, 0, ?, ?)"
        )
        .run(id, params.name.trim(), slug, params.description.trim(), params.createdBy, now);

      const uniqueMembers = Array.from(new Set([params.createdBy, ...(params.memberIds || [])]));
      const stmt = this.db.prepare("insert or ignore into room_members (room_id, user_id, added_at) values (?, ?, ?)");
      for (const uid of uniqueMembers) {
        stmt.run(id, uid, now);
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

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
    const unique = Array.from(new Set(userIds));
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("delete from room_members where room_id = ?").run(roomId);
      const stmt = this.db.prepare("insert or ignore into room_members (room_id, user_id, added_at) values (?, ?, ?)");
      for (const uid of unique) {
        stmt.run(roomId, uid, now);
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  async deleteRoom(roomId: string): Promise<boolean> {
    const existing = this.db.prepare("select id from rooms where id = ?").get(roomId);
    if (!existing) return false;

    const itemFiles = this.db
      .prepare(
        "select storage_key from items where scope_type = 'room' and scope_id = ? and storage_key is not null"
      )
      .all(roomId) as Array<Record<string, unknown>>;

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare("delete from items where scope_type = 'room' and scope_id = ?")
        .run(roomId);
      this.db.prepare("delete from room_members where room_id = ?").run(roomId);
      this.db.prepare("delete from rooms where id = ?").run(roomId);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    for (const row of itemFiles) {
      if (row.storage_key) {
        await this.deleteStoredFile(String(row.storage_key));
      }
    }
    return true;
  }

  async canAccessScope(
    userId: string,
    role: Role,
    scopeType: ScopeType,
    scopeId: string
  ): Promise<boolean> {
    if (scopeType === "personal") {
      return scopeId === userId;
    }
    if (scopeType === "room") {
      const roomExists = this.db.prepare("select 1 from rooms where id = ?").get(scopeId);
      if (!roomExists) return false;
      if (role === "admin") return true;
      const member = this.db
        .prepare("select 1 from room_members where room_id = ? and user_id = ?")
        .get(scopeId, userId);
      return Boolean(member);
    }
    if (scopeType === "dm") {
      const parts = scopeId.split("__");
      if (parts.length !== 2) return false;
      if (!parts.includes(userId)) return false;
      const otherId = parts[0] === userId ? parts[1] : parts[0];
      if (!otherId) return false;
      const other = this.db
        .prepare("select 1 from users where id = ? and status = 'active'")
        .get(otherId);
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

    this.db
      .prepare(
        `insert into invites
         (id, code, kind, label, role, custom_role_id, target_user_id, room_ids, max_uses, use_count, expires_at, created_by, created_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(
        id,
        code,
        params.kind,
        params.label.trim(),
        params.role,
        params.customRoleId || null,
        params.targetUserId || null,
        JSON.stringify(params.roomIds || []),
        params.maxUses,
        expiresAt,
        params.createdBy,
        now.toISOString()
      );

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
    const rows = this.db.prepare("select * from invites order by created_at desc").all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => this.mapInvite(r));
  }

  async revokeInvite(inviteId: string): Promise<boolean> {
    const res = this.db
      .prepare("update invites set revoked_at = ? where id = ? and revoked_at is null")
      .run(new Date().toISOString(), inviteId);
    return res.changes > 0;
  }

  async getInvitePreview(code: string): Promise<{
    valid: boolean;
    reason?: string;
    invite?: Invite;
    targetUserName?: string;
    schoolName?: string;
    roomNames?: string[];
  }> {
    const normalized = code.trim();
    const row = this.db.prepare("select * from invites where code = ?").get(normalized) as
      | Record<string, unknown>
      | undefined;
    const workspace = await this.getWorkspace();

    if (!row) {
      return { valid: false, reason: "Invite code not found." };
    }
    const invite = this.mapInvite(row);

    if (invite.revokedAt) {
      return { valid: false, reason: "This invite link has been revoked by an admin." };
    }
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
      const allRooms = await this.listAllRooms();
      for (const r of allRooms) {
        if (invite.roomIds.includes(r.id)) {
          roomNames.push(r.name);
        }
      }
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
    const normalizedCode = params.code.trim();
    const now = new Date().toISOString();

    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare("select * from invites where code = ?").get(normalizedCode) as
        | Record<string, unknown>
        | undefined;
      if (!row) {
        this.db.exec("ROLLBACK");
        return { ok: false, error: "Invite code not found." };
      }

      const invite = this.mapInvite(row);
      if (invite.revokedAt) {
        this.db.exec("ROLLBACK");
        return { ok: false, error: "This invite link has been revoked by an admin." };
      }
      if (invite.expiresAt && new Date(invite.expiresAt).getTime() < Date.now()) {
        this.db.exec("ROLLBACK");
        return { ok: false, error: "This invite link has expired." };
      }
      if (invite.maxUses !== null && invite.useCount >= invite.maxUses) {
        this.db.exec("ROLLBACK");
        return { ok: false, error: "This invite link has already been used." };
      }

      let user: User;
      if (invite.kind === "link_device") {
        if (!invite.targetUserId) {
          this.db.exec("ROLLBACK");
          return { ok: false, error: "Invalid device pairing invite." };
        }
        const existingUserRow = this.db
          .prepare("select * from users where id = ? and status = 'active'")
          .get(invite.targetUserId) as Record<string, unknown> | undefined;
        if (!existingUserRow) {
          this.db.exec("ROLLBACK");
          return { ok: false, error: "Account is no longer active." };
        }
        user = this.mapUser(existingUserRow);
      } else {
        const cleanName = (params.name || "").trim();
        if (!cleanName) {
          this.db.exec("ROLLBACK");
          return { ok: false, error: "Please enter your name." };
        }
        const userId = crypto.randomUUID();
        const cleanTitle = (params.title || "").trim() || "Office Staff";
        this.db
          .prepare(
            "insert into users (id, name, role, custom_role_id, title, status, created_at) values (?, ?, ?, ?, ?, 'active', ?)"
          )
          .run(userId, cleanName, invite.role, invite.customRoleId || null, cleanTitle, now);

        const defaultRooms = this.db
          .prepare("select id from rooms where is_default = 1")
          .all() as Array<Record<string, unknown>>;
        const roomIds = Array.from(
          new Set([...invite.roomIds, ...defaultRooms.map((r) => String(r.id))])
        );
        const rmStmt = this.db.prepare(
          "insert or ignore into room_members (room_id, user_id, added_at) values (?, ?, ?)"
        );
        for (const rid of roomIds) {
          rmStmt.run(rid, userId, now);
        }

        const roleMeta = resolveUserRoleMeta(invite.role, invite.customRoleId, this.getRolesSync());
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

      this.db
        .prepare(
          "insert into devices (id, user_id, label, platform, token_hash, last_seen_at, created_at) values (?, ?, ?, ?, ?, ?, ?)"
        )
        .run(deviceId, user.id, cleanDeviceLabel, params.platform, tokenHash, now, now);

      this.db
        .prepare("update invites set use_count = use_count + 1 where id = ?")
        .run(invite.id);

      this.db.exec("COMMIT");

      const device: Device = {
        id: deviceId,
        userId: user.id,
        label: cleanDeviceLabel,
        platform: params.platform,
        lastSeenAt: now,
        createdAt: now,
        revokedAt: null,
      };
      return { ok: true, user, device, rawToken };
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  async listItems(params: {
    scopeType: ScopeType;
    scopeId: string;
    itemType?: ItemType | "all";
    query?: string;
    limit?: number;
  }): Promise<ItemWithSender[]> {
    const conditions = ["i.scope_type = ?", "i.scope_id = ?"];
    const args: Array<string | number> = [params.scopeType, params.scopeId];

    if (params.itemType && params.itemType !== "all") {
      conditions.push("i.item_type = ?");
      args.push(params.itemType);
    }

    if (params.query && params.query.trim()) {
      const q = `%${params.query.trim().toLowerCase()}%`;
      conditions.push(
        "(lower(coalesce(i.text_content, '')) like ? or lower(coalesce(i.file_name, '')) like ? or lower(u.name) like ?)"
      );
      args.push(q, q, q);
    }

    const limit = Math.min(Math.max(params.limit || 100, 1), 300);
    args.push(limit);

    const rows = this.db
      .prepare(
        `select i.*, u.name as sender_name, u.title as sender_title, d.label as sender_device_label
         from items i
         join users u on u.id = i.sender_user_id
         left join devices d on d.id = i.sender_device_id
         where ${conditions.join(" and ")}
         order by i.created_at desc
         limit ?`
      )
      .all(...args) as Array<Record<string, unknown>>;

    const reactionsMap = this.getReactionsMapSync(rows.map((r) => String(r.id)));
    return rows.map((r) => this.mapItemWithSender(r, reactionsMap));
  }

  async getItemById(itemId: string): Promise<ItemWithSender | null> {
    const row = this.db
      .prepare(
        `select i.*, u.name as sender_name, u.title as sender_title, d.label as sender_device_label
         from items i
         join users u on u.id = i.sender_user_id
         left join devices d on d.id = i.sender_device_id
         where i.id = ?`
      )
      .get(itemId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const reactionsMap = this.getReactionsMapSync([itemId]);
    return this.mapItemWithSender(row, reactionsMap);
  }

  async createItem(params: CreateItemParams): Promise<ItemWithSender> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `insert into items
         (id, scope_type, scope_id, sender_user_id, sender_device_id, item_type, text_content, file_name, file_size, mime_type, storage_key, created_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        params.scopeType,
        params.scopeId,
        params.senderUserId,
        params.senderDeviceId,
        params.itemType,
        params.textContent || null,
        params.fileName || null,
        params.fileSize ?? null,
        params.mimeType || null,
        params.storageKey || null,
        now
      );

    const created = await this.getItemById(id);
    if (!created) {
      throw new Error("Failed to read created item");
    }
    return created;
  }

  async deleteItem(itemId: string): Promise<Item | null> {
    const existing = await this.getItemById(itemId);
    if (!existing) return null;
    this.db.prepare("delete from items where id = ?").run(itemId);
    return existing;
  }

  async toggleReaction(params: {
    itemId: string;
    userId: string;
    reaction: string;
  }): Promise<ItemReactionSummary[]> {
    const existing = this.db
      .prepare(
        "select 1 from item_reactions where item_id = ? and user_id = ? and reaction = ?"
      )
      .get(params.itemId, params.userId, params.reaction);

    if (existing) {
      this.db
        .prepare("delete from item_reactions where item_id = ? and user_id = ? and reaction = ?")
        .run(params.itemId, params.userId, params.reaction);
    } else {
      this.db
        .prepare(
          "insert into item_reactions (item_id, user_id, reaction, created_at) values (?, ?, ?, ?)"
        )
        .run(params.itemId, params.userId, params.reaction, new Date().toISOString());
    }

    const reactionsMap = this.getReactionsMapSync([params.itemId]);
    return reactionsMap.get(params.itemId) || [];
  }

  async createUploadTarget(params: {
    fileName: string;
    mimeType: string;
    scopeType: ScopeType;
    scopeId: string;
  }): Promise<{ mode: "direct_local"; storageKey: string; uploadUrl: string }> {
    const safeName = sanitizeFileName(params.fileName);
    const storageKey = `${params.scopeType}/${params.scopeId}/${crypto.randomUUID()}-${safeName}`;
    return {
      mode: "direct_local",
      storageKey,
      uploadUrl: "/api/files/upload",
    };
  }

  async writeFileBytes(storageKey: string, bytes: Buffer): Promise<void> {
    const resolved = this.resolveSafeUploadPath(storageKey);
    await fsp.mkdir(path.dirname(resolved), { recursive: true });
    await fsp.writeFile(resolved, bytes);
  }

  async getFileReadTarget(storageKey: string): Promise<{ mode: "local_path"; filePath: string }> {
    return {
      mode: "local_path",
      filePath: this.resolveSafeUploadPath(storageKey),
    };
  }

  async deleteStoredFile(storageKey: string): Promise<void> {
    const resolved = this.resolveSafeUploadPath(storageKey);
    await fsp.unlink(resolved).catch(() => {});
  }

  private resolveSafeUploadPath(storageKey: string): string {
    const normalized = storageKey.replace(/^\/+/, "");
    const target = path.resolve(this.uploadsDir, normalized);
    const base = path.resolve(this.uploadsDir);
    if (!target.startsWith(base + path.sep) && target !== base) {
      throw new Error("Invalid storage key path");
    }
    return target;
  }

  close(): void {
    this.db.close();
  }
}

export { canonicalDmScopeId };
