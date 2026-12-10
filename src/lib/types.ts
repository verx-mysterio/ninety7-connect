import type { PermissionKey } from "./permissions";

export type Role = "admin" | "staff";
export type UserStatus = "active" | "revoked";
export type ScopeType = "personal" | "room" | "dm";
export type ItemType = "text" | "image" | "video" | "pdf" | "file";
export type InviteKind = "join_user" | "link_device";

export interface CustomRole {
  id: string;
  name: string;
  description: string;
  baseRole: Role;
  permissions: PermissionKey[];
  isSystem: boolean;
  createdAt: string;
}

export interface Workspace {
  id: string;
  schoolName: string;
  createdAt: string;
}

export interface User {
  id: string;
  name: string;
  role: Role;
  customRoleId: string | null;
  roleName: string;
  permissions: PermissionKey[];
  title: string;
  status: UserStatus;
  hasPin?: boolean;
  createdAt: string;
  revokedAt: string | null;
}

export interface Device {
  id: string;
  userId: string;
  label: string;
  platform: string;
  lastSeenAt: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface Room {
  id: string;
  name: string;
  slug: string;
  description: string;
  isDefault: boolean;
  createdBy: string;
  createdAt: string;
}

export interface Invite {
  id: string;
  code: string;
  kind: InviteKind;
  label: string;
  role: Role;
  customRoleId: string | null;
  targetUserId: string | null;
  roomIds: string[];
  maxUses: number | null;
  useCount: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdBy: string;
  createdAt: string;
}

export interface ItemReactionSummary {
  reaction: string;
  count: number;
  userIds: string[];
  userNames: string[];
}

export interface Item {
  id: string;
  scopeType: ScopeType;
  scopeId: string;
  senderUserId: string;
  senderDeviceId: string | null;
  itemType: ItemType;
  textContent: string | null;
  fileName: string | null;
  fileSize: number | null;
  mimeType: string | null;
  storageKey: string | null;
  createdAt: string;
}

export interface ItemWithSender extends Item {
  senderName: string;
  senderTitle: string;
  senderDeviceLabel: string | null;
  reactions: ItemReactionSummary[];
}

export interface StorageUsage {
  usedBytes: number;
  quotaBytes: number;
  remainingBytes: number;
  remainingPercent: number;
}

export interface StaffWithDevices extends User {
  devices: Device[];
  roomIds: string[];
}

export interface SessionContext {
  workspace: Workspace;
  user: User;
  device: Device;
}

export interface BootstrapPayload {
  configured: boolean;
  authenticated: boolean;
  revoked?: boolean;
  storageMode: "local" | "supabase";
  storageUsage: StorageUsage | null;
  workspace: Workspace | null;
  user: User | null;
  device: Device | null;
  myDevices: Device[];
  rooms: Room[];
  staff: Array<Pick<User, "id" | "name" | "title" | "role" | "roleName" | "status">>;
}

export type RealtimeEvent =
  | { type: "connected"; deviceId: string; userId: string }
  | { type: "item:created"; item: ItemWithSender }
  | {
      type: "item:reacted";
      itemId: string;
      scopeType: ScopeType;
      scopeId: string;
      reactions: ItemReactionSummary[];
    }
  | { type: "item:deleted"; itemId: string; scopeType: ScopeType; scopeId: string }
  | { type: "device:revoked"; deviceId: string; userId: string }
  | { type: "user:revoked"; userId: string }
  | { type: "workspace:updated" };
