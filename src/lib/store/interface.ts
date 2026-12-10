import type { PermissionKey } from "@/lib/permissions";
import type {
  CustomRole,
  Device,
  Invite,
  InviteKind,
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
  listActiveStaff(): Promise<User[]>;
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
  createRoom(params: {
    name: string;
    description: string;
    createdBy: string;
    memberIds?: string[];
  }): Promise<Room>;
  setRoomMembers(roomId: string, userIds: string[]): Promise<void>;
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
    limit?: number;
  }): Promise<ItemWithSender[]>;
  getItemById(itemId: string): Promise<ItemWithSender | null>;
  createItem(params: CreateItemParams): Promise<ItemWithSender>;
  deleteItem(itemId: string): Promise<Item | null>;
  toggleReaction(params: {
    itemId: string;
    userId: string;
    reaction: string;
  }): Promise<ItemReactionSummary[]>;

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
