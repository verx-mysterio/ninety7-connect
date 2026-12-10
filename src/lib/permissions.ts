export type PermissionKey =
  | "send_text"
  | "upload_files"
  | "delete_own_items"
  | "delete_any_item"
  | "create_rooms"
  | "manage_invites"
  | "manage_staff"
  | "manage_roles"
  | "direct_messages";

export interface PermissionMeta {
  key: PermissionKey;
  label: string;
  description: string;
}

export const ALL_PERMISSIONS: PermissionMeta[] = [
  {
    key: "send_text",
    label: "Send Text & Links",
    description: "Post text snippets, circulars, and links into channels",
  },
  {
    key: "upload_files",
    label: "Upload Photos, Videos & Files",
    description: "Share photos, videos, PDFs, and documents",
  },
  {
    key: "direct_messages",
    label: "Direct Staff Transfers",
    description: "Send 1-on-1 messages and files directly to staff",
  },
  {
    key: "delete_own_items",
    label: "Delete Own Items",
    description: "Remove text or files they uploaded themselves",
  },
  {
    key: "delete_any_item",
    label: "Moderate Any Item",
    description: "Delete items sent by anyone in accessible rooms",
  },
  {
    key: "create_rooms",
    label: "Manage Office Rooms",
    description: "Create, edit members, and delete office rooms",
  },
  {
    key: "manage_invites",
    label: "Manage QR Invites",
    description: "Generate and revoke staff invite links & QR codes",
  },
  {
    key: "manage_staff",
    label: "Manage Staff & Devices",
    description: "Kick devices or remove staff members",
  },
  {
    key: "manage_roles",
    label: "Manage Roles & Permissions",
    description: "Create custom roles and change staff role assignments",
  },
];

export const DEFAULT_STAFF_PERMISSIONS: PermissionKey[] = [
  "send_text",
  "upload_files",
  "direct_messages",
  "delete_own_items",
];

export const ALL_PERMISSION_KEYS: PermissionKey[] = ALL_PERMISSIONS.map((p) => p.key);

export function normalizePermissions(input: unknown): PermissionKey[] {
  if (!Array.isArray(input)) return [...DEFAULT_STAFF_PERMISSIONS];
  const validSet = new Set<string>(ALL_PERMISSION_KEYS);
  return Array.from(new Set(input.map(String).filter((k) => validSet.has(k)))) as PermissionKey[];
}

export function hasAnyAdminPermission(permissions: PermissionKey[]): boolean {
  return (
    permissions.includes("create_rooms") ||
    permissions.includes("manage_invites") ||
    permissions.includes("manage_staff") ||
    permissions.includes("manage_roles")
  );
}
