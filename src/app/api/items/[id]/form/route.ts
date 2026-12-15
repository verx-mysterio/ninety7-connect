import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as { status?: string };
  if (body.status !== "approved" && body.status !== "rejected") {
    return NextResponse.json({ error: "Status must be approved or rejected." }, { status: 400 });
  }

  if (auth.session.user.role !== "admin") {
    return NextResponse.json(
      { error: "Only Admins / Principal can approve or decline school requests." },
      { status: 403 }
    );
  }

  const store = getStore();
  const updated = await store.setItemFormDecision({
    itemId: id,
    formStatus: body.status,
    decidedBy: auth.session.user.id,
  });
  if (!updated) {
    return NextResponse.json({ error: "Form item not found." }, { status: 404 });
  }

  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: `form_${body.status}`,
    targetLabel: updated.formType || "Request",
    details: `Marked ${body.status}`,
  });

  publishRealtime({
    type: "item:form",
    itemId: updated.id,
    scopeType: updated.scopeType,
    scopeId: updated.scopeId,
    formStatus: body.status,
    formDecidedBy: auth.session.user.id,
    formDecidedByName: auth.session.user.name,
  });

  return NextResponse.json({ item: updated });
}
