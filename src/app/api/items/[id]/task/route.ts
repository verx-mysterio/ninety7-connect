import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";
import type { TaskStatus } from "@/lib/types";

const VALID_STATUSES: TaskStatus[] = ["pending", "in_progress", "done"];

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    assigneeId?: string | null;
    status?: TaskStatus;
    dueAt?: string | null;
  };

  const store = getStore();
  const existing = await store.getItemById(id);
  if (!existing) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  const allowed = await store.canAccessScope(
    auth.session.user.id,
    auth.session.user.role,
    existing.scopeType,
    existing.scopeId
  );
  if (!allowed) {
    return NextResponse.json({ error: "Access denied." }, { status: 403 });
  }

  const status: TaskStatus =
    body.status && VALID_STATUSES.includes(body.status)
      ? body.status
      : existing.taskStatus || "pending";
  const assigneeId =
    body.assigneeId !== undefined
      ? body.assigneeId || null
      : existing.taskAssigneeId || auth.session.user.id;
  const dueAt = body.dueAt !== undefined ? body.dueAt || null : existing.taskDueAt || null;

  const updated = await store.setItemTask({
    itemId: id,
    taskAssigneeId: assigneeId,
    taskStatus: status,
    taskDueAt: dueAt,
  });
  if (!updated) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: "task_updated",
    targetLabel: updated.fileName || updated.textContent?.slice(0, 40) || "Task item",
    details: `${status}${updated.taskAssigneeName ? ` · Assigned to ${updated.taskAssigneeName}` : ""}`,
  });

  publishRealtime({
    type: "item:task",
    itemId: updated.id,
    scopeType: updated.scopeType,
    scopeId: updated.scopeId,
    taskAssigneeId: updated.taskAssigneeId ?? null,
    taskAssigneeName: updated.taskAssigneeName ?? null,
    taskStatus: updated.taskStatus ?? null,
    taskDueAt: updated.taskDueAt ?? null,
  });
  return NextResponse.json({ item: updated });
}
