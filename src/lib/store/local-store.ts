import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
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
        auto_expire_days integer,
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
        item_type text not null,
        text_content text,
        file_name text,
        file_size integer,
        mime_type text,
        storage_key text,
        pinned_at text,
        pinned_by text,
        reply_to_item_id text,
        forwarded_from_name text,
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

      create table if not exists item_receipts (
        item_id text not null references items(id) on delete cascade,
        user_id text not null references users(id) on delete cascade,
        seen_at text not null,
        downloaded_at text,
        primary key (item_id, user_id)
      );

      create index if not exists idx_item_receipts_item_id on item_receipts(item_id);

      create table if not exists channel_reads (
        user_id text not null references users(id) on delete cascade,
        scope_type text not null,
        scope_id text not null,
        last_read_at text not null,
        primary key (user_id, scope_type, scope_id)
      );

      create table if not exists push_subscriptions (
        id text primary key,
        user_id text not null references users(id) on delete cascade,
        device_id text not null references devices(id) on delete cascade,
        endpoint text not null unique,
        p256dh text not null,
        auth text not null,
        created_at text not null
      );

      create table if not exists audit_logs (
        id text primary key,
        actor_user_id text,
        actor_name text not null,
        action text not null,
        target_label text not null,
        details text not null default '',
        created_at text not null
      );

      create index if not exists idx_audit_logs_created on audit_logs(created_at desc);

      create table if not exists item_acks (
        item_id text not null references items(id) on delete cascade,
        user_id text not null references users(id) on delete cascade,
        acked_at text not null,
        primary key (item_id, user_id)
      );

      create table if not exists poll_votes (
        item_id text not null references items(id) on delete cascade,
        user_id text not null references users(id) on delete cascade,
        option_id text not null,
        created_at text not null,
        primary key (item_id, user_id)
      );

      create table if not exists item_stars (
        item_id text not null references items(id) on delete cascade,
        user_id text not null references users(id) on delete cascade,
        created_at text not null,
        primary key (item_id, user_id)
      );

      create table if not exists share_links (
        id text primary key,
        token text not null unique,
        item_id text not null references items(id) on delete cascade,
        created_by text not null references users(id) on delete cascade,
        passcode_hash text,
        expires_at text not null,
        created_at text not null
      );

      create table if not exists item_hides (
        item_id text not null references items(id) on delete cascade,
        user_id text not null references users(id) on delete cascade,
        hidden_at text not null,
        primary key (item_id, user_id)
      );
    `);

    this.migrateItemsConstraintIfNeeded();
    this.ensureColumn("users", "custom_role_id", "text references custom_roles(id) on delete set null");
    this.ensureColumn("users", "pin_hash", "text");
    this.ensureColumn("rooms", "auto_expire_days", "integer");
    this.ensureColumn("rooms", "announcement_only", "integer not null default 0");
    this.ensureColumn("rooms", "encrypted", "integer not null default 0");
    this.ensureColumn("invites", "custom_role_id", "text references custom_roles(id) on delete set null");
    this.ensureColumn("items", "pinned_at", "text");
    this.ensureColumn("items", "pinned_by", "text");
    this.ensureColumn("items", "reply_to_item_id", "text");
    this.ensureColumn("items", "forwarded_from_name", "text");
    this.ensureColumn("items", "allow_ack", "integer not null default 0");
    this.ensureColumn("items", "poll_data", "text");
    this.ensureColumn("items", "file_hash", "text");
    this.ensureColumn("items", "edited_at", "text");
    this.ensureColumn("items", "scheduled_for", "text");
    this.ensureColumn("items", "task_assignee_id", "text");
    this.ensureColumn("items", "task_status", "text");
    this.ensureColumn("items", "task_due_at", "text");
    this.ensureColumn("items", "approved_by", "text");
    this.ensureColumn("items", "approved_at", "text");
    this.ensureColumn("items", "extracted_text", "text");
    this.ensureColumn("items", "view_once", "integer not null default 0");
    this.ensureColumn("items", "view_once_opened_by", "text not null default '[]'");
    this.ensureColumn("items", "form_type", "text");
    this.ensureColumn("items", "form_status", "text");
    this.ensureColumn("items", "form_data", "text");
    this.ensureColumn("items", "form_decided_by", "text");
    this.ensureColumn("items", "is_encrypted", "integer not null default 0");
    this.ensureColumn("share_links", "passcode_hash", "text");
    this.seedBuiltinRoles();
  }

  private migrateItemsConstraintIfNeeded(): void {
    const row = this.db
      .prepare("select sql from sqlite_master where type = 'table' and name = 'items'")
      .get() as Record<string, unknown> | undefined;
    const sql = String(row?.sql || "");
    if (sql.includes("check (item_type in") && !sql.includes("'audio'")) {
      this.db.exec("PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE;");
      try {
        this.db.exec(`
          create table items_new (
            id text primary key,
            scope_type text not null check (scope_type in ('personal', 'room', 'dm')),
            scope_id text not null,
            sender_user_id text not null references users(id) on delete cascade,
            sender_device_id text references devices(id) on delete set null,
            item_type text not null,
            text_content text,
            file_name text,
            file_size integer,
            mime_type text,
            storage_key text,
            pinned_at text,
            pinned_by text,
            reply_to_item_id text,
            forwarded_from_name text,
            created_at text not null
          );
          insert into items_new (id, scope_type, scope_id, sender_user_id, sender_device_id, item_type, text_content, file_name, file_size, mime_type, storage_key, created_at)
          select id, scope_type, scope_id, sender_user_id, sender_device_id, item_type, text_content, file_name, file_size, mime_type, storage_key, created_at from items;
          drop table items;
          alter table items_new rename to items;
          create index if not exists idx_items_scope_created on items(scope_type, scope_id, created_at desc);
        `);
        this.db.exec("COMMIT");
      } catch (err) {
        this.db.exec("ROLLBACK");
        throw err;
      } finally {
        this.db.exec("PRAGMA foreign_keys = ON;");
      }
    }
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

  private getReceiptsMapSync(itemIds: string[]): Map<string, ItemReceipt[]> {
    const map = new Map<string, ItemReceipt[]>();
    if (itemIds.length === 0) return map;

    const placeholders = itemIds.map(() => "?").join(",");
    const rows = this.db
      .prepare(
        `select rc.item_id, rc.user_id, rc.seen_at, rc.downloaded_at, u.name as user_name
         from item_receipts rc
         join users u on u.id = rc.user_id
         where rc.item_id in (${placeholders})
         order by rc.seen_at asc`
      )
      .all(...itemIds) as Array<Record<string, unknown>>;

    for (const row of rows) {
      const itemId = String(row.item_id);
      let list = map.get(itemId);
      if (!list) {
        list = [];
        map.set(itemId, list);
      }
      list.push({
        userId: String(row.user_id),
        userName: String(row.user_name || "Staff"),
        seenAt: String(row.seen_at),
        downloadedAt: row.downloaded_at ? String(row.downloaded_at) : null,
      });
    }
    return map;
  }

  private getReplyPreviewsMapSync(replyIds: string[]): Map<string, ReplyPreview> {
    const map = new Map<string, ReplyPreview>();
    const cleanIds = Array.from(new Set(replyIds.filter(Boolean)));
    if (cleanIds.length === 0) return map;

    const placeholders = cleanIds.map(() => "?").join(",");
    const rows = this.db
      .prepare(
        `select i.id, i.item_type, i.text_content, i.file_name, u.name as sender_name
         from items i
         join users u on u.id = i.sender_user_id
         where i.id in (${placeholders})`
      )
      .all(...cleanIds) as Array<Record<string, unknown>>;

    for (const row of rows) {
      const preview = row.text_content
        ? String(row.text_content).slice(0, 90)
        : row.file_name
        ? String(row.file_name)
        : String(row.item_type);
      map.set(String(row.id), {
        id: String(row.id),
        senderName: String(row.sender_name || "Staff"),
        itemType: row.item_type as ItemType,
        preview,
      });
    }
    return map;
  }

  private getAcksMapSync(itemIds: string[]): Map<string, ItemAck[]> {
    const map = new Map<string, ItemAck[]>();
    if (itemIds.length === 0) return map;
    const placeholders = itemIds.map(() => "?").join(",");
    const rows = this.db
      .prepare(
        `select ia.item_id, ia.user_id, ia.acked_at, u.name as user_name
         from item_acks ia
         join users u on u.id = ia.user_id
         where ia.item_id in (${placeholders})
         order by ia.acked_at asc`
      )
      .all(...itemIds) as Array<Record<string, unknown>>;
    for (const row of rows) {
      const itemId = String(row.item_id);
      let list = map.get(itemId);
      if (!list) {
        list = [];
        map.set(itemId, list);
      }
      list.push({
        userId: String(row.user_id),
        userName: String(row.user_name || "Staff"),
        ackedAt: String(row.acked_at),
      });
    }
    return map;
  }

  private getPollVotesMapSync(
    itemIds: string[]
  ): Map<string, Map<string, Array<{ userId: string; userName: string }>>> {
    const map = new Map<string, Map<string, Array<{ userId: string; userName: string }>>>();
    if (itemIds.length === 0) return map;
    const placeholders = itemIds.map(() => "?").join(",");
    const rows = this.db
      .prepare(
        `select pv.item_id, pv.option_id, pv.user_id, u.name as user_name
         from poll_votes pv
         join users u on u.id = pv.user_id
         where pv.item_id in (${placeholders})
         order by pv.created_at asc`
      )
      .all(...itemIds) as Array<Record<string, unknown>>;
    for (const row of rows) {
      const itemId = String(row.item_id);
      const optId = String(row.option_id);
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
      voters.push({ userId: String(row.user_id), userName: String(row.user_name || "Staff") });
    }
    return map;
  }

  private getStarredSetSync(itemIds: string[], requesterUserId?: string): Set<string> {
    const set = new Set<string>();
    if (!requesterUserId || itemIds.length === 0) return set;
    const placeholders = itemIds.map(() => "?").join(",");
    const rows = this.db
      .prepare(
        `select item_id from item_stars where user_id = ? and item_id in (${placeholders})`
      )
      .all(requesterUserId, ...itemIds) as Array<Record<string, unknown>>;
    for (const row of rows) {
      set.add(String(row.item_id));
    }
    return set;
  }

  private mapItemWithSender(
    row: Record<string, unknown>,
    reactionsMap?: Map<string, ItemReactionSummary[]>,
    receiptsMap?: Map<string, ItemReceipt[]>,
    replyMap?: Map<string, ReplyPreview>,
    roles?: CustomRole[],
    acksMap?: Map<string, ItemAck[]>,
    pollVotesMap?: Map<string, Map<string, Array<{ userId: string; userName: string }>>>,
    starredSet?: Set<string>
  ): ItemWithSender {
    const id = String(row.id);
    const allRoles = roles || this.getRolesSync();
    const senderRole = (row.sender_role as Role) || "staff";
    const senderCustomRoleId = row.sender_custom_role_id ? String(row.sender_custom_role_id) : null;
    const senderRoleMeta = resolveUserRoleMeta(senderRole, senderCustomRoleId, allRoles);
    const replyId = row.reply_to_item_id ? String(row.reply_to_item_id) : null;

    let poll: PollData | null = null;
    if (row.poll_data) {
      try {
        const parsed =
          typeof row.poll_data === "string"
            ? (JSON.parse(row.poll_data) as {
                question: string;
                options: Array<{ id: string; text: string }>;
              })
            : (row.poll_data as { question: string; options: Array<{ id: string; text: string }> });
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

    const userNamesMap = new Map<string, string>();
    const allUserRows = this.db.prepare("select id, name from users").all() as Array<
      Record<string, unknown>
    >;
    for (const ur of allUserRows) {
      userNamesMap.set(String(ur.id), String(ur.name));
    }

    const taskAssigneeId = row.task_assignee_id ? String(row.task_assignee_id) : null;
    const approvedBy = row.approved_by ? String(row.approved_by) : null;
    const formDecidedBy = row.form_decided_by ? String(row.form_decided_by) : null;

    let viewOnceOpenedBy: string[] = [];
    if (row.view_once_opened_by) {
      try {
        const parsed = JSON.parse(String(row.view_once_opened_by));
        if (Array.isArray(parsed)) viewOnceOpenedBy = parsed.map(String);
      } catch {
        viewOnceOpenedBy = [];
      }
    }

    let formData: Record<string, string> | null = null;
    if (row.form_data) {
      try {
        const parsed = JSON.parse(String(row.form_data));
        if (parsed && typeof parsed === "object") formData = parsed as Record<string, string>;
      } catch {
        formData = null;
      }
    }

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
      fileHash: row.file_hash ? String(row.file_hash) : null,
      pinnedAt: row.pinned_at ? String(row.pinned_at) : null,
      pinnedBy: row.pinned_by ? String(row.pinned_by) : null,
      replyToItemId: replyId,
      forwardedFromName: row.forwarded_from_name ? String(row.forwarded_from_name) : null,
      allowAck: Boolean(row.allow_ack),
      poll,
      editedAt: row.edited_at ? String(row.edited_at) : null,
      scheduledFor: row.scheduled_for ? String(row.scheduled_for) : null,
      taskAssigneeId,
      taskAssigneeName: taskAssigneeId ? userNamesMap.get(taskAssigneeId) || "Staff" : null,
      taskStatus: (row.task_status as TaskStatus | null) || null,
      taskDueAt: row.task_due_at ? String(row.task_due_at) : null,
      approvedBy,
      approvedByName: approvedBy ? userNamesMap.get(approvedBy) || "Admin" : null,
      approvedAt: row.approved_at ? String(row.approved_at) : null,
      extractedText: row.extracted_text ? String(row.extracted_text) : null,
      viewOnce: Boolean(row.view_once),
      viewOnceOpenedBy,
      formType: (row.form_type as ActionFormType | null) || null,
      formStatus: (row.form_status as ActionFormStatus | null) || null,
      formData,
      formDecidedBy,
      formDecidedByName: formDecidedBy ? userNamesMap.get(formDecidedBy) || "Admin" : null,
      isEncrypted: Boolean(row.is_encrypted),
      createdAt: String(row.created_at),
      senderName: String(row.sender_name || "Staff"),
      senderTitle: String(row.sender_title || "Office Staff"),
      senderRole,
      senderRoleName: senderRoleMeta.roleName,
      senderDeviceLabel: row.sender_device_label ? String(row.sender_device_label) : null,
      reactions: reactionsMap?.get(id) || [],
      receipts: receiptsMap?.get(id) || [],
      replyTo: replyId ? replyMap?.get(replyId) || null : null,
      acks: acksMap?.get(id) || [],
      starredByMe: starredSet?.has(id) || false,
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
          autoExpireDays: null,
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

  async listActiveStaff(): Promise<Array<User & { lastSeenAt?: string | null }>> {
    const rows = this.db
      .prepare(
        `select u.*, max(case when d.revoked_at is null then d.last_seen_at else null end) as last_seen_at
         from users u
         left join devices d on d.user_id = u.id
         where u.status = 'active' and u.revoked_at is null
         group by u.id
         order by u.name asc`
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      ...this.mapUser(r),
      lastSeenAt: r.last_seen_at ? String(r.last_seen_at) : null,
    }));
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

  async getRoomById(roomId: string): Promise<Room | null> {
    const row = this.db.prepare("select * from rooms where id = ?").get(roomId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapRoom(row) : null;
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
    while (this.db.prepare("select 1 from rooms where slug = ?").get(slug)) {
      slug = `${baseSlug}-${suffix++}`;
    }

    const autoExpireDays =
      params.autoExpireDays && params.autoExpireDays > 0 ? Math.floor(params.autoExpireDays) : null;
    const announcementOnly = Boolean(params.announcementOnly);
    const encrypted = Boolean(params.encrypted);

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          "insert into rooms (id, name, slug, description, is_default, auto_expire_days, announcement_only, encrypted, created_by, created_at) values (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)"
        )
        .run(
          id,
          params.name.trim(),
          slug,
          params.description.trim(),
          autoExpireDays,
          announcementOnly ? 1 : 0,
          encrypted ? 1 : 0,
          params.createdBy,
          now
        );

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
      autoExpireDays,
      announcementOnly,
      encrypted,
      createdBy: params.createdBy,
      createdAt: now,
    };
  }

  async setRoomAutoExpire(roomId: string, autoExpireDays: number | null): Promise<void> {
    const days = autoExpireDays && autoExpireDays > 0 ? Math.floor(autoExpireDays) : null;
    this.db
      .prepare("update rooms set auto_expire_days = ? where id = ?")
      .run(days, roomId);
  }

  async setRoomAnnouncementOnly(roomId: string, announcementOnly: boolean): Promise<void> {
    this.db
      .prepare("update rooms set announcement_only = ? where id = ?")
      .run(announcementOnly ? 1 : 0, roomId);
  }

  async setRoomEncrypted(roomId: string, encrypted: boolean): Promise<void> {
    this.db
      .prepare("update rooms set encrypted = ? where id = ?")
      .run(encrypted ? 1 : 0, roomId);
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

  private hydrateItemRowsSync(
    rows: Array<Record<string, unknown>>,
    requesterUserId?: string
  ): ItemWithSender[] {
    const itemIds = rows.map((r) => String(r.id));
    const replyIds = rows.map((r) => (r.reply_to_item_id ? String(r.reply_to_item_id) : ""));
    const reactionsMap = this.getReactionsMapSync(itemIds);
    const receiptsMap = this.getReceiptsMapSync(itemIds);
    const replyMap = this.getReplyPreviewsMapSync(replyIds);
    const acksMap = this.getAcksMapSync(itemIds);
    const pollVotesMap = this.getPollVotesMapSync(itemIds);
    const starredSet = this.getStarredSetSync(itemIds, requesterUserId);
    const roles = this.getRolesSync();
    return rows.map((r) =>
      this.mapItemWithSender(
        r,
        reactionsMap,
        receiptsMap,
        replyMap,
        roles,
        acksMap,
        pollVotesMap,
        starredSet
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
    const conditions = ["i.scope_type = ?", "i.scope_id = ?"];
    const args: Array<string | number> = [params.scopeType, params.scopeId];

    if (params.before) {
      conditions.push("i.created_at < ?");
      args.push(params.before);
    }

    if (params.since) {
      conditions.push("i.created_at > ?");
      args.push(params.since);
    }

    if (params.requesterUserId) {
      const nowIso = new Date().toISOString();
      conditions.push(
        "not exists (select 1 from item_hides ih where ih.item_id = i.id and ih.user_id = ?)"
      );
      args.push(params.requesterUserId);
      conditions.push(
        "(i.scheduled_for is null or i.scheduled_for <= ? or i.sender_user_id = ?)"
      );
      args.push(nowIso, params.requesterUserId);
    } else {
      const nowIso = new Date().toISOString();
      conditions.push("(i.scheduled_for is null or i.scheduled_for <= ?)");
      args.push(nowIso);
    }

    if (params.itemType && params.itemType !== "all") {
      conditions.push("i.item_type = ?");
      args.push(params.itemType);
    }

    if (params.query && params.query.trim()) {
      const q = `%${params.query.trim().toLowerCase()}%`;
      conditions.push(
        "(lower(coalesce(i.text_content, '')) like ? or lower(coalesce(i.file_name, '')) like ? or lower(coalesce(i.extracted_text, '')) like ? or lower(u.name) like ?)"
      );
      args.push(q, q, q, q);
    }

    const limit = Math.min(Math.max(params.limit || 50, 1), 300);
    args.push(limit);

    const rows = this.db
      .prepare(
        `select i.*, u.name as sender_name, u.title as sender_title, u.role as sender_role, u.custom_role_id as sender_custom_role_id, d.label as sender_device_label
         from items i
         join users u on u.id = i.sender_user_id
         left join devices d on d.id = i.sender_device_id
         where ${conditions.join(" and ")}
         order by i.created_at desc
         limit ?`
      )
      .all(...args) as Array<Record<string, unknown>>;

    return this.hydrateItemRowsSync(rows, params.requesterUserId);
  }

  async getItemById(itemId: string): Promise<ItemWithSender | null> {
    const row = this.db
      .prepare(
        `select i.*, u.name as sender_name, u.title as sender_title, u.role as sender_role, u.custom_role_id as sender_custom_role_id, d.label as sender_device_label
         from items i
         join users u on u.id = i.sender_user_id
         left join devices d on d.id = i.sender_device_id
         where i.id = ?`
      )
      .get(itemId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.hydrateItemRowsSync([row])[0] || null;
  }

  async createItem(params: CreateItemParams): Promise<ItemWithSender> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const pollJson =
      params.pollQuestion && params.pollOptions && params.pollOptions.length >= 2
        ? JSON.stringify({
            question: params.pollQuestion.trim(),
            options: params.pollOptions.map((opt, idx) => ({
              id: `opt_${idx + 1}`,
              text: opt.trim(),
            })),
          })
        : null;

    this.db
      .prepare(
        `insert into items
         (id, scope_type, scope_id, sender_user_id, sender_device_id, item_type, text_content, file_name, file_size, mime_type, storage_key, file_hash, reply_to_item_id, forwarded_from_name, allow_ack, poll_data, scheduled_for, task_assignee_id, task_status, task_due_at, extracted_text, view_once, view_once_opened_by, form_type, form_status, form_data, is_encrypted, created_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?)`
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
        params.fileHash || null,
        params.replyToItemId || null,
        params.forwardedFromName || null,
        params.allowAck ? 1 : 0,
        pollJson,
        params.scheduledFor || null,
        params.taskAssigneeId || null,
        params.taskAssigneeId ? params.taskStatus || "pending" : params.taskStatus || null,
        params.taskDueAt || null,
        params.extractedText || null,
        params.viewOnce ? 1 : 0,
        params.formType || null,
        params.formType ? "pending" : null,
        params.formData ? JSON.stringify(params.formData) : null,
        params.isEncrypted ? 1 : 0,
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

  async countStorageKeyRefs(storageKey: string): Promise<number> {
    const row = this.db
      .prepare("select count(*) as cnt from items where storage_key = ?")
      .get(storageKey) as Record<string, unknown> | undefined;
    return Number(row?.cnt || 0);
  }

  async toggleItemPin(
    itemId: string,
    userId: string
  ): Promise<{ pinnedAt: string | null; pinnedBy: string | null } | null> {
    const row = this.db.prepare("select pinned_at from items where id = ?").get(itemId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    const pinnedAt = row.pinned_at ? null : new Date().toISOString();
    const pinnedBy = pinnedAt ? userId : null;
    this.db
      .prepare("update items set pinned_at = ?, pinned_by = ? where id = ?")
      .run(pinnedAt, pinnedBy, itemId);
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
    const stmt = this.db.prepare(
      "insert or ignore into item_receipts (item_id, user_id, seen_at) values (?, ?, ?)"
    );
    for (const id of itemIds) {
      stmt.run(id, userId, now);
    }
  }

  async markItemDownloaded(itemId: string, userId: string): Promise<void> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `insert into item_receipts (item_id, user_id, seen_at, downloaded_at)
         values (?, ?, ?, ?)
         on conflict(item_id, user_id) do update set downloaded_at = excluded.downloaded_at`
      )
      .run(itemId, userId, now, now);
  }

  async markChannelRead(userId: string, scopeType: ScopeType, scopeId: string): Promise<void> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `insert into channel_reads (user_id, scope_type, scope_id, last_read_at)
         values (?, ?, ?, ?)
         on conflict(user_id, scope_type, scope_id) do update set last_read_at = excluded.last_read_at`
      )
      .run(userId, scopeType, scopeId, now);
  }

  async getUnreadCounts(userId: string, role: Role): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    const reads = this.db
      .prepare("select scope_type, scope_id, last_read_at from channel_reads where user_id = ?")
      .all(userId) as Array<Record<string, unknown>>;
    const readMap = new Map<string, string>();
    for (const r of reads) {
      readMap.set(`${r.scope_type}:${r.scope_id}`, String(r.last_read_at));
    }

    const rooms = await this.listRoomsForUser(userId, role);
    for (const room of rooms) {
      const key = `room:${room.id}`;
      const since = readMap.get(key) || "1970-01-01T00:00:00.000Z";
      const row = this.db
        .prepare(
          "select count(*) as cnt from items where scope_type = 'room' and scope_id = ? and created_at > ? and sender_user_id != ?"
        )
        .get(room.id, since, userId) as Record<string, unknown> | undefined;
      const cnt = Number(row?.cnt || 0);
      if (cnt > 0) counts[key] = cnt;
    }

    const staff = await this.listActiveStaff();
    for (const member of staff) {
      if (member.id === userId) continue;
      const dmId = canonicalDmScopeId(userId, member.id);
      const key = `dm:${dmId}`;
      const since = readMap.get(key) || "1970-01-01T00:00:00.000Z";
      const row = this.db
        .prepare(
          "select count(*) as cnt from items where scope_type = 'dm' and scope_id = ? and created_at > ? and sender_user_id != ?"
        )
        .get(dmId, since, userId) as Record<string, unknown> | undefined;
      const cnt = Number(row?.cnt || 0);
      if (cnt > 0) counts[key] = cnt;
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
    const rows = this.db
      .prepare(
        `select i.id, i.file_name, i.file_size, i.scope_type, i.scope_id, i.created_at, i.pinned_at, u.name as sender_name
         from items i
         join users u on u.id = i.sender_user_id
         where i.storage_key is not null and i.file_size is not null
         order by i.file_size desc
         limit ?`
      )
      .all(limit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      fileName: String(r.file_name || "file"),
      fileSize: Number(r.file_size || 0),
      scopeType: r.scope_type as ScopeType,
      scopeId: String(r.scope_id),
      senderName: String(r.sender_name || "Staff"),
      createdAt: String(r.created_at),
      pinnedAt: r.pinned_at ? String(r.pinned_at) : null,
    }));
  }

  async runAutoExpireCleanup(): Promise<number> {
    const rooms = this.db
      .prepare("select id, auto_expire_days from rooms where auto_expire_days is not null and auto_expire_days > 0")
      .all() as Array<Record<string, unknown>>;

    let removed = 0;
    for (const room of rooms) {
      const days = Number(room.auto_expire_days);
      const cutoff = new Date(Date.now() - days * 86400 * 1000).toISOString();
      const expired = this.db
        .prepare(
          "select id, storage_key from items where scope_type = 'room' and scope_id = ? and pinned_at is null and created_at < ?"
        )
        .all(String(room.id), cutoff) as Array<Record<string, unknown>>;

      for (const item of expired) {
        this.db.prepare("delete from items where id = ?").run(String(item.id));
        removed++;
        if (item.storage_key) {
          const refs = await this.countStorageKeyRefs(String(item.storage_key));
          if (refs === 0) {
            await this.deleteStoredFile(String(item.storage_key));
          }
        }
      }
    }
    return removed;
  }

  async savePushSubscription(params: {
    userId: string;
    deviceId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }): Promise<void> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `insert into push_subscriptions (id, user_id, device_id, endpoint, p256dh, auth, created_at)
         values (?, ?, ?, ?, ?, ?, ?)
         on conflict(endpoint) do update set user_id = excluded.user_id, device_id = excluded.device_id, p256dh = excluded.p256dh, auth = excluded.auth`
      )
      .run(id, params.userId, params.deviceId, params.endpoint, params.p256dh, params.auth, now);
  }

  async listPushSubscriptionsForScope(
    scopeType: ScopeType,
    scopeId: string,
    excludeUserId?: string
  ): Promise<PushSubscriptionRecord[]> {
    let userIds: string[] = [];
    if (scopeType === "personal") {
      userIds = [scopeId];
    } else if (scopeType === "dm") {
      userIds = scopeId.split("__").filter((u) => u && u !== excludeUserId);
    } else if (scopeType === "room") {
      const members = this.db
        .prepare("select user_id from room_members where room_id = ?")
        .all(scopeId) as Array<Record<string, unknown>>;
      const admins = this.db
        .prepare("select id from users where role = 'admin' and status = 'active'")
        .all() as Array<Record<string, unknown>>;
      userIds = Array.from(
        new Set([...members.map((m) => String(m.user_id)), ...admins.map((a) => String(a.id))])
      ).filter((u) => u !== excludeUserId);
    }
    if (userIds.length === 0) return [];
    const placeholders = userIds.map(() => "?").join(",");
    const rows = this.db
      .prepare(
        `select ps.* from push_subscriptions ps
         join devices d on d.id = ps.device_id
         where ps.user_id in (${placeholders}) and d.revoked_at is null`
      )
      .all(...userIds) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      deviceId: String(r.device_id),
      endpoint: String(r.endpoint),
      p256dh: String(r.p256dh),
      auth: String(r.auth),
      createdAt: String(r.created_at),
    }));
  }

  async deletePushSubscription(endpoint: string): Promise<void> {
    this.db.prepare("delete from push_subscriptions where endpoint = ?").run(endpoint);
  }

  async addAuditLog(params: {
    actorUserId: string | null;
    actorName: string;
    action: string;
    targetLabel: string;
    details?: string;
  }): Promise<void> {
    this.db
      .prepare(
        "insert into audit_logs (id, actor_user_id, actor_name, action, target_label, details, created_at) values (?, ?, ?, ?, ?, ?, ?)"
      )
      .run(
        crypto.randomUUID(),
        params.actorUserId,
        params.actorName,
        params.action,
        params.targetLabel,
        params.details || "",
        new Date().toISOString()
      );
  }

  async listAuditLogs(limit = 60): Promise<AuditLogEntry[]> {
    const rows = this.db
      .prepare("select * from audit_logs order by created_at desc limit ?")
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      actorUserId: r.actor_user_id ? String(r.actor_user_id) : null,
      actorName: String(r.actor_name),
      action: String(r.action),
      targetLabel: String(r.target_label),
      details: String(r.details || ""),
      createdAt: String(r.created_at),
    }));
  }

  async toggleItemAck(itemId: string, userId: string): Promise<ItemAck[] | null> {
    const row = this.db.prepare("select id from items where id = ?").get(itemId);
    if (!row) return null;
    const existing = this.db
      .prepare("select 1 from item_acks where item_id = ? and user_id = ?")
      .get(itemId, userId);
    if (existing) {
      this.db
        .prepare("delete from item_acks where item_id = ? and user_id = ?")
        .run(itemId, userId);
    } else {
      this.db
        .prepare("insert into item_acks (item_id, user_id, acked_at) values (?, ?, ?)")
        .run(itemId, userId, new Date().toISOString());
    }
    return this.getAcksMapSync([itemId]).get(itemId) || [];
  }

  async votePoll(itemId: string, userId: string, optionId: string): Promise<PollData | null> {
    const row = this.db.prepare("select poll_data from items where id = ?").get(itemId) as
      | Record<string, unknown>
      | undefined;
    if (!row || !row.poll_data) return null;
    this.db
      .prepare(
        `insert into poll_votes (item_id, user_id, option_id, created_at)
         values (?, ?, ?, ?)
         on conflict(item_id, user_id) do update set option_id = excluded.option_id`
      )
      .run(itemId, userId, optionId, new Date().toISOString());
    const item = await this.getItemById(itemId);
    return item?.poll || null;
  }

  async toggleItemStar(itemId: string, userId: string): Promise<boolean> {
    const existing = this.db
      .prepare("select 1 from item_stars where item_id = ? and user_id = ?")
      .get(itemId, userId);
    if (existing) {
      this.db
        .prepare("delete from item_stars where item_id = ? and user_id = ?")
        .run(itemId, userId);
      return false;
    }
    this.db
      .prepare("insert into item_stars (item_id, user_id, created_at) values (?, ?, ?)")
      .run(itemId, userId, new Date().toISOString());
    return true;
  }

  async listStarredItems(userId: string): Promise<ItemWithSender[]> {
    const rows = this.db
      .prepare(
        `select i.*, u.name as sender_name, u.title as sender_title, u.role as sender_role, u.custom_role_id as sender_custom_role_id, d.label as sender_device_label
         from item_stars s
         join items i on i.id = s.item_id
         join users u on u.id = i.sender_user_id
         left join devices d on d.id = i.sender_device_id
         where s.user_id = ?
         order by s.created_at desc
         limit 100`
      )
      .all(userId) as Array<Record<string, unknown>>;
    return this.hydrateItemRowsSync(rows, userId);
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
    this.db
      .prepare(
        "insert into share_links (id, token, item_id, created_by, passcode_hash, expires_at, created_at) values (?, ?, ?, ?, ?, ?, ?)"
      )
      .run(
        id,
        token,
        params.itemId,
        params.createdBy,
        params.passcodeHash || null,
        expiresAt,
        createdAt
      );
    return {
      id,
      token,
      itemId: params.itemId,
      createdBy: params.createdBy,
      hasPasscode: Boolean(params.passcodeHash),
      expiresAt,
      createdAt,
    };
  }

  async getShareLinkByToken(token: string): Promise<{
    link: ShareLinkRecord;
    item: ItemWithSender;
    schoolName: string;
    passcodeHash?: string | null;
  } | null> {
    const row = this.db
      .prepare("select * from share_links where token = ?")
      .get(token) as Record<string, unknown> | undefined;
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
        hasPasscode: Boolean(passcodeHash),
        expiresAt: String(row.expires_at),
        createdAt: String(row.created_at),
      },
      item,
      schoolName: ws?.schoolName || "Ninety7 Connect",
      passcodeHash,
    };
  }

  async findStorageKeyByHash(fileHash: string): Promise<string | null> {
    if (!fileHash) return null;
    const row = this.db
      .prepare(
        "select storage_key from items where file_hash = ? and storage_key is not null limit 1"
      )
      .get(fileHash) as Record<string, unknown> | undefined;
    return row?.storage_key ? String(row.storage_key) : null;
  }

  async editItemText(params: {
    itemId: string;
    userId: string;
    textContent: string;
  }): Promise<ItemWithSender | null> {
    const row = this.db
      .prepare("select sender_user_id, created_at from items where id = ?")
      .get(params.itemId) as Record<string, unknown> | undefined;
    if (!row || String(row.sender_user_id) !== params.userId) return null;
    const ageMs = Date.now() - new Date(String(row.created_at)).getTime();
    if (ageMs > 15 * 60_000) return null;
    const editedAt = new Date().toISOString();
    this.db
      .prepare("update items set text_content = ?, edited_at = ? where id = ?")
      .run(params.textContent.trim(), editedAt, params.itemId);
    return this.getItemById(params.itemId);
  }

  async hideItemForUser(itemId: string, userId: string): Promise<boolean> {
    this.db
      .prepare("insert or ignore into item_hides (item_id, user_id, hidden_at) values (?, ?, ?)")
      .run(itemId, userId, new Date().toISOString());
    return true;
  }

  async setItemTask(params: {
    itemId: string;
    taskAssigneeId?: string | null;
    taskStatus?: TaskStatus | null;
    taskDueAt?: string | null;
  }): Promise<ItemWithSender | null> {
    const existing = await this.getItemById(params.itemId);
    if (!existing) return null;
    const nextAssignee =
      params.taskAssigneeId !== undefined ? params.taskAssigneeId : existing.taskAssigneeId || null;
    const nextStatus =
      params.taskStatus !== undefined ? params.taskStatus : existing.taskStatus || "pending";
    const nextDue = params.taskDueAt !== undefined ? params.taskDueAt : existing.taskDueAt || null;
    this.db
      .prepare(
        "update items set task_assignee_id = ?, task_status = ?, task_due_at = ? where id = ?"
      )
      .run(nextAssignee, nextStatus, nextDue, params.itemId);
    return this.getItemById(params.itemId);
  }

  async listTasksForUser(userId: string, role: Role): Promise<ItemWithSender[]> {
    const rooms = await this.listRoomsForUser(userId, role);
    const staff = await this.listActiveStaff();
    const roomIds = rooms.map((r) => r.id);
    const dmIds = staff
      .filter((s) => s.id !== userId)
      .map((s) => canonicalDmScopeId(userId, s.id));

    const scopeClauses: string[] = ["(i.scope_type = 'personal' and i.scope_id = ?)"];
    const scopeArgs: Array<string | number> = [userId];
    if (roomIds.length > 0) {
      scopeClauses.push(`(i.scope_type = 'room' and i.scope_id in (${roomIds.map(() => "?").join(",")}))`);
      scopeArgs.push(...roomIds);
    }
    if (dmIds.length > 0) {
      scopeClauses.push(`(i.scope_type = 'dm' and i.scope_id in (${dmIds.map(() => "?").join(",")}))`);
      scopeArgs.push(...dmIds);
    }

    const rows = this.db
      .prepare(
        `select i.*, u.name as sender_name, u.title as sender_title, u.role as sender_role, u.custom_role_id as sender_custom_role_id, d.label as sender_device_label
         from items i
         join users u on u.id = i.sender_user_id
         left join devices d on d.id = i.sender_device_id
         where (${scopeClauses.join(" or ")})
           and i.task_status is not null
         order by case i.task_status when 'pending' then 0 when 'in_progress' then 1 else 2 end, i.created_at desc
         limit 100`
      )
      .all(...scopeArgs) as Array<Record<string, unknown>>;

    return this.hydrateItemRowsSync(rows, userId);
  }

  async markItemApproved(
    itemId: string,
    approverUserId: string,
    opts?: { newStorageKey?: string | null; newFileSize?: number | null }
  ): Promise<ItemWithSender | null> {
    const existing = await this.getItemById(itemId);
    if (!existing) return null;
    const now = new Date().toISOString();
    if (opts?.newStorageKey) {
      this.db
        .prepare(
          "update items set approved_by = ?, approved_at = ?, storage_key = ?, file_size = coalesce(?, file_size) where id = ?"
        )
        .run(approverUserId, now, opts.newStorageKey, opts.newFileSize ?? null, itemId);
    } else {
      this.db
        .prepare("update items set approved_by = ?, approved_at = ? where id = ?")
        .run(approverUserId, now, itemId);
    }
    return this.getItemById(itemId);
  }

  async listPendingReaders(
    itemId: string
  ): Promise<Array<{ userId: string; name: string; title: string }>> {
    const item = await this.getItemById(itemId);
    if (!item || item.scopeType === "personal") return [];

    let candidateUsers: Array<{ userId: string; name: string; title: string }> = [];
    if (item.scopeType === "dm") {
      const peerIds = item.scopeId.split("__").filter((u) => u && u !== item.senderUserId);
      if (peerIds.length > 0) {
        const rows = this.db
          .prepare(
            `select id, name, title from users where status = 'active' and id in (${peerIds
              .map(() => "?")
              .join(",")})`
          )
          .all(...peerIds) as Array<Record<string, unknown>>;
        candidateUsers = rows.map((r) => ({
          userId: String(r.id),
          name: String(r.name),
          title: String(r.title || "Staff"),
        }));
      }
    } else {
      const rows = this.db
        .prepare(
          `select distinct u.id, u.name, u.title
           from users u
           left join room_members rm on rm.user_id = u.id and rm.room_id = ?
           where u.status = 'active' and u.id != ? and (u.role = 'admin' or rm.user_id is not null)`
        )
        .all(item.scopeId, item.senderUserId) as Array<Record<string, unknown>>;
      candidateUsers = rows.map((r) => ({
        userId: String(r.id),
        name: String(r.name),
        title: String(r.title || "Staff"),
      }));
    }

    const doneIds = new Set<string>(item.receipts.map((r) => r.userId));
    if (item.allowAck) {
      const ackSet = new Set<string>(item.acks.map((a) => a.userId));
      return candidateUsers.filter((u) => !ackSet.has(u.userId));
    }
    return candidateUsers.filter((u) => !doneIds.has(u.userId));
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
    this.db
      .prepare("update items set view_once_opened_by = ? where id = ?")
      .run(JSON.stringify(nextOpened), itemId);
    const updated = await this.getItemById(itemId);
    return { openedNow: true, item: updated };
  }

  async setItemFormDecision(params: {
    itemId: string;
    formStatus: Extract<ActionFormStatus, "approved" | "rejected">;
    decidedBy: string;
  }): Promise<ItemWithSender | null> {
    this.db
      .prepare("update items set form_status = ?, form_decided_by = ? where id = ?")
      .run(params.formStatus, params.decidedBy, params.itemId);
    return this.getItemById(params.itemId);
  }

  async pruneOldItems(params: {
    olderThanDays: number;
    roomId?: string | null;
  }): Promise<{ deletedCount: number; freedBytes: number }> {
    const cutoff = new Date(
      Date.now() - Math.max(1, params.olderThanDays) * 86_400_000
    ).toISOString();
    const rows = params.roomId
      ? (this.db
          .prepare(
            `select i.id, i.storage_key, coalesce(i.file_size, 0) as file_size
             from items i
             where i.scope_type = 'room' and i.scope_id = ? and i.pinned_at is null and i.created_at < ?
               and not exists (select 1 from item_stars s where s.item_id = i.id)`
          )
          .all(params.roomId, cutoff) as Array<Record<string, unknown>>)
      : (this.db
          .prepare(
            `select i.id, i.storage_key, coalesce(i.file_size, 0) as file_size
             from items i
             where i.pinned_at is null and i.created_at < ?
               and not exists (select 1 from item_stars s where s.item_id = i.id)`
          )
          .all(cutoff) as Array<Record<string, unknown>>);

    let deletedCount = 0;
    let freedBytes = 0;
    for (const r of rows) {
      const id = String(r.id);
      const key = r.storage_key ? String(r.storage_key) : null;
      const size = Number(r.file_size || 0);
      this.db.prepare("delete from items where id = ?").run(id);
      deletedCount++;
      freedBytes += size;
      if (key) {
        const refs = await this.countStorageKeyRefs(key);
        if (refs === 0) {
          await this.deleteStoredFile(key);
        }
      }
    }
    return { deletedCount, freedBytes };
  }

  async searchAllScopes(params: {
    userId: string;
    role: Role;
    query: string;
    limit?: number;
  }): Promise<ItemWithSender[]> {
    const clean = params.query.trim().toLowerCase();
    if (!clean) return [];
    const needle = `%${clean}%`;
    const rooms = await this.listRoomsForUser(params.userId, params.role);
    const staff = await this.listActiveStaff();
    const roomIds = rooms.map((r) => r.id);
    const dmIds = staff
      .filter((s) => s.id !== params.userId)
      .map((s) => canonicalDmScopeId(params.userId, s.id));

    const scopeClauses: string[] = ["(i.scope_type = 'personal' and i.scope_id = ?)"];
    const scopeArgs: Array<string | number> = [params.userId];
    if (roomIds.length > 0) {
      scopeClauses.push(`(i.scope_type = 'room' and i.scope_id in (${roomIds.map(() => "?").join(",")}))`);
      scopeArgs.push(...roomIds);
    }
    if (dmIds.length > 0) {
      scopeClauses.push(`(i.scope_type = 'dm' and i.scope_id in (${dmIds.map(() => "?").join(",")}))`);
      scopeArgs.push(...dmIds);
    }

    const rows = this.db
      .prepare(
        `select i.*, u.name as sender_name, u.title as sender_title, u.role as sender_role, u.custom_role_id as sender_custom_role_id, d.label as sender_device_label
         from items i
         join users u on u.id = i.sender_user_id
         left join devices d on d.id = i.sender_device_id
         where (${scopeClauses.join(" or ")})
           and (lower(coalesce(i.text_content, '')) like ? or lower(coalesce(i.file_name, '')) like ? or lower(coalesce(i.extracted_text, '')) like ? or lower(u.name) like ?)
         order by i.created_at desc
         limit ?`
      )
      .all(...scopeArgs, needle, needle, needle, needle, params.limit || 40) as Array<Record<string, unknown>>;

    return this.hydrateItemRowsSync(rows, params.userId);
  }

  async listRoomItemsForExport(roomId: string): Promise<ItemWithSender[]> {
    const rows = this.db
      .prepare(
        `select i.*, u.name as sender_name, u.title as sender_title, u.role as sender_role, u.custom_role_id as sender_custom_role_id, d.label as sender_device_label
         from items i
         join users u on u.id = i.sender_user_id
         left join devices d on d.id = i.sender_device_id
         where i.scope_type = 'room' and i.scope_id = ?
         order by i.created_at asc
         limit 1000`
      )
      .all(roomId) as Array<Record<string, unknown>>;
    return this.hydrateItemRowsSync(rows);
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
