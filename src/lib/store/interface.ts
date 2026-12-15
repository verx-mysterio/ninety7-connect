import type { PermissionKey } from "@/lib/permissions";
import type {
  ActionFormStatus,
  ActionFormType,
  AuditLogEntry,
  CustomRole,
  Device,
  Invite,
  InviteKind,
  Item,
  ItemAck,
  ItemReactionSummary,
  ItemType,
  ItemWithSender,
  PollData,
  PushSubscriptionRecord,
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

export interface CreateInviteParams {
  kind: InviteKind;
  label: string;
  role: Role;
  customRoleId?: string | null;
  targetUserId?: string | null;
  roomIds: string[];
  maxUses: number | null;
  expiresInHours: number | null;
  createdBy: string;
}

export interface RedeemInviteParams {
  code: string;
  name?: string;
  title?: string;
  deviceLabel: string;
  platform: string;
}

export interface CreateItemParams {
  scopeType: ScopeType;
  scopeId: string;
  senderUserId: string;
  senderDeviceId: string;
  itemType: ItemType;
  textContent?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  mimeType?: string | null;
  storageKey?: string | null;
  fileHash?: string | null;
  replyToItemId?: string | null;
  forwardedFromName?: string | null;
  allowAck?: boolean;
  pollQuestion?: string | null;
  pollOptions?: string[];
  scheduledFor?: string | null;
  taskAssigneeId?: string | null;
  taskStatus?: TaskStatus | null;
  taskDueAt?: string | null;
  extractedText?: string | null;
  viewOnce?: boolean;
  formType?: ActionFormType | null;
  formData?: Record<string, string> | null;
  isEncrypted?: boolean;
}

export interface DataStore {
  readonly mode: "local" | "supabase";

  getWorkspace(): Promise<Workspace | null>;
  setupWorkspace(params: {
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
  }>;

  getSessionByTokenHash(
    tokenHash: string
  ): Promise<{ workspace: Workspace; user: User; device: Device } | { revoked: true } | null>;
  touchDeviceSeen(deviceId: string): Promise<void>;
  listMyDevices(userId: string): Promise<Device[]>;
  revokeDevice(deviceId: string): Promise<{ userId: string } | null>;
  renameDevice(deviceId: string, userId: string, label: string): Promise<Device | null>;

  getUserById(userId: string): Promise<User | null>;
  listActiveStaff(): Promise<Array<User & { lastSeenAt?: string | null }>>;
  listAllStaffWithDevices(): Promise<StaffWithDevices[]>;
  revokeUser(userId: string): Promise<string[]>;
  setUserRole(
    userId: string,
    params: { role: Role; customRoleId: string | null }
  ): Promise<User | null>;
  setUserPin(userId: string, pinHash: string | null): Promise<{ persistedToDb: boolean }>;
  verifyUserPin(userId: string, pinHash: string): Promise<{ valid: boolean; persistedToDb: boolean }>;
  getStorageUsage(): Promise<StorageUsage>;

  listRoles(): Promise<CustomRole[]>;
  createRole(params: {
    name: string;
    description: string;
    baseRole: Role;
    permissions: PermissionKey[];
  }): Promise<CustomRole>;
  updateRole(
    roleId: string,
    params: {
      name?: string;
      description?: string;
      baseRole?: Role;
      permissions?: PermissionKey[];
    }
  ): Promise<CustomRole | null>;
  deleteRole(roleId: string): Promise<boolean>;

  listRoomsForUser(userId: string, role: Role): Promise<Room[]>;
  listAllRooms(): Promise<Array<Room & { memberIds: string[] }>>;
  getRoomById(roomId: string): Promise<Room | null>;
  createRoom(params: {
    name: string;
    description: string;
    createdBy: string;
    memberIds?: string[];
    autoExpireDays?: number | null;
    announcementOnly?: boolean;
    encrypted?: boolean;
  }): Promise<Room>;
  setRoomMembers(roomId: string, userIds: string[]): Promise<void>;
  setRoomAutoExpire(roomId: string, autoExpireDays: number | null): Promise<void>;
  setRoomAnnouncementOnly(roomId: string, announcementOnly: boolean): Promise<void>;
  setRoomEncrypted(roomId: string, encrypted: boolean): Promise<void>;
  deleteRoom(roomId: string): Promise<boolean>;
  canAccessScope(
    userId: string,
    role: Role,
    scopeType: ScopeType,
    scopeId: string
  ): Promise<boolean>;

  createInvite(params: CreateInviteParams): Promise<Invite>;
  listInvites(): Promise<Invite[]>;
  revokeInvite(inviteId: string): Promise<boolean>;
  getInvitePreview(code: string): Promise<{
    valid: boolean;
    reason?: string;
    invite?: Invite;
    targetUserName?: string;
    schoolName?: string;
    roomNames?: string[];
  }>;
  redeemInvite(
    params: RedeemInviteParams
  ): Promise<{ ok: true; user: User; device: Device; rawToken: string } | { ok: false; error: string }>;

  listItems(params: {
    scopeType: ScopeType;
    scopeId: string;
    itemType?: ItemType | "all";
    query?: string;
    before?: string;
    since?: string;
    limit?: number;
    requesterUserId?: string;
  }): Promise<ItemWithSender[]>;
  getItemById(itemId: string): Promise<ItemWithSender | null>;
  createItem(params: CreateItemParams): Promise<ItemWithSender>;
  deleteItem(itemId: string): Promise<Item | null>;
  countStorageKeyRefs(storageKey: string): Promise<number>;
  toggleReaction(params: {
    itemId: string;
    userId: string;
    reaction: string;
  }): Promise<ItemReactionSummary[]>;
  toggleItemPin(
    itemId: string,
    userId: string
  ): Promise<{ pinnedAt: string | null; pinnedBy: string | null } | null>;
  forwardItem(params: {
    itemId: string;
    targetScopeType: ScopeType;
    targetScopeId: string;
    senderUserId: string;
    senderDeviceId: string;
  }): Promise<ItemWithSender | null>;
  toggleItemAck(itemId: string, userId: string): Promise<ItemAck[] | null>;
  votePoll(itemId: string, userId: string, optionId: string): Promise<PollData | null>;
  toggleItemStar(itemId: string, userId: string): Promise<boolean>;
  listStarredItems(userId: string): Promise<ItemWithSender[]>;
  createShareLink(params: {
    itemId: string;
    createdBy: string;
    expiresInHours: number;
    passcodeHash?: string | null;
  }): Promise<ShareLinkRecord>;
  getShareLinkByToken(token: string): Promise<{
    link: ShareLinkRecord;
    item: ItemWithSender;
    schoolName: string;
    passcodeHash?: string | null;
  } | null>;
  searchAllScopes(params: {
    userId: string;
    role: Role;
    query: string;
    limit?: number;
  }): Promise<ItemWithSender[]>;
  findStorageKeyByHash(fileHash: string): Promise<string | null>;
  editItemText(params: {
    itemId: string;
    userId: string;
    textContent: string;
  }): Promise<ItemWithSender | null>;
  hideItemForUser(itemId: string, userId: string): Promise<boolean>;
  setItemTask(params: {
    itemId: string;
    taskAssigneeId?: string | null;
    taskStatus?: TaskStatus | null;
    taskDueAt?: string | null;
  }): Promise<ItemWithSender | null>;
  listTasksForUser(userId: string, role: Role): Promise<ItemWithSender[]>;
  markItemApproved(
    itemId: string,
    approverUserId: string,
    opts?: { newStorageKey?: string | null; newFileSize?: number | null }
  ): Promise<ItemWithSender | null>;
  listPendingReaders(itemId: string): Promise<Array<{ userId: string; name: string; title: string }>>;
  markViewOnceOpened(
    itemId: string,
    userId: string
  ): Promise<{ openedNow: boolean; item: ItemWithSender | null }>;
  setItemFormDecision(params: {
    itemId: string;
    formStatus: Extract<ActionFormStatus, "approved" | "rejected">;
    decidedBy: string;
  }): Promise<ItemWithSender | null>;
  pruneOldItems(params: {
    olderThanDays: number;
    roomId?: string | null;
  }): Promise<{ deletedCount: number; freedBytes: number }>;
  listRoomItemsForExport(roomId: string): Promise<ItemWithSender[]>;

  markItemsSeen(itemIds: string[], userId: string): Promise<void>;
  markItemDownloaded(itemId: string, userId: string): Promise<void>;
  markChannelRead(userId: string, scopeType: ScopeType, scopeId: string): Promise<void>;
  getUnreadCounts(userId: string, role: Role): Promise<Record<string, number>>;

  listLargestFiles(limit?: number): Promise<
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
  >;
  runAutoExpireCleanup(): Promise<number>;

  savePushSubscription(params: {
    userId: string;
    deviceId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }): Promise<void>;
  listPushSubscriptionsForScope(
    scopeType: ScopeType,
    scopeId: string,
    excludeUserId?: string
  ): Promise<PushSubscriptionRecord[]>;
  deletePushSubscription(endpoint: string): Promise<void>;

  addAuditLog(params: {
    actorUserId: string | null;
    actorName: string;
    action: string;
    targetLabel: string;
    details?: string;
  }): Promise<void>;
  listAuditLogs(limit?: number): Promise<AuditLogEntry[]>;

  createUploadTarget(params: {
    fileName: string;
    mimeType: string;
    scopeType: ScopeType;
    scopeId: string;
  }): Promise<
    | { mode: "direct_local"; storageKey: string; uploadUrl: string }
    | { mode: "signed_supabase"; storageKey: string; uploadUrl: string }
  >;
  writeFileBytes(storageKey: string, bytes: Buffer, mimeType: string): Promise<void>;
  getFileReadTarget(
    storageKey: string,
    fileName: string
  ): Promise<
    | { mode: "local_path"; filePath: string }
    | { mode: "signed_url"; url: string }
  >;
  deleteStoredFile(storageKey: string): Promise<void>;
}
