import type { PermissionKey } from "./permissions";

export type Role = "admin" | "staff";
export type UserStatus = "active" | "revoked";
export type ScopeType = "personal" | "room" | "dm";
export type ItemType = "text" | "image" | "video" | "audio" | "pdf" | "file";
export type InviteKind = "join_user" | "link_device";
export type TaskStatus = "pending" | "in_progress" | "done";
export type ActionFormType = "leave" | "repair" | "gate_pass";
export type ActionFormStatus = "pending" | "approved" | "rejected";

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
  autoExpireDays: number | null;
  announcementOnly?: boolean;
  encrypted?: boolean;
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

export interface ItemReceipt {
  userId: string;
  userName: string;
  seenAt: string;
  downloadedAt: string | null;
}

export interface ReplyPreview {
  id: string;
  senderName: string;
  itemType: ItemType;
  preview: string;
}

export interface ItemAck {
  userId: string;
  userName: string;
  ackedAt: string;
}

export interface PollOptionSummary {
  id: string;
  text: string;
  voterIds: string[];
  voterNames: string[];
}

export interface PollData {
  question: string;
  options: PollOptionSummary[];
}

export interface ShareLinkRecord {
  id: string;
  token: string;
  itemId: string;
  createdBy: string;
  hasPasscode?: boolean;
  expiresAt: string;
  createdAt: string;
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
  fileHash?: string | null;
  pinnedAt: string | null;
  pinnedBy: string | null;
  replyToItemId: string | null;
  forwardedFromName: string | null;
  allowAck?: boolean;
  poll?: PollData | null;
  editedAt?: string | null;
  scheduledFor?: string | null;
  taskAssigneeId?: string | null;
  taskStatus?: TaskStatus | null;
  taskDueAt?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  extractedText?: string | null;
  viewOnce?: boolean;
  viewOnceOpenedBy?: string[];
  formType?: ActionFormType | null;
  formStatus?: ActionFormStatus | null;
  formData?: Record<string, string> | null;
  formDecidedBy?: string | null;
  isEncrypted?: boolean;
  createdAt: string;
}

export interface ItemWithSender extends Item {
  senderName: string;
  senderTitle: string;
  senderRole: Role;
  senderRoleName: string;
  senderDeviceLabel: string | null;
  reactions: ItemReactionSummary[];
  receipts: ItemReceipt[];
  replyTo: ReplyPreview | null;
  acks: ItemAck[];
  starredByMe?: boolean;
  taskAssigneeName?: string | null;
  approvedByName?: string | null;
  formDecidedByName?: string | null;
  pendingOffline?: boolean;
}

export interface StorageUsage {
  usedBytes: number;
  quotaBytes: number;
  remainingBytes: number;
  remainingPercent: number;
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  actorName: string;
  action: string;
  targetLabel: string;
  details: string;
  createdAt: string;
}

export interface PushSubscriptionRecord {
  id: string;
  userId: string;
  deviceId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  createdAt: string;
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
  vapidPublicKey: string | null;
  supabaseUrl?: string | null;
  supabaseAnonKey?: string | null;
  unreadCounts: Record<string, number>;
  workspace: Workspace | null;
  user: User | null;
  device: Device | null;
  myDevices: Device[];
  rooms: Room[];
  staff: Array<
    Pick<User, "id" | "name" | "title" | "role" | "roleName" | "status"> & {
      lastSeenAt?: string | null;
    }
  >;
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
  | {
      type: "item:pinned";
      itemId: string;
      scopeType: ScopeType;
      scopeId: string;
      pinnedAt: string | null;
      pinnedBy: string | null;
    }
  | {
      type: "item:acked";
      itemId: string;
      scopeType: ScopeType;
      scopeId: string;
      acks: ItemAck[];
    }
  | {
      type: "item:voted";
      itemId: string;
      scopeType: ScopeType;
      scopeId: string;
      poll: PollData;
    }
  | {
      type: "typing";
      userId: string;
      userName: string;
      scopeType: ScopeType;
      scopeId: string;
    }
  | {
      type: "item:edited";
      itemId: string;
      scopeType: ScopeType;
      scopeId: string;
      textContent: string;
      editedAt: string;
    }
  | {
      type: "item:task";
      itemId: string;
      scopeType: ScopeType;
      scopeId: string;
      taskAssigneeId: string | null;
      taskAssigneeName: string | null;
      taskStatus: TaskStatus | null;
      taskDueAt: string | null;
    }
  | {
      type: "item:approved";
      itemId: string;
      scopeType: ScopeType;
      scopeId: string;
      approvedBy: string;
      approvedByName: string;
      approvedAt: string;
    }
  | {
      type: "item:form";
      itemId: string;
      scopeType: ScopeType;
      scopeId: string;
      formStatus: ActionFormStatus;
      formDecidedBy: string;
      formDecidedByName: string;
    }
  | {
      type: "item:burned";
      itemId: string;
      scopeType: ScopeType;
      scopeId: string;
      openedByUserId: string;
    }
  | {
      type: "nudge:ping";
      itemId: string;
      scopeType: ScopeType;
      scopeId: string;
      fromUserName: string;
      targetUserIds: string[];
      preview: string;
    }
  | { type: "item:deleted"; itemId: string; scopeType: ScopeType; scopeId: string }
  | { type: "device:revoked"; deviceId: string; userId: string }
  | { type: "user:revoked"; userId: string }
  | { type: "workspace:updated" };
