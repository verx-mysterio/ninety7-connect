import {
  ALL_PERMISSION_KEYS,
  DEFAULT_STAFF_PERMISSIONS,
  type PermissionKey,
} from "@/lib/permissions";
import type { CustomRole, Role } from "@/lib/types";

export const SYSTEM_ADMIN_ROLE_ID = "role_admin";
export const SYSTEM_STAFF_ROLE_ID = "role_staff";

export function getBuiltinRoles(now = new Date().toISOString()): CustomRole[] {
  return [
    {
      id: SYSTEM_ADMIN_ROLE_ID,
      name: "School Admin",
      description: "Full school control, roles, invites, rooms, and instant revocation",
      baseRole: "admin",
      permissions: [...ALL_PERMISSION_KEYS],
      isSystem: true,
      createdAt: now,
    },
    {
      id: SYSTEM_STAFF_ROLE_ID,
      name: "Staff Member",
      description: "Standard staff access for sharing text, files, and direct transfers",
      baseRole: "staff",
      permissions: [...DEFAULT_STAFF_PERMISSIONS],
      isSystem: true,
      createdAt: now,
    },
  ];
}

export const STARTER_CUSTOM_ROLES: Array<{
  id: string;
  name: string;
  description: string;
  baseRole: Role;
  permissions: PermissionKey[];
}> = [
  {
    id: "role_coordinator",
    name: "Office Coordinator",
    description: "Can create rooms, invite staff, and moderate room items",
    baseRole: "staff",
    permissions: [
      "send_text",
      "upload_files",
      "direct_messages",
      "delete_own_items",
      "delete_any_item",
      "create_rooms",
      "manage_invites",
    ],
  },
  {
    id: "role_viewer",
    name: "Notice Viewer",
    description: "Read-only access to view and download circulars and files in assigned rooms",
    baseRole: "staff",
    permissions: [],
  },
];

export function resolveUserRoleMeta(
  role: Role,
  customRoleId: string | null,
  roles: CustomRole[]
): { roleName: string; permissions: PermissionKey[] } {
  const byId = new Map(roles.map((r) => [r.id, r]));

  if (customRoleId && byId.has(customRoleId)) {
    const cr = byId.get(customRoleId)!;
    if (cr.baseRole === "admin" || role === "admin") {
      return { roleName: cr.name, permissions: [...ALL_PERMISSION_KEYS] };
    }
    return { roleName: cr.name, permissions: [...cr.permissions] };
  }

  if (role === "admin") {
    const adminRole = byId.get(SYSTEM_ADMIN_ROLE_ID);
    return {
      roleName: adminRole?.name || "School Admin",
      permissions: [...ALL_PERMISSION_KEYS],
    };
  }

  const staffRole = byId.get(SYSTEM_STAFF_ROLE_ID);
  return {
    roleName: staffRole?.name || "Staff Member",
    permissions: staffRole ? [...staffRole.permissions] : [...DEFAULT_STAFF_PERMISSIONS],
  };
}
