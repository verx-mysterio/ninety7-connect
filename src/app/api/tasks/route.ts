import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const onlyMine = searchParams.get("mine") === "1";

  const store = getStore();
  const allTasks = await store.listTasksForUser(
    auth.session.user.id,
    auth.session.user.role
  );
  const items = onlyMine
    ? allTasks.filter(
        (t) =>
          t.taskAssigneeId === auth.session.user.id ||
          t.senderUserId === auth.session.user.id
      )
    : allTasks;

  return NextResponse.json({ items });
}
